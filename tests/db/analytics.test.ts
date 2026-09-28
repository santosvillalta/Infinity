/**
 * Etapa 23C.2 — analytics. Os eventos são criados pelos MESMOS pontos que a loja usa:
 * navegação pela coleta do navegador (`ingestBrowserEvent`), carrinho/pedido/pagamento pelos eventos do servidor,
 * e a compra pela reconciliação real do pagamento. Dinheiro sempre da view do Financeiro.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { adjustStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Imp from "@/modules/imports/imports.service";
import * as C from "@/modules/analytics/collect";
import * as A from "@/modules/analytics/analytics.service";
import fixture from "../fixtures/vendas-2026-09.json";

let admin: SessionUser;
const estoque: SessionUser = { id: "00000000-0000-4000-8000-0000000c2c01", email: "e@x", name: "e", roles: ["estoque"], permissions: [...roles.estoque] };
const financeiro: SessionUser = { id: "00000000-0000-4000-8000-0000000c2c02", email: "f@x", name: "f", roles: ["financeiro"], permissions: [...roles.financeiro] };
const UA_DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128 Safari/537.36";
const UA_MOBILE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const UA_BOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const HOJE = { periodo: "hoje" };
let publish: (sku: string, price: number) => Promise<string>;
let pixA = ""; let offA100 = ""; let offA500 = ""; let pcb = ""; let offPcb = "";

const ctx = (sessionId: string, ua = UA_DESKTOP, extra: Partial<C.RequestContext> = {}): C.RequestContext => ({ sessionId, userAgent: ua, optOut: false, ip: "203.0.113.9", siteHost: "loja.exemplo.com.br", ...extra });
const view = (s: string, productId: string, extra: Record<string, unknown> = {}, c: Partial<C.RequestContext> = {}) =>
  C.ingestBrowserEvent({ ...ctx(s), ...c }, { type: "product_view", eventId: randomUUID(), productId, ...extra });

const gw = { id: "mercadopago", isConfigured: () => true,
  createPayment: async (i: { idempotencyKey: string }) => ({ externalId: `mp-${i.idempotencyKey}`, status: "approved" as const }),
  getPayment: async (e: string) => ({ externalId: e, status: "approved" as const }),
  refund: async (e: string) => ({ externalId: e, refundedCents: 0, status: "refunded" as const }), cancel: async () => {},
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }) };

/** Compra real: carrinho → pedido (order_placed na sessão) → pagamento (payment_started) → aprovado → purchase_completed. */
async function compra(sessionId: string | null, lines: { offerId: string; qty: number }[]) {
  const t = Cart.newCartToken();
  for (const l of lines) await Cart.addItem(t, null, l.offerId, l.qty);
  const o = await placeOrder(t, null, { name: "Cliente Analytics", email: `a-${randomUUID()}@exemplo.com`, phone: "11999990000",
    address: { zip: "01001-000", street: "Rua de Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
  if (sessionId) await C.recordOrderEvents(ctx(sessionId), "order_placed", o.orderId);
  await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  if (sessionId) await C.recordOrderEvents(ctx(sessionId), "payment_started", o.orderId);
  return o.orderId;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id))!;
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw as never);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  publish = async (sku: string, price: number) => {
    const p = await db.product.findUniqueOrThrow({ where: { sku } });
    await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
    const offers = await db.productOffer.findMany({ where: { productId: p.id } });
    for (const o of offers) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: price * o.packQty });
    await addImage(admin, p.id, { url: `/u/${sku}.jpg` });
    await updateProduct(admin, p.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await adjustStock(admin, { productId: p.id, kind: "entrada", quantity: 100_000, reason: "teste analytics" });
    await setProductStatus(admin, p.id, "active");
    return p.id;
  };
  pixA = await publish("PIX-P39-OUT", 50);
  offA100 = (await db.productOffer.findFirstOrThrow({ where: { productId: pixA, packQty: 100 } })).id;
  offA500 = (await db.productOffer.findFirstOrThrow({ where: { productId: pixA, packQty: 500 } })).id;
  pcb = await publish("PCB-P39", 35000);
  offPcb = (await db.productOffer.findFirstOrThrow({ where: { productId: pcb } })).id;
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("23C.2 — coleta de eventos", () => {
  it("product_view aceito; refresh na mesma sessão em 30 min não conta de novo; outro produto conta", async () => {
    const s = randomUUID();
    expect(await view(s, pixA)).toEqual({ accepted: true });
    expect(await view(s, pixA)).toEqual({ accepted: false, reason: "duplicate" });
    expect(await view(s, pcb)).toEqual({ accepted: true });
    expect(await db.analyticsEvent.count({ where: { sessionId: s, type: "product_view" } })).toBe(2);
  });

  it("navegador NÃO fabrica carrinho, pagamento ou compra — nem pela aplicação, nem direto no banco", async () => {
    for (const type of ["purchase_completed", "payment_started", "add_to_cart", "order_placed"]) {
      expect(await C.ingestBrowserEvent(ctx(randomUUID()), { type, eventId: randomUUID(), productId: pixA })).toEqual({ accepted: false, reason: "invalid" });
    }
    await expect(db.analyticsEvent.create({ data: { eventId: randomUUID(), type: "purchase_completed", origin: "browser", sessionId: randomUUID(), productId: pixA } })).rejects.toThrow();
    expect(await db.analyticsEvent.count({ where: { origin: "browser", type: { in: ["purchase_completed", "payment_started", "add_to_cart"] } } })).toBe(0);
  });

  it("replay do mesmo event_id é descartado; campos extras (mass assignment) e produto não publicado são recusados", async () => {
    const s = randomUUID(); const id = randomUUID();
    expect(await C.ingestBrowserEvent(ctx(s), { type: "cart_view", eventId: id })).toEqual({ accepted: true });
    expect(await C.ingestBrowserEvent(ctx(s), { type: "cart_view", eventId: id })).toMatchObject({ reason: "duplicate" });
    expect(await C.ingestBrowserEvent(ctx(s), { type: "cart_view", eventId: randomUUID(), orderId: randomUUID(), revenue: 99999 })).toMatchObject({ reason: "invalid" });
    const rascunho = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } })).id;
    expect(await view(s, rascunho)).toMatchObject({ reason: "invalid" });
    expect(await C.ingestBrowserEvent(ctx(s), { type: "product_view", eventId: "nao-uuid", productId: pixA })).toMatchObject({ reason: "invalid" });
  });

  it("oferta que não é do produto é ignorada; metadado fora da allowlist não entra; sem IP/User-Agent gravados", async () => {
    const s = randomUUID();
    await view(s, pcb, { offerId: offA100 });                                   // oferta de OUTRO produto
    expect((await db.analyticsEvent.findFirstOrThrow({ where: { sessionId: s, productId: pcb } })).offerId).toBeNull();
    expect(await C.ingestBrowserEvent(ctx(s), { type: "shipping_option_selected", eventId: randomUUID(), shippingOption: "<script>alert(1)</script>" })).toMatchObject({ reason: "invalid" });
    await C.ingestBrowserEvent(ctx(s), { type: "shipping_option_selected", eventId: randomUUID(), shippingOption: "internal_table:table" });
    const row = await db.analyticsEvent.findFirstOrThrow({ where: { sessionId: s, type: "shipping_option_selected" } });
    expect(row.meta).toEqual({ option: "internal_table:table" });
    const json = JSON.stringify(await db.analyticsEvent.findMany({ where: { sessionId: s } }));
    for (const proibido of ["203.0.113.9", "Mozilla", "Windows NT", "loja.exemplo.com.br"]) expect(json).not.toContain(proibido);
    expect(row.device).toBe("desktop");
  });

  it("limite por sessão+IP barra abuso automatizado", async () => {
    const s = randomUUID(); let aceitos = 0; let barrados = 0;
    for (let i = 0; i < C.ANALYTICS_RATE.max + 5; i++) {
      const r = await C.ingestBrowserEvent(ctx(s), { type: "cart_view", eventId: randomUUID() });
      if (r.accepted) aceitos++; if (r.reason === "rate_limited") barrados++;
    }
    expect(aceitos).toBe(C.ANALYTICS_RATE.max);
    expect(barrados).toBe(5);
  });

  it("bot é marcado e fica fora das métricas; Sec-GPC/DNT e chave desligada não gravam nada", async () => {
    const bot = randomUUID();
    expect(await view(bot, pixA, {}, { userAgent: UA_BOT })).toMatchObject({ accepted: false, reason: "bot" });
    expect((await db.analyticsEvent.findFirstOrThrow({ where: { sessionId: bot } })).isBot).toBe(true);
    const gpc = randomUUID();
    expect(await view(gpc, pixA, {}, { optOut: true })).toMatchObject({ reason: "opt_out" });
    await updateSetting(admin, "analytics.enabled", false); C.resetAnalyticsCacheForTests();
    expect(await view(randomUUID(), pixA)).toMatchObject({ reason: "disabled" });
    await updateSetting(admin, "analytics.enabled", true); C.resetAnalyticsCacheForTests();
    expect(await db.analyticsEvent.count({ where: { sessionId: gpc } })).toBe(0);
  });

  it("origem por categoria; o host de origem não é guardado", () => {
    expect(C.sourceOf("www.google.com.br", "loja.exemplo.com.br")).toBe("search");
    expect(C.sourceOf("l.instagram.com", null)).toBe("social");
    expect(C.sourceOf("blog.fornecedor.com", null)).toBe("referral");
    expect(C.sourceOf("loja.exemplo.com.br", "loja.exemplo.com.br")).toBe("internal");
    expect(C.sourceOf(undefined, null)).toBe("direct");
    expect(C.sourceOf("<img onerror=x>", null)).toBe("unknown");
    expect(C.deviceOf(UA_MOBILE)).toBe("mobile");
    expect(C.isBotUA(null)).toBe(true);
  });
});

