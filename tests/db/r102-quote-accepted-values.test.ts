/**
 * R-102 (revisão do PR #37, A6) — o pedido do orçamento sai com os valores que o cliente APROVOU: valores travados depois do
 * aceite (para mudar: reabrir, reenviar, aprovar de novo); foto dos valores na aprovação; a conversão confere a foto; o
 * cliente aprova os valores que VIU (impressão digital: itens, quantidades, preços, desconto, frete e total). A2 (decisão do dono): frete 0 do orçamento aparece como "R$ 0,00", nunca "Grátis".
 * Ver docs/03-funcionalidades/R-102_ORCAMENTO_VALORES_APOS_ACEITE.md.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Q from "@/modules/quotes/quotes.service";
import { seenValuesFrom } from "@/modules/quotes/quote-response-input";
import { shippingPriceLabel } from "@/components/store/product/purchase-model";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000a", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
/** 4ª revisão do #69 (B4-1): a tela já reautenticou — sem isto, orçamento ENVIADO não muda pelo serviço (falha fechada). */
const REAUT = { beforeEdit: async () => {} };
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
const ADDR = { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let off100 = "";
let n = 0;

const quote = (id: string) => db.quote.findUniqueOrThrow({ where: { id } });
const snap = async (id: string) => (await quote(id) as unknown as { acceptedSnapshot: { totalCents: number; discountCents: number; shippingCents: number; items: { quantity: number; unitPriceCents: number }[] } | null }).acceptedSnapshot;
/** Orçamento ENVIADO: 2 × R$ 49,75, desconto R$ 5,00, frete R$ 20,00 → total R$ 114,50. */
async function enviado(email: string) {
  const r = await Q.requestQuote({ name: "Cliente R102", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 500, shippingCents: 2000, validUntil: futuro() });
  await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  return r.quoteId;
}
/** O cliente aprova os valores que a página mostrou (impressão digital); sem `seenValues`, os valores atuais. */
const aprovar = async (id: string, email: string, seenValues?: string) =>
  Q.respondToQuote({ quoteId: id, accept: true, seenValues: seenValues ?? (await Q.quoteValuesFingerprintOf(id))! }, { customerEmail: email }, { ip: `r102-${++n}` });
async function aceito(email: string) { const id = await enviado(email); await aprovar(id, email); return id; }

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  const pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1_000_000 });
  await setProductStatus(admin, pix, "active");
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-102 — valores travados depois do aceite", () => {
  it("aceito: preço, quantidade, item novo, item removido, desconto e frete são recusados; validade e nota interna continuam", async () => {
    const id = await aceito("r102-trava@exemplo.com");
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: id } });
    const opts = { expectedFrom: "accepted" as const };
    for (const attempt of [
      () => Q.updateQuoteItem(admin, item.id, { unitPriceCents: 1 }, opts),
      () => Q.updateQuoteItem(admin, item.id, { quantity: 9 }, opts),
      () => Q.addQuoteItem(admin, id, { description: "Item novo", quantity: 1, unitPriceCents: 100 }, opts),
      () => Q.removeQuoteItem(admin, item.id, opts),
      () => Q.updateQuoteTerms(admin, id, { discountCents: 0 }, opts),
      () => Q.updateQuoteTerms(admin, id, { shippingCents: 0 }, opts),
    ]) await expect(attempt()).rejects.toThrow(/já aprovou este orçamento/);
    const q = await quote(id);
    expect({ total: q.totalCents, discount: q.discountCents, shipping: q.shippingCents }).toEqual({ total: 11450, discount: 500, shipping: 2000 });
    await Q.updateQuoteTerms(admin, id, { validUntil: futuro(), adminNotes: "cliente pediu pressa" }, opts);   // não mexe no valor
  });

  it("a aprovação grava a foto dos valores; a conversão sai EXATAMENTE com eles", async () => {
    const email = "r102-foto@exemplo.com"; const id = await aceito(email);
    expect(await snap(id)).toMatchObject({ totalCents: 11450, discountCents: 500, shippingCents: 2000, items: [{ quantity: 2, unitPriceCents: 4975 }] });
    const o = await Q.convertQuoteToOrder(admin, id, { name: "Cliente R102", email, phone: "11999994444", address: ADDR });
    expect(await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).toMatchObject({ totalCents: 11450, discountCents: 500, shippingCents: 2000 });
  });

  it("reabrir → mudar → enviar → aprovar de novo: a foto é refeita e o pedido sai com os valores novos", async () => {
    const email = "r102-reabrir@exemplo.com"; const id = await aceito(email);
    expect(await Q.changeQuoteStatus(admin, id, "in_progress", undefined, { expectedFrom: "accepted" })).toMatchObject({ changed: true });
    expect(await snap(id)).toBeNull();
    await Q.updateQuoteTerms(admin, id, { shippingCents: 3000 }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, id, "sent", undefined, { expectedFrom: "in_progress" });
    await aprovar(id, email);
    expect(await snap(id)).toMatchObject({ totalCents: 12450, shippingCents: 3000 });
    const o = await Q.convertQuoteToOrder(admin, id, { name: "Cliente R102", email, phone: "11999994444", address: ADDR });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).totalCents).toBe(12450);
  });

  it("conversão confere a foto: divergente ou ausente → recusada e nada é criado", async () => {
    for (const [email, tamper] of [
      ["r102-divergente@exemplo.com", (id: string) => db.$executeRaw`UPDATE quotes SET shipping_cents = 1 WHERE id = ${id}::uuid`],   // mudou "por fora" depois do aceite
      ["r102-sem-foto@exemplo.com", (id: string) => db.$executeRaw`UPDATE quotes SET accepted_snapshot = NULL WHERE id = ${id}::uuid`],   // aceito antes desta versão
    ] as const) {
      const id = await aceito(email);
      await tamper(id);
      await expect(Q.convertQuoteToOrder(admin, id, { name: "Cliente R102", email, phone: "11999994444", address: ADDR })).rejects.toThrow(/não conferem com os aprovados/);
      expect(await db.order.count({ where: { quoteId: id } })).toBe(0);
      expect((await quote(id)).status).toBe("accepted");
    }
  });
});

