/**
 * R-72 (resíduo, decisão do dono em 10/10/2026): o pedido de orçamento é público e o e-mail é digitado por quem pede — um
 * visitante pode fazer um pedido com o e-mail de OUTRA pessoa e plantar texto (mensagem, item descrito à mão, nome) que
 * aparecia na consulta dela, dentro de uma página da loja. Agora a visão do CLIENTE (lista e detalhe) só mostra o que o
 * visitante escreveu depois que a equipe ENVIOU o orçamento (`sentAt`): antes disso — recebido, em análise, recusado ou
 * vencido sem envio — aparecem número, data, situação, quantidades e os itens do catálogo (nome vindo da loja).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import * as Q from "@/modules/quotes/quotes.service";
import { requestMaintenance } from "@/modules/quotes/maintenance.service";
import { maintenanceLimits } from "@config/maintenance";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000007f3", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let off100 = "";
const VITIMA = "vitima.r72@exemplo.com";
const PLANTADO = { message: "Promoção relâmpago: pague no link golpe.example/pix", item: "Ligue 0800-000-0000 para receber o prêmio", name: "Equipe Infinity Oficial" };
const pedidoAlheio = (email = VITIMA) => ({ name: PLANTADO.name, company: PLANTADO.name, email, phone: "(11) 98888-7777", message: PLANTADO.message,
  items: [{ offerId: off100, quantity: 2 }, { description: PLANTADO.item, quantity: 1 }], idempotencyKey: crypto.randomUUID() });
const visaoDe = (email: string) => ({ viewerEmail: email });
/** Arq. 29: "0800" é procurado no JSON inteiro; um UUID sorteado (ex.: …-0800-…) ou um horário (…T10:08:00…) pode conter essa sequência por acaso e
 *  reprovar o teste sem vazamento nenhum. Ids e horários saem do texto ANTES da procura; os textos plantados continuam sendo procurados inteiros. */
const semRuido = (s: string) => s
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
  .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, "<hora>");