describe("23C.2 — funil estrito e compra confirmada pelo servidor", () => {
  let semRastreio = "";
  beforeAll(async () => {
    await db.analyticsEvent.deleteMany();                                       // cenário limpo e controlado
    const S = Array.from({ length: 5 }, () => randomUUID());
    for (const s of S) await view(s, pixA);                                     // 5 visualizam
    for (const s of S.slice(1)) await C.recordServerEvent(ctx(s), { type: "add_to_cart", productId: pixA, offerId: offA100, quantity: 2 }); // 4 adicionam
    await C.recordServerEvent(ctx(S[4]), { type: "add_to_cart", productId: pixA, offerId: offA500, quantity: 1 });                          // 2ª oferta, mesma sessão
    for (const s of S.slice(2)) await C.ingestBrowserEvent(ctx(s), { type: "checkout_started", eventId: randomUUID() }, [{ productId: pixA, offerId: offA100, quantity: 2 }]); // 3
    const sozinha = randomUUID();
    await C.recordServerEvent(ctx(sozinha), { type: "add_to_cart", productId: pixA, offerId: offA100, quantity: 1 }); // carrinho sem visualizar: fora do funil
    // S3 cria pedido e inicia pagamento, mas o pagamento NÃO é aprovado; S4 compra de verdade
    const pend = { ...gw, createPayment: async (i: { idempotencyKey: string }) => ({ externalId: `mp-${i.idempotencyKey}`, status: "pending" as const }) };
    Pay.setGatewayForTests(pend as never); await compra(S[3], [{ offerId: offA100, qty: 2 }]); Pay.setGatewayForTests(gw as never);
    await compra(S[4], [{ offerId: offA100, qty: 2 }, { offerId: offA500, qty: 1 }]);
    semRastreio = await compra(null, [{ offerId: offA100, qty: 1 }]);           // compra sem sessão rastreada
  });

  it("contagens por etapa, taxas, abandono e conversão final — nunca acima de 100%", async () => {
    const f = await A.getFunnel(admin, { ...HOJE, produto: pixA });
    expect(f.current.steps.map((s) => s.sessions)).toEqual([5, 4, 3, 2, 1]);
    expect(f.current.steps[1].rateFromPrevious).toBeCloseTo(0.8);
    expect(f.current.steps[1].dropFromPrevious).toBeCloseTo(0.2);
    expect(f.current.steps[4].rateFromPrevious).toBeCloseTo(0.5);
    expect(f.current.finalConversion).toBeCloseTo(0.2);
    expect(f.current.lowSample).toBe(true);                                     // 5 sessões < amostra mínima
    expect(f.current.views).toBe(5);
    expect(f.current.unitsPurchased).toBe(3);                                   // 2 × oferta 100 + 1 × oferta 500 (mesmo produto)
    expect(f.current.ordersPurchased).toBe(1);
    expect(f.untrackedPurchases).toBe(1);                                       // a compra sem sessão aparece à parte
    expect(f.current.steps.every((s) => s.rateFromPrevious === null || s.rateFromPrevious <= 1)).toBe(true);
  });

  it("compra só existe depois do pagamento aprovado e é idempotente", async () => {
    const pendentes = await db.order.findMany({ where: { status: "awaiting_payment" }, select: { id: true } });
    expect(await db.analyticsEvent.count({ where: { type: "purchase_completed", orderId: { in: pendentes.map((p) => p.id) } } })).toBe(0);
    const antes = await db.analyticsEvent.count({ where: { type: "purchase_completed", orderId: semRastreio } });
    await C.recordPurchase(semRastreio); await Pay.reconcileOrderForPayment(semRastreio, "approved", "retry");
    expect(await db.analyticsEvent.count({ where: { type: "purchase_completed", orderId: semRastreio } })).toBe(antes);
    expect(await db.analyticsEvent.count({ where: { type: "purchase_completed", origin: { not: "server" } } })).toBe(0);
  });

  it("compra sob webhook + polling + repetição simultâneos: exatamente um evento por item", async () => {
    const pend = { ...gw, createPayment: async (i: { idempotencyKey: string }) => ({ externalId: `mp-${i.idempotencyKey}`, status: "pending" as const }) };
    Pay.setGatewayForTests(pend as never);
    const s = randomUUID();
    const id = await compra(s, [{ offerId: offA100, qty: 1 }, { offerId: offA500, qty: 1 }]);
    Pay.setGatewayForTests(gw as never);                                        // gateway passa a dizer "aprovado"
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: id } });
    await db.payment.update({ where: { id: pay.id }, data: { updatedAt: new Date(Date.now() - 3_600_000) } });
    await Promise.all([
      Pay.applyPaymentStatus(pay.id, "approved", { source: "webhook" }),
      Pay.applyPaymentStatus(pay.id, "approved", { source: "webhook" }),
      Pay.pollPendingPayments(0),
      Pay.reconcileOrderForPayment(id, "approved", "retry"),
    ]);
    await C.recordPurchase(id);
    const eventos = await db.analyticsEvent.findMany({ where: { orderId: id, type: "purchase_completed" } });
    expect(eventos).toHaveLength(2);                                            // 2 itens → 2 eventos, nunca mais
    expect(eventos.every((e) => e.sessionId === s && e.origin === "server")).toBe(true);
  });

  it("bot e período sem dados: nada inventado", async () => {
    await view(randomUUID(), pixA, {}, { userAgent: UA_BOT });
    expect((await A.getFunnel(admin, { ...HOJE, produto: pixA })).current.steps[0].sessions).toBe(5);
    const vazio = await A.getFunnel(admin, { periodo: "personalizado", de: "2020-01-01", ate: "2020-01-31" });
    expect(vazio.current.steps.map((s) => s.sessions)).toEqual([0, 0, 0, 0, 0]);
    expect(vazio.current.finalConversion).toBeNull();
    expect(vazio.current.steps[1].rateFromPrevious).toBeNull();
  });

  it("filtro por dispositivo define a coorte pela visualização", async () => {
    const m = randomUUID();
    await view(m, pixA, {}, { userAgent: UA_MOBILE });
    const f = await A.getFunnel(admin, { ...HOJE, produto: pixA, dispositivo: "mobile" });
    expect(f.current.steps[0].sessions).toBe(1);
    expect(f.current.steps[1].sessions).toBe(0);
  });

  it("detalhe de uma etapa: por produto/dispositivo/origem/dia, total = soma, sem sessões individuais", async () => {
    const d = await A.getStepBreakdown(admin, "cart", HOJE);
    expect(d.totalSessions).toBe(d.byDevice.reduce((a, b) => a + b.sessions, 0));
    expect(JSON.stringify(d)).not.toMatch(/session_?id/i);
    await expect(A.getStepBreakdown(admin, "etapa-falsa", HOJE)).rejects.toThrow();
  });
});