describe("R-102 — o cliente aprova os valores que VIU", () => {
  it("a equipe mudou o valor com a página do cliente aberta: a aprovação com o total antigo é recusada; o orçamento continua enviado", async () => {
    const email = "r102-visto@exemplo.com"; const id = await enviado(email);
    const visto = (await Q.quoteValuesFingerprintOf(id))!;
    await Q.updateQuoteTerms(admin, id, { discountCents: 0 }, { expectedFrom: "sent", ...REAUT });           // muda enquanto o cliente olha
    await expect(aprovar(id, email, visto)).rejects.toThrow(/mudaram desde que você abriu a página/);
    expect((await quote(id)).status).toBe("sent");
    expect(await snap(id)).toBeNull();
    expect(await aprovar(id, email)).toMatchObject({ status: "accepted" });                        // com o total atual, aprova
  });

  it("o campo dos valores vistos só aceita a impressão digital (64 hex); o formulário a manda", () => {
    expect(seenValuesFrom(null)).toBeNull(); expect(seenValuesFrom("")).toBeNull(); expect(seenValuesFrom("11450")).toBeNull();
    expect(seenValuesFrom("g".repeat(64))).toBeNull(); expect(seenValuesFrom("a".repeat(64))).toBe("a".repeat(64));
    const form = readFileSync("src/components/store/quote-lookup.tsx", "utf8");
    expect(form).toMatch(/<input type="hidden" name="seenValues" value=\{seenValues\} \/>/);
  });

  it("revisão do PR #43 (M2): a equipe troca quantidade e preço MANTENDO o total, com a página aberta → a aprovação é recusada", async () => {
    const email = "r102-mesmo-total@exemplo.com"; const id = await enviado(email);
    const visto = (await Q.quoteValuesFingerprintOf(id))!; const total = (await quote(id)).totalCents;
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: id } });
    await Q.updateQuoteItem(admin, item.id, { quantity: 1, unitPriceCents: 9950 }, { expectedFrom: "sent", ...REAUT });   // 2 × 49,75 → 1 × 99,50
    expect((await quote(id)).totalCents).toBe(total);                                                              // o total não muda
    await expect(aprovar(id, email, visto)).rejects.toThrow(/mudaram desde que você abriu a página/);
    expect((await quote(id)).status).toBe("sent");
  });

  it("revisão do PR #43 (B2): o SERVIÇO exige os valores vistos para aprovar (não só a action); recusar não precisa", async () => {
    const email = "r102-sem-visto@exemplo.com"; const id = await enviado(email);
    await expect(Q.respondToQuote({ quoteId: id, accept: true }, { customerEmail: email }, { ip: "r102-sv" })).rejects.toThrow(/página está desatualizada/);
    expect((await quote(id)).status).toBe("sent");
    expect(await Q.respondToQuote({ quoteId: id, accept: false }, { customerEmail: email }, { ip: "r102-sv2" })).toMatchObject({ status: "rejected" });
  });
});

