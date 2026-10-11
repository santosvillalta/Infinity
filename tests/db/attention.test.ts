/**
 * Etapa 23D.3A — Centro de Atenção. Prioridade determinística a partir dos insights da 23D.1:
 * regras unitárias com números explícitos + cenário real no banco (funil, vendas, estoque, canais).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ATTENTION } from "@config/attention";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { adjustStock, getStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import { getInsights, type Insight } from "@/modules/insights/engine.service";
import { insightFingerprint } from "@/modules/ai/context-builder";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { getAttentionItems, getAttentionSummary, impactOf, urgencyOf, priorityOf, type AttentionItem } from "@/modules/attention/attention.service";

let admin: SessionUser; let semCusto: SessionUser;
const estoque: SessionUser = { id: "00000000-0000-4000-8000-0000000d3a01", email: "e@x", name: "e", roles: ["estoque"], permissions: [...roles.estoque] };
const P7 = { periodo: "7d" };
const HORA = 3_600_000, DIA = 86_400_000;
let P = ""; let Q = ""; let R = ""; let Z = "";

const gw = { id: "mercadopago", isConfigured: () => true, createPayment: async (i: { idempotencyKey: string }) => ({ externalId: `mp-${i.idempotencyKey}`, status: "approved" as const }),
  getPayment: async (e: string) => ({ externalId: e, status: "approved" as const }), refund: async (e: string) => ({ externalId: e, refundedCents: 0, status: "refunded" as const }), cancel: async () => {},
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }) };

async function funil(productId: string, c: { view: number; cart?: number; checkout?: number; payment?: number; purchase?: number }, at = new Date(Date.now() - HORA)) {
  const types = [["product_view", c.view], ["add_to_cart", c.cart ?? 0], ["checkout_started", c.checkout ?? 0], ["payment_started", c.payment ?? 0], ["purchase_completed", c.purchase ?? 0]] as const;
  const sessions = Array.from({ length: c.view }, () => randomUUID());
  await db.analyticsEvent.createMany({ data: types.flatMap(([type, n]) => sessions.slice(0, n).map((s) => ({ eventId: randomUUID(), type, origin: type === "product_view" || type === "checkout_started" ? "browser" : "server", sessionId: s, productId, occurredAt: at }))) });
}
async function publish(sku: string, price: number) {
  const p = await db.product.findUniqueOrThrow({ where: { sku } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  for (const o of await db.productOffer.findMany({ where: { productId: p.id } })) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: price * o.packQty });
  await addImage(admin, p.id, { url: `/u/${sku}.jpg` });
  await updateProduct(admin, p.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await adjustStock(admin, { productId: p.id, kind: "entrada", quantity: 1000, reason: "teste" });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra
  return p.id;
}
async function comprar(productId: string, qty: number) {
  const offerId = (await db.productOffer.findFirstOrThrow({ where: { productId }, orderBy: { packQty: "asc" } })).id;
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qty);
  const o = await placeOrder(t, null, { name: "Cliente Atenção", email: `c-${randomUUID()}@exemplo.com`, phone: "11999990000", address: { zip: "01001-000", street: "Rua de Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
  await Pay.payOrder({ orderId: o.orderId, method: "pix" });
}
const ofProduct = (items: AttentionItem[], id: string, family: string) => items.find((i) => i.product?.id === id && i.family === family);
const ins = (m: Insight["metrics"], type: Insight["type"] = "queda"): Insight => ({ id: `${type}:x`, type, title: "t", description: "d", severity: "atencao", period: "p", evidence: [{ label: "x", value: "1" }], confidence: "media", confidenceReason: "r", suggestedAction: "a", href: "/admin", metrics: m });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id))!;
  semCusto = { ...admin, permissions: admin.permissions.filter((p) => p !== "costs.read") };
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw as never); setAiProviderForTests(null);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  P = await publish("PIX-P39-OUT", 50); Q = await publish("PCB-P39", 35000); R = await publish("RCV-DH7508", 20000); Z = await publish("PIX-P29", 30);
  // Q: vende 5 un. (R$ 1.750) e fica com 3 disponíveis → ~4 dias de estoque
  await comprar(Q, 5);
  const s = await getStock(Q);
  await adjustStock(admin, { productId: Q, kind: "correcao", quantity: s.reserved + 3, reason: "cenário" });
  // P: muito interesse, pouca compra, e interesse crescendo vs. período anterior
  await funil(Q, { view: 60, cart: 30, checkout: 25, payment: 20, purchase: 15 });
  await funil(P, { view: 80, cart: 40, checkout: 10, payment: 8, purchase: 1 });
  await funil(P, { view: 30, cart: 20, checkout: 15, payment: 12, purchase: 9 }, new Date(Date.now() - 9 * DIA));
  // R: 3 un. no site a R$ 200 e 3 un. no ML a R$ 100 (diferença entre canais; R tem custo cadastrado)
  await comprar(R, 3);
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: `A-${randomUUID()}`, orderedAt: new Date(Date.now() - HORA), grossCents: 30_000, importedFrom: "spreadsheet",
    items: { create: [{ productId: R, externalSku: "DH", quantity: 3, baseUnits: 3, unitPriceCents: 10_000, marketplaceFeeCents: 1800, unitCostSnapshotCents: 10_000 }] } } });
  // Z: publicado há mais de 60 dias, com estoque e sem vendas
  const antigo = new Date(Date.now() - 70 * DIA);
  await db.product.update({ where: { id: Z }, data: { createdAt: antigo } });
  await db.auditLog.updateMany({ where: { entityId: Z, action: "product.status.changed" }, data: { createdAt: antigo } });
});
afterAll(async () => { setAiProviderForTests(undefined); Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("23D.3A — regras com números explícitos", () => {
  it("impacto: parte do faturamento, sessões e ruptura; margem só com permissão", () => {
    expect(impactOf([ins({ revenueCents: 30_000, sessions: 120 })], 100_000, false).level).toBe("alto");      // 30% (+2) e 120 sessões (+1)
    expect(impactOf([ins({ revenueCents: 6_000, sessions: 40 })], 100_000, false).level).toBe("medio");      // 6% (+1) e 40 sessões (+0,5)
    expect(impactOf([ins({ revenueCents: 1_000, sessions: 10 })], 100_000, false)).toMatchObject({ level: "baixo", reasons: ["volume envolvido pequeno no período"] });
    const comMargem = impactOf([ins({ revenueCents: 6_000, marginDiffPp: 0.2 })], 100_000, true);
    const semMargem = impactOf([ins({ revenueCents: 6_000, marginDiffPp: 0.2 })], 100_000, false);
    expect(comMargem.reasons.join(" ")).toMatch(/margem difere 20 p\.p\./);
    expect(semMargem.reasons.join(" ")).not.toMatch(/margem/i);                                                // nem entra, nem aparece
    expect([comMargem.level, semMargem.level]).toEqual(["medio", "baixo"]);
  });

  it("urgência: ruptura próxima, gargalo atual, queda forte e crescimento rápido", () => {
    expect(urgencyOf([ins({ daysOfCover: 5 }, "risco_estoque")])).toMatchObject({ level: "alto", reason: "estoque acaba em cerca de 5 dia(s)" });
    expect(urgencyOf([ins({ daysOfCover: 10 }, "risco_estoque")]).level).toBe("medio");
    expect(urgencyOf([ins({}, "gargalo_checkout")]).level).toBe("alto");
    expect(urgencyOf([ins({ changeRel: -0.6 })]).level).toBe("alto");
    expect(urgencyOf([ins({ changeRel: -0.35 })]).level).toBe("medio");
    expect(urgencyOf([ins({ changeRel: 1.2 }, "interesse_crescendo")]).level).toBe("medio");
    expect(urgencyOf([ins({}, "estoque_sem_giro")]).level).toBe("baixo");
  });

  it("prioridade = impacto + urgência ± esforço; confiança baixa limita a 'média'", () => {
    expect(priorityOf("alto", "alto", "baixo", "media")).toMatchObject({ priority: "alta", score: 6.5, capped: false });
    expect(priorityOf("alto", "alto", "baixo", "baixa")).toMatchObject({ priority: "media", capped: true });
    expect(priorityOf("baixo", "medio", "medio", "alta")).toMatchObject({ priority: "media", score: 3 });
    expect(priorityOf("baixo", "baixo", "medio", "alta")).toMatchObject({ priority: "baixa", score: 2 });
    expect(priorityOf("medio", "alto", "alto", "alta").score).toBe(4.5);                                     // esforço alto tira meio ponto
    expect(ATTENTION.highAt).toBe(5);
  });
});

describe("23D.3A — cenário real", () => {
  it("alta: ruptura de produto relevante; média: conversão baixa; baixa: estoque parado — com motivos", async () => {
    const r = await getAttentionItems(admin, P7);
    const ruptura = ofProduct(r.items, Q, "ruptura")!;
    expect(ruptura).toMatchObject({ priority: "alta", impact: "alto", urgency: "alto", effort: "baixo" });
    expect(ruptura.reasons.join(" ")).toMatch(/Impacto alto: produto responde por \d+% do faturamento.*risco de perder vendas/);
    expect(ruptura.reasons.join(" ")).toMatch(/Urgência alto: estoque acaba em cerca de \d+ dia\(s\)/);
    const conv = ofProduct(r.items, P, "conversao")!;
    // queda de conversão de 30% → 1,25% (−96%) torna a urgência alta; sem faturamento no período, o impacto é baixo → média
    expect(conv).toMatchObject({ priority: "media", impact: "baixo", urgency: "alto", effort: "medio" });
    expect(conv.reasons.join(" ")).toMatch(/Urgência alto: queda recente de 96%/);
    const parado = ofProduct(r.items, Z, "estoque_parado")!;
    expect(parado).toMatchObject({ priority: "baixa", impact: "baixo", urgency: "baixo" });
    for (const i of r.items) expect(i.reasons.slice(0, 3).map((x) => x.split(" ")[0])).toEqual(["Impacto", "Urgência", "Esforço"]);
  });

  it("agrupa sinais do mesmo problema preservando cada evidência; não junta problemas diferentes do mesmo produto", async () => {
    const r = await getAttentionItems(admin, P7);
    const conv = ofProduct(r.items, P, "conversao")!;
    const tipos = conv.insights.map((i) => i.id.split(":").slice(0, 2).join(":"));
    expect(tipos).toEqual(expect.arrayContaining(["interesse_sem_conversao:" + P, "carrinho_sem_compra:" + P, "queda:conversao"]));
    const brutos = (await getInsights(admin, P7)).insights.filter((i) => conv.insights.some((m) => m.id === i.id));
    expect(conv.evidence).toHaveLength(brutos.reduce((a, i) => a + i.evidence.length, 0));           // nenhuma evidência perdida
    expect(conv.reasons.join(" ")).toMatch(/3 sinais consistentes/);
    const crescendo = ofProduct(r.items, P, "demanda_em_alta")!;                                      // mesmo produto, outro problema
    expect(crescendo).toBeTruthy();
    expect(crescendo.id).not.toBe(conv.id);
    expect(r.items.filter((i) => i.product?.id === P).length).toBeGreaterThanOrEqual(2);
  });

  it("ordenação: alta → média → baixa; ids determinísticos entre chamadas", async () => {
    const a = await getAttentionItems(admin, P7);
    const ordem = a.items.map((i) => ({ alta: 0, media: 1, baixa: 2 })[i.priority]);
    expect(ordem).toEqual([...ordem].sort((x, y) => x - y));
    const b = await getAttentionItems(admin, P7);
    expect(b.items.map((i) => i.id)).toEqual(a.items.map((i) => i.id));
    expect(a.counts.total).toBe(a.counts.alta + a.counts.media + a.counts.baixa);
    expect((await getAttentionSummary(admin, P7)).top).toHaveLength(Math.min(3, a.items.length));
  });

  it("sem costs.read: margem não entra no cálculo nem nos motivos; prioridade continua funcionando", async () => {
    const comCusto = ofProduct((await getAttentionItems(admin, P7)).items, R, "canais")!;
    expect(comCusto.reasons.join(" ")).toMatch(/margem difere/);
    const r = await getAttentionItems(semCusto, P7);
    const semC = ofProduct(r.items, R, "canais")!;
    expect(semC).toBeTruthy();
    expect(JSON.stringify(semC)).not.toMatch(/margem/i);
    expect(JSON.stringify(r)).not.toMatch(/marginDiffPp|lucro|custo/i);
    expect(ofProduct(r.items, Q, "ruptura")!.priority).toBe("alta");                                  // continua funcionando
  });

  it("filtros: prioridade, tipo, produto e canal; valores inválidos voltam ao padrão", async () => {
    expect((await getAttentionItems(admin, { ...P7, prioridade: "baixa" })).items.every((i) => i.priority === "baixa")).toBe(true);
    expect((await getAttentionItems(admin, { ...P7, tipo: "risco_estoque" })).items.every((i) => i.family === "ruptura")).toBe(true);
    expect((await getAttentionItems(admin, { ...P7, produto: P })).items.every((i) => i.product?.id === P)).toBe(true);
    const ml = await getAttentionItems(admin, { ...P7, canal: "mercado_livre" });
    expect(ml.items.some((i) => ["conversao", "demanda_em_alta", "checkout", "frete"].includes(i.family))).toBe(false);
    const lixo = await getAttentionItems(admin, { ...P7, prioridade: "urgentissima", tipo: "DROP", produto: "1 OR 1=1", priority: "alta", highAt: 0 });
    expect(lixo.filters).toMatchObject({ prioridade: undefined, tipo: undefined, produto: undefined });
    expect(lixo.items.map((i) => i.priority)).toEqual((await getAttentionItems(admin, P7)).items.map((i) => i.priority));  // cliente não mexe na prioridade
  });

  it("RBAC, IDOR e período vazio", async () => {
    await expect(getAttentionItems(estoque, P7)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await getAttentionItems(admin, { ...P7, produto: randomUUID() })).items).toEqual([]);
    const vazio = await getAttentionItems(admin, { periodo: "personalizado", de: "2020-01-01", ate: "2020-01-31" });
    expect(vazio.items.every((i) => i.family === "estoque_parado")).toBe(true);                        // único critério independente do período
    await expect(getAttentionItems(admin, { periodo: "personalizado", de: "2019-01-01", ate: "2026-12-31" })).rejects.toThrow(/366/);
  });

  it("sem PII e sem escrita operacional", async () => {
    const foto = async () => JSON.stringify([await db.product.findMany({ select: { id: true, status: true, stockOnHandCached: true, stockReservedCached: true }, orderBy: { id: "asc" } }),
      await db.channelPrice.findMany({ select: { id: true, regularPriceCents: true }, orderBy: { id: "asc" } }), await db.order.count(), await db.inventoryMovement.count(),
      await db.promotion.count(), await db.auditLog.count(), await db.aiInterpretation.count()]);
    const antes = await foto();
    const json = JSON.stringify(await getAttentionItems(admin, P7));
    expect(await foto()).toBe(antes);
    for (const k of ["@exemplo.com", "Cliente Atenção", "Rua de Teste", "11999990000"]) expect(json).not.toContain(k);
    expect(json).not.toMatch(/session_?id|"sessionId"/i);
  });

  it("IA ausente não quebra; análise da 23D.2 existente é anexada (abaixo das evidências)", async () => {
    const semIa = await getAttentionItems(admin, P7);
    expect(semIa.items.every((i) => i.ai === undefined)).toBe(true);
    const insight = (await getInsights(admin, P7)).insights.find((i) => i.id.startsWith("risco_estoque:"))!;
    await db.aiInterpretation.create({ data: { contextHash: `t-${randomUUID()}`, insightId: insight.id, insightType: insight.type, insightFingerprint: insightFingerprint(insight), costScope: true,
      productId: Q, periodLabel: insight.period, provider: "fake", model: "fake-1", promptVersion: "insights-v1", sources: [], createdAt: new Date(), expiresAt: new Date(Date.now() + DIA),
      output: { summary: "s", evidence: [], interpretation: "i", confidence: "media", confidence_reason: "r", recommended_actions: [{ category: "verificar_estoque", text: "t" }], caveats: [] } } });
    const comIa = ofProduct((await getAttentionItems(admin, P7)).items, Q, "ruptura")!;
    expect(comIa.ai?.status).toBe("ready");
    expect(ofProduct((await getAttentionItems(semCusto, P7)).items, Q, "ruptura")!.ai).toBeUndefined();  // gerada com custo: não aparece sem costs.read
  });
});