describe("23C.2 — produto, comparação e canais", () => {
  it("desempenho do produto: funil + vendas reais + estoque + período anterior; custo ausente = NULL", async () => {
    await db.analyticsEvent.create({ data: { eventId: randomUUID(), type: "product_view", origin: "browser", sessionId: randomUUID(), productId: pixA, occurredAt: new Date(Date.now() - 86_400_000 * 2) } });
    const r = await A.getProductAnalytics(admin, pixA, { periodo: "7d" });
    expect(r.current.funnel.steps[0].sessions).toBeGreaterThanOrEqual(6);
    expect(r.current.sales.units).toBeGreaterThan(0);
    expect(r.current.sales.revenueCents).toBeGreaterThan(0);
    expect(r.stock.available).toBeGreaterThan(0);
    expect(r.previous.funnel.steps[0].sessions).toBe(0);                        // anterior: sem dados
    // produto SEM custo cadastrado que vendeu de verdade: receita existe, lucro/margem ficam NULL (nunca zero)
    const semCustoId = await publish("PIX-P39-IN", 40);
    expect(await db.productCost.count({ where: { productId: semCustoId } })).toBe(0);
    const offIn = await db.productOffer.findFirstOrThrow({ where: { productId: semCustoId } });
    await compra(randomUUID(), [{ offerId: offIn.id, qty: 1 }]);
    const semCusto = await A.getProductAnalytics(admin, semCustoId, HOJE);
    expect(semCusto.current.sales.units).toBe(1);
    expect(semCusto.current.sales.revenueCents).toBeGreaterThan(0);
    expect(semCusto.current.sales).toMatchObject({ costCents: null, profitCents: null, marginRatio: null });
    const comCusto = await A.getProductAnalytics(admin, pixA, HOJE);            // pixel tem custo: lucro calculado
    expect(typeof comCusto.current.sales.profitCents).toBe("number");
    const rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV208N" } })).id;
    const vazio = await A.getProductAnalytics(admin, rcv, HOJE);
    expect(vazio.current.sales).toMatchObject({ units: 0, profitCents: null, marginRatio: null });
  });

  it("comparação: volume ao lado da taxa; amostra pequena não lidera ranking por conversão", async () => {
    const s = randomUUID();                                                     // PCB: 1 visita → 1 compra (100%!)
    await view(s, pcb);
    await C.recordServerEvent(ctx(s), { type: "add_to_cart", productId: pcb, offerId: offPcb, quantity: 1 });
    await C.ingestBrowserEvent(ctx(s), { type: "checkout_started", eventId: randomUUID() }, [{ productId: pcb, offerId: offPcb, quantity: 1 }]);
    await compra(s, [{ offerId: offPcb, qty: 1 }]);
    const r = await A.compareProducts(admin, { ...HOJE, ordem: "conversao" });
    const linhaPcb = r.rows.find((x) => x.productId === pcb)!;
    expect(linhaPcb.conversion).toBe(1);
    expect(linhaPcb.lowSample).toBe(true);
    expect(linhaPcb.viewSessions).toBe(1);                                     // o volume vai junto
    expect(r.rows.filter((x) => x.lowSample).every((x) => r.rows.indexOf(x) >= r.rows.filter((y) => !y.lowSample).length)).toBe(true);
  });

  it("canais: TOTAL = Site + Mercado Livre; ML sem visualizações nem conversão inventadas", async () => {
    const planilha = fixture.rows.map((r) => ({ date: r.date, line: r.line, sku: r.sku, qty: r.qty, unitPrice: r.unitPrice, fee: r.fee, shipping: r.shipping }));
    const p = await Imp.previewMercadoLivreSales(admin, "vendas.csv", planilha);
    await Imp.applyMercadoLivreSales(admin, p.importId);   // alias "a confirmar" continua barrado (regra da Etapa 18)
    const f = { periodo: "personalizado", de: "2026-09-01", ate: "2026-09-30" };
    const o = await A.getChannelsOverview(admin, f);
    for (const k of ["revenueCents", "orders", "units", "feesCents", "shippingCostCents", "taxCents"] as const) {
      expect(o.current.total[k]).toBe(o.current.site[k] + o.current.mercado_livre[k]);
    }
    // o canal bate com os pedidos que REALMENTE entraram no período (fonte: channel_orders)
    const mlNoPeriodo = await db.channelOrder.count({ where: { orderedAt: { gte: new Date("2026-09-01T00:00:00-03:00"), lte: new Date("2026-09-30T23:59:59.999-03:00") } } });
    expect(mlNoPeriodo).toBeGreaterThan(0);
    expect(o.current.mercado_livre.orders).toBe(mlNoPeriodo);
    const ml = await A.getChannelDetail(admin, "mercado_livre", f);
    expect(ml.unavailable).toEqual(expect.arrayContaining(["Visualizações dos anúncios", "Conversão", "Perguntas", "Reputação"]));
    expect(JSON.stringify(ml)).not.toMatch(/"funnel"|"views"|"conversion"/);
    expect(ml.mercadoLivre!.listings.total).toBe(18);                          // anúncios ≠ produtos
    const site = await A.getChannelDetail(admin, "site", HOJE);
    expect(site.site!.funnel.steps).toHaveLength(5);
    await expect(A.getChannelDetail(admin, "shopee", HOJE)).rejects.toThrow();
  });
});