describe("R-102 — revisão do PR #43: painel, auditoria, foto e concorrência", () => {
  it("B1: o painel não marca \"aceito\" (só o cliente aprova, pelo site)", async () => {
    const id = await enviado("r102-painel-aceita@exemplo.com");
    await expect(Q.changeQuoteStatus(admin, id, "accepted", undefined, { expectedFrom: "sent" })).rejects.toThrow(/Só o cliente aprova/);
    expect((await quote(id)).status).toBe("sent");
  });

  it("B3: a auditoria do aceite guarda os valores aprovados — continua provando depois que reabrir apaga a foto", async () => {
    const email = "r102-auditoria@exemplo.com"; const id = await aceito(email);
    await Q.changeQuoteStatus(admin, id, "in_progress", undefined, { expectedFrom: "accepted" });
    expect(await snap(id)).toBeNull();
    const a = await db.auditLog.findFirstOrThrow({ where: { entityType: "quote", entityId: id, action: "quote.status.accepted" } });
    expect(a.after).toMatchObject({ approved: { totalCents: 11450, discountCents: 500, shippingCents: 2000, items: [{ quantity: 2, unitPriceCents: 4975 }] } });
  });

  it("B4: conversão recusada também por PREÇO de item e por DESCONTO divergentes da foto; nada é criado", async () => {
    for (const [email, tamper] of [
      ["r102-div-preco@exemplo.com", (id: string) => db.$executeRaw`UPDATE quote_items SET unit_price_cents = unit_price_cents + 1 WHERE quote_id = ${id}::uuid`],
      ["r102-div-desconto@exemplo.com", (id: string) => db.$executeRaw`UPDATE quotes SET discount_cents = 400 WHERE id = ${id}::uuid`],
    ] as const) {
      const id = await aceito(email);
      await tamper(id);
      await expect(Q.convertQuoteToOrder(admin, id, { name: "Cliente R102", email, phone: "11999994444", address: ADDR })).rejects.toThrow(/não conferem com os aprovados/);
      expect(await db.order.count({ where: { quoteId: id } })).toBe(0);
    }
  });

  it("B4: aceito → expirado → reabrir apaga a foto (qualquer volta para análise)", async () => {
    const id = await aceito("r102-expirado@exemplo.com");
    await Q.changeQuoteStatus(admin, id, "expired", undefined, { expectedFrom: "accepted" });
    expect(await snap(id)).not.toBeNull();
    await Q.changeQuoteStatus(admin, id, "in_progress", undefined, { expectedFrom: "expired" });
    expect(await snap(id)).toBeNull();
  });

  it("B4: edição × aprovação ao mesmo tempo — nunca \"aceito\" com valores diferentes da foto", async () => {
    for (let k = 0; k < 4; k++) {
      const email = `r102-corrida-${k}@exemplo.com`; const id = await enviado(email);
      const visto = (await Q.quoteValuesFingerprintOf(id))!;
      await Promise.allSettled([Q.updateQuoteTerms(admin, id, { discountCents: 100 + k }, { expectedFrom: "sent" }), aprovar(id, email, visto)]);
      const q = await quote(id); const s = await snap(id);
      if (q.status === "accepted") expect(s).toMatchObject({ discountCents: q.discountCents, totalCents: q.totalCents });
      else { expect(q.status).toBe("sent"); expect(s).toBeNull(); }
    }
  });

  it("B4: conversão × reabertura ao mesmo tempo — ou vira pedido (e não reabre) ou reabre (e não há pedido)", async () => {
    for (let k = 0; k < 3; k++) {
      const email = `r102-conv-reabre-${k}@exemplo.com`; const id = await aceito(email);
      await Promise.allSettled([
        Q.convertQuoteToOrder(admin, id, { name: "Cliente R102", email, phone: "11999994444", address: ADDR }),
        Q.changeQuoteStatus(admin, id, "in_progress", undefined, { expectedFrom: "accepted" }),
      ]);
      const q = await quote(id); const orders = await db.order.count({ where: { quoteId: id } });
      if (q.status === "converted") expect(orders).toBe(1);
      else { expect(q.status).toBe("in_progress"); expect(orders).toBe(0); expect(await snap(id)).toBeNull(); }
    }
  });
});

