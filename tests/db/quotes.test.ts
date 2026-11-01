import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct, updateOffer } from "@/modules/products/products.service";
import { recordMovement, getStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Q from "@/modules/quotes/quotes.service";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000a", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };
const ENDERECO = { name: "Cliente Orc", email: "orc@exemplo.com", phone: "11999994444",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };
const IP = "198.51.100.30";
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
let pix = ""; let off100 = ""; let off1000 = ""; let semPreco = "";

async function orcamentoPronto(email: string, quantity = 2) {
  const r = await Q.requestQuote({ ...ENDERECO, email, items: [{ offerId: off100, quantity }] });
  await Q.changeQuoteStatus(atend, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(atend, r.quoteId, { shippingCents: 0, validUntil: futuro() });   // R-73(e): frete antes do envio
  await Q.changeQuoteStatus(atend, r.quoteId, "sent");
  const numero = String((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).number);
  await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, { customerEmail: email }, { ip: `helper-${r.quoteId}` });
  return { ...r, numero };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  off1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1_000_000 });
  await setProductStatus(admin, pix, "active");
  semPreco = off1000; // oferta ativa e sem preço no site → entra "sob consulta"
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("B7 (revisão do PR #37) — abrir o orçamento no painel não grava nada fora da trava", () => {
  it("getQuote calcula os totais SEM gravar: o total e os itens gravados por uma edição (sob trava) não são sobrescritos por quem só abriu a página", async () => {
    const r = await Q.requestQuote({ ...ENDERECO, email: "b7@exemplo.com", items: [{ offerId: off100, quantity: 2 }] });
    await Q.changeQuoteStatus(atend, r.quoteId, "in_progress");
    const certo = (await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).totalCents;
    // o que outra aba gravou sob trava (aqui, um valor marcador): abrir a página não pode regravar por cima
    await db.quote.update({ where: { id: r.quoteId }, data: { totalCents: 123 } });
    await db.quoteItem.updateMany({ where: { quoteId: r.quoteId }, data: { totalCents: 7 } });
    const q = await Q.getQuote(atend, r.quoteId);
    expect(q.totals.totalCents).toBe(certo);                                                // a tela mostra a conta certa
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).totalCents).toBe(123);
    expect((await db.quoteItem.findMany({ where: { quoteId: r.quoteId } })).map((i) => i.totalCents)).toEqual([7]);
  });
});