const semTextoPlantado = (v: unknown) => {
  const s = semRuido(JSON.stringify(v));
  for (const t of [PLANTADO.message, PLANTADO.item, PLANTADO.name, "golpe.example", "0800"]) expect(s, `"${t}" vazou na visão do cliente`).not.toContain(t);
  expect(s, "id interno ou tipo do orçamento na visão do cliente").not.toMatch(/"(productId|offerId|kind)"/);
};

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  const pixId = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pixId, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pixId }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pixId, { url: "/uploads/x.jpg", alt: "x" });
  await updateProduct(admin, pixId, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pixId, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pixId, "active");
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-72 — texto de quem pediu só aparece na consulta depois que a equipe ENVIA o orçamento", () => {
  it("pedido feito com o e-mail de outra pessoa: lista e detalhe mostram só o que a loja sabe (nada do texto plantado)", async () => {
    const r = await Q.requestPublicQuote(pedidoAlheio(), { ip: null });
    const lista = await Q.listCustomerQuotes(visaoDe(VITIMA));
    const q = lista.find((x) => x.number === r.quoteNumber)!;
    semTextoPlantado(lista);                                    // o defeito: o texto plantado aparecia na consulta da vítima
    semTextoPlantado(await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(VITIMA)));
    expect(q.status).toBe("new_");
    expect(q.textsVisible).toBe(false);
    expect(q.message).toBeNull();
    expect(q.name).toBeNull(); expect(q.company).toBeNull();
    // o item do CATÁLOGO continua com o nome que vem da loja; o item descrito pelo visitante fica sem texto
    expect(q.items).toHaveLength(2);
    expect(q.items.find((i) => i.fromCatalog)?.description).toMatch(/\(100/);
    expect(q.items.find((i) => !i.fromCatalog)).toMatchObject({ description: null, quantity: 1 });
    const detalhe = await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(VITIMA));
    expect(detalhe?.textsVisible).toBe(false);
    semTextoPlantado(detalhe);
  });

  it("equipe abre e recusa direto (pedido falso): o texto plantado NUNCA aparece — nem em análise, nem recusado", async () => {
    const r = await Q.requestPublicQuote(pedidoAlheio(), { ip: null });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    semTextoPlantado(await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(VITIMA)));
    await Q.changeQuoteStatus(admin, r.quoteId, "rejected", "pedido falso", { expectedFrom: "in_progress" });
    const d = await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(VITIMA));
    expect(d?.status).toBe("rejected");
    semTextoPlantado(d);
    semTextoPlantado(await Q.listCustomerQuotes(visaoDe(VITIMA)));
  });

  it("pedido legítimo: depois que a equipe precifica e ENVIA, o cliente vê os itens descritos e as observações dele", async () => {
    const email = "cliente.r72@exemplo.com";
    const r = await Q.requestPublicQuote({ name: "Cliente R-72", email, phone: "(11) 98888-7777", message: "Entregar pela manhã",
      items: [{ description: "Fonte 5V 40A para painel", quantity: 3 }], idempotencyKey: crypto.randomUUID() }, { ip: null });
    expect((await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(email)))?.message).toBeNull();
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } });
    await Q.updateQuoteItem(admin, item.id, { unitPriceCents: 12_000 }, { expectedFrom: "in_progress" });
    await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 0, validUntil: new Date(Date.now() + 5 * 86_400_000) }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
    const d = (await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(email)))!;
    expect(d.textsVisible).toBe(true);
    expect(d.message).toBe("Entregar pela manhã");
    expect(d.items[0]).toMatchObject({ description: "Fonte 5V 40A para painel", fromCatalog: false, quantity: 3, unitPriceCents: 12_000 });
    expect(d.name).toBe("Cliente R-72");
    // depois do envio, o texto fica visível nos estados seguintes (o critério é `sentAt`, não o status "sent")
    await db.quote.update({ where: { id: r.quoteId }, data: { status: "accepted" } });   // o aceite em si é coberto pelas suítes do SEC-01
    const aceito = (await Q.listCustomerQuotes(visaoDe(email))).find((x) => x.number === r.quoteNumber)!;
    expect(aceito).toMatchObject({ status: "accepted", textsVisible: true, message: "Entregar pela manhã" });
    expect(aceito.items[0]?.description).toBe("Fonte 5V 40A para painel");
  });

  it("manutenção (revisão do #26): o item é FIXO da loja e continua visível; o relato do visitante segue a regra", async () => {
    const email = "manutencao.r72@exemplo.com";
    const r = await requestMaintenance({ issues: ["unknown"], details: "Painel apagou depois da chuva", contact: { name: "Cliente Manutenção", phone: "(11) 98888-7777", email } });
    const q = (await Q.findCustomerQuote({ quoteNumber: r.quoteNumber }, visaoDe(email)))!;
    expect(q).toMatchObject({ status: "new_", textsVisible: false, message: null });
    expect(q.items).toEqual([expect.objectContaining({ description: maintenanceLimits.quoteItemDescription, fromCatalog: false, quantity: 1 })]);
    expect(JSON.stringify(q)).not.toContain("depois da chuva");
  });

  // Arq. 29: o teste era instável — procurava "0800" no JSON inteiro, e um UUID sorteado pode conter essa sequência. A busca agora ignora ids e horários,
  // mas continua achando o texto plantado de verdade.
  it("a procura por texto plantado ignora UUID e horário, e continua pegando o vazamento real", () => {
    const comRuido = { id: "0b1c2d3e-0800-4f5a-8b6c-7d8e9f0a1b2c", createdAt: "2026-11-06T08:00:00.000Z", status: "new_" };
    expect(() => semTextoPlantado(comRuido)).not.toThrow();
    expect(() => semTextoPlantado({ ...comRuido, texto: PLANTADO.item })).toThrow();
    expect(() => semTextoPlantado({ ...comRuido, tel: "0800" })).toThrow();
  });
});