describe("R-102 (A2) — frete 0 do orçamento: \"R$ 0,00\", nunca \"Grátis\"", () => {
  it("orçamento com frete 0 (retirada ou por conta do cliente) → o pedido guarda o frete como VALOR DEFINIDO e mostra \"R$ 0,00\"; o frete grátis do checkout comum não muda", async () => {
    const email = "r102-frete-zero@exemplo.com";
    const r = await Q.requestQuote({ name: "Cliente R102", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 0, validUntil: futuro() });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    await aprovar(r.quoteId, email);
    const o = await Q.convertQuoteToOrder(admin, r.quoteId, { name: "Cliente R102", email, phone: "11999994444", address: ADDR });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    const sel = order.shippingSelected as { priceStatus: "quoted" | "free" | "not_quoted"; costCents: number };
    expect(order.shippingCents).toBe(0);
    expect(sel).toMatchObject({ priceStatus: "quoted", costCents: 0 });
    const label = shippingPriceLabel({ priceCents: order.shippingCents, priceStatus: sel.priceStatus });   // o que a página do pedido e a conta mostram
    expect(label).toMatch(/^R\$\s0,00$/); expect(label).not.toMatch(/Grátis/);
    // fora do orçamento nada muda: frete grátis de verdade (regra da loja) continua "Grátis"
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: "free" })).toBe("Grátis");
  });
});

// Conferência pedida pela coordenação (11/10): nenhum caminho faz o orçamento vencer antes do fim do dia de Brasília mostrado
describe("Validade do orçamento: vence no FIM do dia de Brasília (criação, manutenção, edição)", () => {
  const hhmm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(d);
  it("pedido de orçamento e de manutenção nascem com a validade às 23:59 de Brasília do último dia (não no horário do pedido)", async () => {
    const q = await Q.requestQuote({ name: "Cliente Validade", email: "r102-validade@exemplo.com", phone: "11999994444", items: [{ offerId: off100, quantity: 1 }] });
    const vq = (await quote(q.quoteId)).validUntil!;
    expect(hhmm(vq)).toBe("23:59");
    const { requestMaintenance } = await import("@/modules/quotes/maintenance.service");
    const m = await requestMaintenance({ issues: ["unknown"], contact: { name: "Maria Validade", phone: "(11) 98888-7777", email: "r102-manut@exemplo.com" } });
    const vm = (await db.quote.findFirstOrThrow({ where: { number: BigInt(m.quoteNumber) } })).validUntil!;
    expect(hhmm(vm)).toBe("23:59");
  });
  it("o serviço recebe o dia digitado (AAAA-MM-DD) como o FIM desse dia em Brasília — nunca meia-noite UTC (≈27 h antes)", async () => {
    const r = await Q.requestQuote({ name: "Cliente Validade", email: "r102-validade2@exemplo.com", phone: "11999994444", items: [{ offerId: off100, quantity: 1 }] });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
    const dia = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await Q.updateQuoteTerms(admin, r.quoteId, { validUntil: dia });
    const v = (await quote(r.quoteId)).validUntil!;
    expect(v.toISOString()).toBe(new Date(`${dia}T23:59:00-03:00`).toISOString());
  });
});