describe("Etapa 16 — orçamentos", () => {
  it("solicitação pública: preço vem do servidor, valores enviados pelo cliente são ignorados; item sem preço fica pendente", async () => {
    const r = await Q.requestQuote({ ...ENDERECO, email: "pub@exemplo.com", company: "Infinity Cliente",
      items: [{ offerId: off100, quantity: 3, unitPriceCents: 1, totalCents: 1 }, { offerId: semPreco, quantity: 1 }, { description: "Placa não catalogada", quantity: 5 }],
      totalCents: 1, discountCents: 9999 } as never);
    expect(r.reused).toBe(false);
    const q = await Q.getQuote(atend, r.quoteId);
    expect(q.status).toBe("new_");
    expect(q.items).toHaveLength(3);
    const catalogo = q.items.find((i) => i.offerId === off100)!;
    expect(catalogo.unitPriceCents).toBe(4975);           // preço do servidor, não o enviado
    expect(catalogo.totalCents).toBe(14925);
    expect(q.items.find((i) => i.offerId === semPreco)!.unitPriceCents).toBeNull();
    expect(q.items.find((i) => !i.offerId)!.description).toBe("Placa não catalogada");
    expect(q.discountCents).toBe(0);                       // desconto do cliente ignorado
    expect(q.totalCents).toBeNull();                       // há itens sem preço → total pendente
    expect(q.totals.pendingItems).toBe(2);
    expect(q.validUntil).not.toBeNull();
  });

  it("validações da solicitação e idempotência do formulário", async () => {
    await expect(Q.requestQuote({ ...ENDERECO, email: "x", items: [{ offerId: off100, quantity: 1 }] })).rejects.toThrow();
    await expect(Q.requestQuote({ ...ENDERECO, items: [] })).rejects.toThrow(/ao menos um item/);
    await expect(Q.requestQuote({ ...ENDERECO, items: [{ description: "ab", quantity: 1 }] })).rejects.toThrow(/Descreva/);
    await expect(Q.requestQuote({ ...ENDERECO, items: [{ offerId: off100, quantity: 0 }] })).rejects.toThrow();
    const key = crypto.randomUUID();
    const a = await Q.requestQuote({ ...ENDERECO, email: "idem@exemplo.com", items: [{ offerId: off100, quantity: 1 }], idempotencyKey: key });
    const b = await Q.requestQuote({ ...ENDERECO, email: "idem@exemplo.com", items: [{ offerId: off100, quantity: 1 }], idempotencyKey: key });
    expect(b.reused).toBe(true); expect(b.quoteId).toBe(a.quoteId);
    expect(await db.quote.count({ where: { email: "idem@exemplo.com" } })).toBe(1);
    // produto inativo não entra em orçamento
    await setProductStatus(admin, pix, "inactive");
    await expect(Q.requestQuote({ ...ENDERECO, items: [{ offerId: off100, quantity: 1 }] })).rejects.toThrow(/não está mais disponível/);
    await setProductStatus(admin, pix, "active");
  });

  it("gestão administrativa exige quotes.write; itens e termos recalculam o total no servidor", async () => {
    const r = await Q.requestQuote({ ...ENDERECO, email: "gestao@exemplo.com", items: [{ offerId: off100, quantity: 2 }] });
    await expect(Q.listQuotes(estoque, {})).rejects.toThrow(ForbiddenError);
    await expect(Q.addQuoteItem(estoque, r.quoteId, { offerId: off100, quantity: 1 })).rejects.toThrow(ForbiddenError);
    let q = await Q.getQuote(atend, r.quoteId);
    expect(q.totalCents).toBe(9950);
    // preço negociado pelo administrador
    await Q.updateQuoteItem(atend, q.items[0].id, { unitPriceCents: 4500, quantity: 10 });
    q = await Q.getQuote(atend, r.quoteId);
    expect(q.totals.subtotalCents).toBe(45000);
    // item livre sem preço deixa o total pendente até ser precificado
    const livre = await Q.addQuoteItem(atend, r.quoteId, { description: "Serviço de manutenção", quantity: 1 });
    expect((await Q.getQuote(atend, r.quoteId)).totalCents).toBeNull();
    await Q.updateQuoteItem(atend, livre.id, { unitPriceCents: 15000 });
    await Q.updateQuoteTerms(atend, r.quoteId, { discountCents: 5000, shippingCents: 3000, validUntil: futuro(), adminNotes: "cliente recorrente" });
    q = await Q.getQuote(atend, r.quoteId);
    expect(q.totals).toMatchObject({ subtotalCents: 60000, discountCents: 5000, shippingCents: 3000, totalCents: 58000, pendingItems: 0 });
    await expect(Q.updateQuoteTerms(atend, r.quoteId, { discountCents: 99999 })).rejects.toThrow(/Desconto maior/);
    await expect(Q.updateQuoteTerms(atend, r.quoteId, { validUntil: new Date(Date.now() - 1000) })).rejects.toThrow(/futuro/);
    await Q.removeQuoteItem(atend, livre.id);
    expect((await Q.getQuote(atend, r.quoteId)).totals.subtotalCents).toBe(45000);
    expect(await db.auditLog.count({ where: { entityType: "quote", entityId: r.quoteId } })).toBeGreaterThanOrEqual(5);
  });

  it("estados: transições válidas, envio exige preço e validade, converted não é manual", async () => {
    const r = await Q.requestQuote({ ...ENDERECO, email: "estado@exemplo.com", items: [{ offerId: off100, quantity: 1 }, { offerId: semPreco, quantity: 1 }] });
    await expect(Q.changeQuoteStatus(atend, r.quoteId, "accepted")).rejects.toThrow(/Não é possível ir de/);
    await Q.changeQuoteStatus(atend, r.quoteId, "in_progress");
    await expect(Q.changeQuoteStatus(atend, r.quoteId, "sent")).rejects.toThrow(/sem preço/);
    const pendente = (await Q.getQuote(atend, r.quoteId)).items.find((i) => i.unitPriceCents == null)!;
    await Q.updateQuoteItem(atend, pendente.id, { unitPriceCents: 30000 });
    await db.quote.update({ where: { id: r.quoteId }, data: { validUntil: new Date(Date.now() - 1000) } });
    await expect(Q.changeQuoteStatus(atend, r.quoteId, "sent")).rejects.toThrow(/validade futura/);
    await Q.updateQuoteTerms(atend, r.quoteId, { shippingCents: 0, validUntil: futuro() });
    expect(await Q.changeQuoteStatus(atend, r.quoteId, "sent")).toMatchObject({ changed: true });
    expect(await Q.changeQuoteStatus(atend, r.quoteId, "sent")).toMatchObject({ changed: false }); // idempotente
    await expect(Q.changeQuoteStatus(admin, r.quoteId, "converted")).rejects.toThrow(/conversão/i);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).sentAt).not.toBeNull();
  });

  it("cliente com acesso comprovado consulta sem ver nota interna; aceita ou recusa dentro da validade (SEC-01: número + e-mail não bastam)", async () => {
    const r = await Q.requestQuote({ ...ENDERECO, email: "cliente@exemplo.com", items: [{ offerId: off100, quantity: 2 }] });
    await Q.changeQuoteStatus(atend, r.quoteId, "in_progress");
    await Q.updateQuoteTerms(atend, r.quoteId, { shippingCents: 0, validUntil: futuro(), adminNotes: "margem apertada" });
    const numero = String((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).number);
    const acesso = { customerEmail: "cliente@exemplo.com" };   // conta com e-mail comprovado (o código está em sec01-quote-access.test.ts)
    expect(await Q.findCustomerQuote({ quoteNumber: numero }, {})).toBeNull();
    expect(await Q.findCustomerQuote({ quoteNumber: numero }, { customerEmail: "outro@exemplo.com" })).toBeNull();
    await expect(Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, acesso, { ip: IP })).rejects.toThrow(/aguardando sua resposta/);
    await Q.changeQuoteStatus(atend, r.quoteId, "sent");
    const visao = await Q.findCustomerQuote({ quoteNumber: numero }, { customerEmail: "CLIENTE@exemplo.com" });
    expect(visao).not.toBeNull();
    const json = JSON.stringify(visao);
    for (const k of ["adminNotes", "margem apertada", "unitCostSnapshot", "customerId", "email"]) expect(json).not.toContain(k);
    expect(visao!.totalCents).toBe(9950);
    expect(await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, acesso, { ip: IP })).toEqual({ status: "accepted", changed: true });
    await expect(Q.respondToQuote({ quoteId: r.quoteId, accept: false }, acesso, { ip: IP })).rejects.toThrow(/aguardando/);
    // expirado não aceita
    const r2 = await orcamentoPronto("expirado@exemplo.com");
    await db.quote.update({ where: { id: r2.quoteId }, data: { status: "sent", validUntil: new Date(Date.now() - 1000) } });
    await expect(Q.respondToQuote({ quoteId: r2.quoteId, accept: true, seenValues: await seen(r2.quoteId) }, { customerEmail: "expirado@exemplo.com" }, { ip: IP })).rejects.toThrow(/expirou/);
  });

  it("expiração automática marca orçamentos vencidos e é idempotente", async () => {
    const r = await Q.requestQuote({ ...ENDERECO, email: "vence@exemplo.com", items: [{ offerId: off100, quantity: 1 }] });
    await db.quote.update({ where: { id: r.quoteId }, data: { validUntil: new Date(Date.now() - 1000) } });
    expect(await Q.expireQuotes()).toBeGreaterThanOrEqual(1);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("expired");
    expect(await Q.expireQuotes()).toBe(0);
    expect(await db.auditLog.count({ where: { action: "quote.status.expired", entityId: r.quoteId } })).toBe(1);
  });

  it("conversão em pedido: usa o preço negociado, reserva estoque, marca converted e é idempotente", async () => {
    const r = await orcamentoPronto("converter@exemplo.com", 2);
    // R-102: depois do aceite, negociar = reabrir, mudar, reenviar e o cliente aprovar de novo
    await Q.changeQuoteStatus(atend, r.quoteId, "in_progress");
    await Q.updateQuoteItem(atend, (await Q.getQuote(atend, r.quoteId)).items[0].id, { unitPriceCents: 4000 }); // negociado
    await Q.updateQuoteTerms(atend, r.quoteId, { discountCents: 500, shippingCents: 2500, validUntil: futuro() });
    await Q.changeQuoteStatus(atend, r.quoteId, "sent");
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, { customerEmail: "converter@exemplo.com" }, { ip: "converter-2" });
    const reservadoAntes = (await getStock(pix)).reserved;

    await expect(Q.convertQuoteToOrder(estoque, r.quoteId, ENDERECO)).rejects.toThrow(ForbiddenError);
    const pedido = await Q.convertQuoteToOrder(atend, r.quoteId, ENDERECO);
    expect(pedido.reused).toBe(false);
    const order = await db.order.findUniqueOrThrow({ where: { id: pedido.orderId }, include: { items: true, reservations: true } });
    expect(order.status).toBe("awaiting_payment");
    expect(order.source).toBe("quote");
    expect(order.quoteId).toBe(r.quoteId);
    expect(order.items[0].unitPriceCents).toBe(4000);                 // preço do orçamento, não o de catálogo (4975)
    expect(order.subtotalCents).toBe(8000);
    expect(order.discountCents).toBe(500);
    expect(order.shippingCents).toBe(2500);
    expect(order.totalCents).toBe(10000);
    expect(order.items[0].unitCostSnapshotCents).toBe(10);            // snapshot de custo preservado
    expect(order.reservations).toHaveLength(1);
    expect(order.reservations[0].quantity).toBe(200);
    expect((await getStock(pix)).reserved).toBe(reservadoAntes + 200);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("converted");

    const again = await Q.convertQuoteToOrder(atend, r.quoteId, ENDERECO);
    expect(again.reused).toBe(true); expect(again.orderId).toBe(pedido.orderId);
    expect(await db.order.count({ where: { quoteId: r.quoteId } })).toBe(1);
    expect((await getStock(pix)).reserved).toBe(reservadoAntes + 200); // sem reserva dobrada
    expect(await db.auditLog.count({ where: { action: "quote.converted", entityId: r.quoteId } })).toBe(1);
    // orçamento convertido não pode mais ser editado
    await expect(Q.updateQuoteTerms(atend, r.quoteId, { discountCents: 1 })).rejects.toThrow(/convertido/);
  });

  it("conversão é recusada quando o orçamento não está aceito, tem item sem preço, item livre, frete não definido ou estoque insuficiente", async () => {
    const naoAceito = await Q.requestQuote({ ...ENDERECO, email: "naoaceito@exemplo.com", items: [{ offerId: off100, quantity: 1 }] });
    await expect(Q.convertQuoteToOrder(atend, naoAceito.quoteId, ENDERECO)).rejects.toThrow(/aceitos/);

    const comLivre = await orcamentoPronto("comlivre@exemplo.com");
    // item livre num orçamento aceito (dado montado no banco: com o R-102 o painel não muda itens de aceito)
    const item = await db.quoteItem.create({ data: { quoteId: comLivre.quoteId, description: "Serviço avulso", quantity: 1, unitPriceCents: 1000, totalCents: 1000 } });
    await expect(Q.convertQuoteToOrder(atend, comLivre.quoteId, ENDERECO)).rejects.toThrow(/catálogo/);
    await db.quoteItem.delete({ where: { id: item.id } });

    const semPrecoQuote = await orcamentoPronto("sempreco@exemplo.com");
    await db.quoteItem.updateMany({ where: { quoteId: semPrecoQuote.quoteId }, data: { unitPriceCents: null, totalCents: null } });
    await expect(Q.convertQuoteToOrder(atend, semPrecoQuote.quoteId, ENDERECO)).rejects.toThrow(/sem preço/);

    // R-73: frete "a combinar" não vira pedido (com o Checkout Pro como única forma de pagamento, o frete nunca seria cobrado)
    const semFrete = await orcamentoPronto("semfrete@exemplo.com");
    // orçamento ANTIGO, enviado antes do R-73(e) com o frete "a combinar" (hoje o envio exige o frete): só por dado legado
    await db.quote.update({ where: { id: semFrete.quoteId }, data: { shippingCents: null } });
    await expect(Q.convertQuoteToOrder(atend, semFrete.quoteId, ENDERECO)).rejects.toThrow(/sem frete: reabra para análise/);
    expect(await db.order.count({ where: { quoteId: semFrete.quoteId } })).toBe(0);

    // valor acima do limite do banco é recusado com mensagem clara (não estoura o tipo)
    await expect(Q.requestQuote({ ...ENDERECO, email: "gigante@exemplo.com", items: [{ offerId: off100, quantity: 999_999 }] })).rejects.toThrow(/limite do sistema/);

    // estoque insuficiente interrompe sem criar pedido nem reserva
    // (o teto de valor por linha, R$ 400 mil — revisão do #184 —, agora vale antes do estoque: preço negociado baixo para a linha caber e o ESTOQUE ser o motivo da recusa)
    const grande = await Q.requestQuote({ ...ENDERECO, email: "grande@exemplo.com", items: [{ offerId: off100, quantity: 11_000 }] });   // 1,1 milhão de unidades > 1.000.000 em estoque
    await db.quoteItem.updateMany({ where: { quoteId: grande.quoteId }, data: { unitPriceCents: 1_000, totalCents: 11_000_000 } });
    await db.quote.update({ where: { id: grande.quoteId }, data: { status: "accepted", shippingCents: 0 } });
    await expect(Q.convertQuoteToOrder(atend, grande.quoteId, ENDERECO)).rejects.toThrow(/estoque insuficiente/i);
    expect(await db.order.count({ where: { quoteId: grande.quoteId } })).toBe(0);
    expect((await db.quote.findUniqueOrThrow({ where: { id: grande.quoteId } })).status).toBe("accepted");

    // oferta desativada depois do aceite também bloqueia
    const desativada = await orcamentoPronto("desativada@exemplo.com");
    await db.quote.update({ where: { id: desativada.quoteId }, data: { shippingCents: 0 } });
    await updateOffer(admin, off100, { isActive: false });
    await expect(Q.convertQuoteToOrder(atend, desativada.quoteId, ENDERECO)).rejects.toThrow(/embalagem/);
    await updateOffer(admin, off100, { isActive: true });
  });

  it("listagem e contadores administrativos filtram por status, número, e-mail e empresa", async () => {
    const lista = await Q.listQuotes(atend, {});
    expect(lista.total).toBeGreaterThan(0);
    expect(typeof lista.items[0].number).toBe("string");
    expect((await Q.listQuotes(atend, { q: "pub@exemplo.com" })).total).toBe(1);
    expect((await Q.listQuotes(atend, { q: "Infinity Cliente" })).total).toBe(1);
    expect((await Q.listQuotes(atend, { q: lista.items[0].number })).total).toBe(1);
    expect((await Q.listQuotes(atend, { status: "converted" })).items.every((q) => q.convertedOrder !== null)).toBe(true);
    const counters = await Q.quoteCounters(atend);
    expect(counters.converted).toBeGreaterThanOrEqual(1);
    expect(counters.new_).toBeGreaterThanOrEqual(1);
  });
});