describe("23C.2 — segurança", () => {
  it("RBAC: sem finance.read não há funil, comparação nem canais; estoque vê o funil do produto sem dinheiro", async () => {
    for (const fn of [() => A.getFunnel(estoque, HOJE), () => A.compareProducts(estoque, HOJE), () => A.getChannelsOverview(estoque, HOJE),
      () => A.getChannelDetail(estoque, "site", HOJE), () => A.getStepBreakdown(estoque, "view", HOJE)]) await expect(fn()).rejects.toBeInstanceOf(ForbiddenError);
    const r = await A.getProductAnalytics(estoque, pixA, HOJE);
    expect(r.current.funnel.steps[0].sessions).toBeGreaterThan(0);
    expect(r.current.sales.revenueCents).toBeNull();
    expect(r.current.sales.profitCents).toBeNull();
  });

  it("financeiro com costs.read vê lucro; sem costs.read não vê nem ordena por lucro", async () => {
    const semCusto: SessionUser = { ...financeiro, permissions: financeiro.permissions.filter((p) => p !== "costs.read") };
    const o = await A.getChannelsOverview(semCusto, HOJE);
    expect(o.current.total.profitCents).toBeNull();
    await expect(A.compareProducts(semCusto, { ...HOJE, ordem: "lucro" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await A.compareProducts(semCusto, HOJE)).rows.every((r) => r.profitCents === null)).toBe(true);
  });

  it("IDOR e filtros maliciosos: id inválido/inexistente, injeção e período excessivo", async () => {
    await expect(A.getProductAnalytics(admin, "1 OR 1=1", HOJE)).rejects.toThrow();
    await expect(A.getProductAnalytics(admin, randomUUID(), HOJE)).rejects.toThrow(/não encontrad/);
    const inj = await A.getFunnel(admin, { periodo: "hoje", canal: "site'; DROP TABLE orders;--", produto: "x' OR '1'='1", dispositivo: "<script>", ordem: "1;--" });
    expect(inj.filters).toMatchObject({ canal: "all", produto: undefined, dispositivo: undefined });
    await expect(A.getFunnel(admin, { periodo: "personalizado", de: "2020-01-01", ate: "2026-12-31" })).rejects.toThrow(/366/);
    expect(await db.order.count()).toBeGreaterThan(0);                         // nada foi apagado
  });

  it("nenhum dado pessoal nas respostas de analytics", async () => {
    const tudo = JSON.stringify([await A.getFunnel(admin, HOJE), await A.compareProducts(admin, HOJE), await A.getChannelDetail(admin, "site", HOJE)]);
    for (const proibido of ["@exemplo.com", "Cliente Analytics", "Rua de Teste", "11999990000", "203.0.113.9"]) expect(tudo).not.toContain(proibido);
  });
});