describe("R-102 — conferência do delta do PR #43 (D1, D2, D5)", () => {
  it("D1: orçamento enviado com item SEM preço → a aprovação é recusada (o cliente não aprova \"A definir\")", async () => {
    const email = "r102-sem-preco@exemplo.com"; const id = await enviado(email);
    await db.quoteItem.updateMany({ where: { quoteId: id }, data: { unitPriceCents: null, totalCents: null } });   // a equipe tirou o preço depois do envio
    await expect(aprovar(id, email)).rejects.toThrow(/item sem preço/);
    expect((await quote(id)).status).toBe("sent");
  });

  it("D2: total gravado velho (corrida do painel) NÃO chega à página — a página e a aprovação calculam o total dos itens", async () => {
    const email = "r102-total-velho@exemplo.com"; const id = await enviado(email);
    await db.quote.update({ where: { id }, data: { totalCents: 1 } });                                   // total velho gravado fora da trava
    await db.quoteItem.updateMany({ where: { quoteId: id }, data: { totalCents: 1 } });                  // e linha velha
    const [pagina] = (await Q.listCustomerQuotes({ customerEmail: email })).filter((x) => x.id === id);
    expect(pagina.totalCents).toBe(11450);                                                               // calculado, não o gravado
    expect(pagina.items[0]!.totalCents).toBe(9950);
    expect(await aprovar(id, email, pagina.valuesSeen)).toMatchObject({ status: "accepted" });
    expect(await snap(id)).toMatchObject({ totalCents: 11450 });
    expect((await quote(id)).totalCents).toBe(11450);                                                    // a aprovação regrava o certo
  });

  it("D5: a impressão da PÁGINA é a mesma do servidor (inclusive com o texto do item escondido pelo R-72 antes do envio)", async () => {
    const email = "r102-mesma-impressao@exemplo.com"; const id = await enviado(email);
    const [pagina] = (await Q.listCustomerQuotes({ customerEmail: email })).filter((x) => x.id === id);
    expect(pagina.valuesSeen).toBe(await Q.quoteValuesFingerprintOf(id));
  });

  it("D5: conversão recusada quando SÓ a impressão diverge (descrição do item) e quando a foto não tem a impressão", async () => {
    for (const [email, tamper] of [
      ["r102-div-descricao@exemplo.com", (id: string) => db.$executeRaw`UPDATE quote_items SET description = description || ' (alterado)' WHERE quote_id = ${id}::uuid`],
      ["r102-foto-sem-impressao@exemplo.com", (id: string) => db.$executeRaw`UPDATE quotes SET accepted_snapshot = accepted_snapshot - 'fingerprint' WHERE id = ${id}::uuid`],
    ] as const) {
      const id = await aceito(email);
      await tamper(id);
      await expect(Q.convertQuoteToOrder(admin, id, { name: "Cliente R102", email, phone: "11999994444", address: ADDR })).rejects.toThrow(/não conferem com os aprovados/);
      expect(await db.order.count({ where: { quoteId: id } })).toBe(0);
    }
  });
});
