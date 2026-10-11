/**
 * Etapa 23D.1 — motor de insights. Cenários montados com eventos e vendas reais no banco;
 * cada regra é verificada no caso positivo, no caso de amostra pequena e na ausência de afirmação causal.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { INSIGHT_THRESHOLDS as T } from "@config/insights";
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
import { getInsights, confidenceOf, type Insight } from "@/modules/insights/engine.service";

let admin: SessionUser;
const estoque: SessionUser = { id: "00000000-0000-4000-8000-0000000d1d01", email: "e@x", name: "e", roles: ["estoque"], permissions: [...roles.estoque] };
const P7 = { periodo: "7d" };
const HORA = 3_600_000, DIA = 86_400_000;
let P = ""; let Q = ""; let R = ""; let offQ = "";

const gw = { id: "mercadopago", isConfigured: () => true, createPayment: async (i: { idempotencyKey: string }) => ({ externalId: `mp-${i.idempotencyKey}`, status: "approved" as const }),
  getPayment: async (e: string) => ({ externalId: e, status: "approved" as const }), refund: async (e: string) => ({ externalId: e, refundedCents: 0, status: "refunded" as const }), cancel: async () => {},
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }) };

/** Funil estrito de N sessões para um produto: as primeiras `counts[k]` sessões chegam até a etapa k. */
async function funil(productId: string, c: { view: number; cart?: number; checkout?: number; payment?: number; purchase?: number }, at = new Date(Date.now() - HORA)) {
  const types = [["product_view", c.view], ["add_to_cart", c.cart ?? 0], ["checkout_started", c.checkout ?? 0], ["payment_started", c.payment ?? 0], ["purchase_completed", c.purchase ?? 0]] as const;
  const sessions = Array.from({ length: c.view }, () => randomUUID());
  const data = types.flatMap(([type, n]) => sessions.slice(0, n).map((s) => ({ eventId: randomUUID(), type, origin: type === "product_view" || type === "checkout_started" ? "browser" : "server", sessionId: s, productId, occurredAt: at, device: "desktop", source: "direct", quantity: type === "product_view" ? null : 1 })));
  await db.analyticsEvent.createMany({ data });
}
async function publish(sku: string, priceCents: number) {
  const p = await db.product.findUniqueOrThrow({ where: { sku } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  for (const o of await db.productOffer.findMany({ where: { productId: p.id } })) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: priceCents * o.packQty });
  await addImage(admin, p.id, { url: `/u/${sku}.jpg` });
  await updateProduct(admin, p.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await adjustStock(admin, { productId: p.id, kind: "entrada", quantity: 1000, reason: "teste" });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra
  return p.id;
}
async function comprar(offerId: string, qty: number) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qty);
  const o = await placeOrder(t, null, { name: "Cliente Insights", email: `i-${randomUUID()}@exemplo.com`, phone: "11999990000", address: { zip: "01001-000", street: "Rua de Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
  await Pay.payOrder({ orderId: o.orderId, method: "pix" });
}
const find = (list: Insight[], type: string, productId?: string) => list.find((i) => i.type === type && (!productId || i.product?.id === productId));

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id))!;
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw as never);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  P = await publish("PIX-P39-OUT", 50); Q = await publish("PCB-P39", 35000); R = await publish("RCV-DH7508", 20000);
  offQ = (await db.productOffer.findFirstOrThrow({ where: { productId: Q } })).id;
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("23D.1 — regras de funil", () => {
  beforeEach(async () => { await db.analyticsEvent.deleteMany(); });

  it("A+B: muito interesse e carrinho sem compra (P), com evidência numérica; Q converte bem e não aparece", async () => {
    await funil(Q, { view: 60, cart: 30, checkout: 25, payment: 20, purchase: 15 });
    await funil(P, { view: 80, cart: 40, checkout: 10, payment: 8, purchase: 1 });
    const r = await getInsights(admin, P7);
    const a = find(r.insights, "interesse_sem_conversao", P)!;
    expect(a).toBeTruthy();
    expect(a.description).toMatch(/80 sessões viram o produto, mas a conversão foi 1,3%/);
    expect(a.evidence.map((e) => e.label)).toEqual(expect.arrayContaining(["Conversão do produto", "Conversão média do site"]));
    expect(find(r.insights, "carrinho_sem_compra", P)!.evidence.find((e) => e.label === "Carrinho → compra")!.value).toBe("2,5%");
    expect(find(r.insights, "interesse_sem_conversao", Q)).toBeUndefined();
    expect(find(r.insights, "carrinho_sem_compra", Q)).toBeUndefined();
  });

  it("C: gargalo do checkout ao pagamento vira 'importante'", async () => {
    await funil(P, { view: 40, cart: 30, checkout: 30, payment: 5, purchase: 5 });
    const g = find((await getInsights(admin, P7)).insights, "gargalo_checkout")!;
    expect(g.severity).toBe("importante");
    expect(g.evidence.find((e) => e.label === "Taxa")!.value).toBe("16,7%");
    expect(g.href).toMatch(/^\/admin\/analytics\/etapa\/payment/);
  });

  it("D+E: interesse crescendo (P) e queda de interesse (Q) e de conversão (P), com o período anterior", async () => {
    const antes = new Date(Date.now() - 9 * DIA);
    await funil(P, { view: 30, cart: 20, checkout: 15, payment: 12, purchase: 9 }, antes);   // antes: 30% de conversão
    await funil(Q, { view: 100, cart: 30, checkout: 20, payment: 15, purchase: 10 }, antes);
    await funil(P, { view: 80, cart: 40, checkout: 10, payment: 8, purchase: 1 });            // agora: 1,25%
    await funil(Q, { view: 60, cart: 20, checkout: 12, payment: 10, purchase: 6 });
    const r = await getInsights(admin, P7);
    const cresc = find(r.insights, "interesse_crescendo", P)!;
    expect(cresc.title).toMatch(/\+167%/);
    expect(cresc.evidence[0]).toMatchObject({ value: "80", previous: "30" });
    const quedas = r.insights.filter((i) => i.type === "queda");
    expect(quedas.find((i) => i.product?.id === Q && i.id.includes("interesse"))!.title).toMatch(/-40%/);
    const conv = quedas.find((i) => i.product?.id === P && i.id.includes("conversao"))!;
    expect(conv.title).toMatch(/conversão caiu de 30,0% para 1,3%/);
  });

  it("amostra pequena: taxa de 100% com 2 sessões não gera destaque — vira 'dados insuficientes'", async () => {
    await funil(R, { view: 2, cart: 2, checkout: 2, payment: 2, purchase: 2 });
    await funil(P, { view: 10, cart: 8, checkout: 1, payment: 0, purchase: 0 });
    const r = await getInsights(admin, P7);
    expect(r.insights.filter((i) => i.product?.id === R || i.product?.id === P).filter((i) => i.type !== "estoque_sem_giro")).toEqual([]);
    expect(r.insufficient.some((x) => x.type === "interesse_sem_conversao" && /menos que 30/.test(x.reason))).toBe(true);
    expect(find(r.insights, "gargalo_checkout")).toBeUndefined();              // 1 sessão no checkout não conclui nada
  });

  it("I: sessões sem nenhuma opção de frete — associação, não causa", async () => {
    const at = new Date(Date.now() - HORA);
    await db.analyticsEvent.createMany({ data: Array.from({ length: 25 }, (_, k) => ({ eventId: randomUUID(), type: "shipping_calculated", origin: "browser", sessionId: randomUUID(), occurredAt: at, meta: { options: k < 5 ? 0 : 2 } })) });
    const s = find((await getInsights(admin, P7)).insights, "possivel_frete")!;
    expect(s.title).toMatch(/^5 sessão\(ões\) não receberam/);
    expect(s.description).toMatch(/associação/);
    expect(s.description).toMatch(/sem que isso prove a causa/);
    expect(s.href).toBe("/admin/frete#testar");
  });

  it("período sem dados: nenhum insight de comportamento", async () => {
    const r = await getInsights(admin, { periodo: "personalizado", de: "2020-01-01", ate: "2020-01-31" });
    expect(r.insights.filter((i) => i.type !== "estoque_sem_giro")).toEqual([]);
  });
});

describe("23D.1 — estoque e canais (vendas reais)", () => {
  it("F: risco de estoque pelo ritmo real de vendas; G: estoque sem giro por critério explícito", async () => {
    await comprar(offQ, 5);
    const s = await getStock(Q);
    await adjustStock(admin, { productId: Q, kind: "correcao", quantity: s.reserved + 3, reason: "cenário de teste" }); // disponível 3
    const r = await getInsights(admin, P7);
    const risco = find(r.insights, "risco_estoque", Q)!;
    expect(risco.severity).toBe("importante");                                   // 3 / (5/7) ≈ 4 dias
    expect(risco.description).toMatch(/estimativa pelo ritmo passado, não uma previsão/);
    // sem giro: produto publicado há mais de 60 dias, com estoque e zero vendas
    const velho = await publish("PIX-P29", 30);
    const antigo = new Date(Date.now() - (T.noSalesDays + 5) * DIA);
    await db.product.update({ where: { id: velho }, data: { createdAt: antigo } });
    // precaução A: cadastrado há muito, mas PUBLICADO agora → ainda não é "parado"
    expect(find((await getInsights(admin, P7)).insights, "estoque_sem_giro", velho)).toBeUndefined();
    await db.auditLog.updateMany({ where: { entityId: velho, action: "product.status.changed" }, data: { createdAt: antigo } });
    const semGiro = find((await getInsights(admin, P7)).insights, "estoque_sem_giro", velho)!;
    expect(semGiro.evidence.find((e) => e.label === "Publicado desde")).toBeTruthy();
    expect(semGiro.evidence.find((e) => e.label === "Disponível")!.value).toBe("1000");
    expect(find((await getInsights(admin, P7)).insights, "estoque_sem_giro", Q)).toBeUndefined();  // vendeu: não é "parado"
  });

  it("F com poucas vendas: ritmo não estimável, sem previsão", async () => {
    const offR = (await db.productOffer.findFirstOrThrow({ where: { productId: R } })).id;
    await comprar(offR, 1);
    const r = await getInsights(admin, P7);
    expect(find(r.insights, "risco_estoque", R)).toBeUndefined();
    expect(r.insufficient.some((x) => x.type === "risco_estoque" && /ritmo não estimável/.test(x.reason))).toBe(true);
  });

  it("H: diferença entre canais sem dizer qual é melhor; margem só com permissão de custo", async () => {
    const offR = (await db.productOffer.findFirstOrThrow({ where: { productId: R } })).id;
    await comprar(offR, 3);                                                      // site: R$ 200 por unidade
    const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: `T-${randomUUID()}`, orderedAt: new Date(Date.now() - HORA), grossCents: 30_000, importedFrom: "spreadsheet",
      items: { create: [{ productId: R, externalSku: "DH", quantity: 3, baseUnits: 3, unitPriceCents: 10_000, marketplaceFeeCents: 1800 }] } } });  // ML: R$ 100
    const r = await getInsights(admin, P7);
    const h = find(r.insights, "diferenca_canais", R)!;
    expect(h.description).toMatch(/Não indica qual canal é melhor/);
    expect(h.evidence.find((e) => e.label === "Preço por unidade (site / ML)")!.value).toMatch(/200,00.*100,00/);
    expect(h.evidence.some((e) => e.label.startsWith("Margem"))).toBe(true);
    const semCusto: SessionUser = { ...admin, permissions: admin.permissions.filter((p) => p !== "costs.read") };
    const h2 = find((await getInsights(semCusto, P7)).insights, "diferenca_canais", R)!;
    expect(h2.evidence.some((e) => e.label.startsWith("Margem"))).toBe(false);
    expect(JSON.stringify(h2)).not.toMatch(/margem/i);
  });
});

describe("23D.2 — precaução B: pacote ≠ unidade", () => {
  it("ML vende pacote de 100 a preço proporcional ao site por unidade: sem falsa diferença; pacotes distintos viram ressalva", async () => {
    await db.channelOrderItem.deleteMany(); await db.channelOrder.deleteMany();
    const offP = (await db.productOffer.findFirstOrThrow({ where: { productId: P, packQty: 100 } })).id;
    await comprar(offP, 3);                                                          // site: 3 pacotes de 100 a R$ 50,00/unidade-base... (preço 50 × 100)
    const site = await db.orderItem.findFirstOrThrow({ where: { productId: P }, orderBy: { id: "desc" } });
    const porUnidade = site.totalCents / site.baseUnits;
    const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: `B-${randomUUID()}`, orderedAt: new Date(Date.now() - HORA), grossCents: 0, importedFrom: "spreadsheet",
      items: { create: [{ productId: P, externalSku: "P3.9", quantity: 300, baseUnits: 300, unitPriceCents: Math.round(porUnidade), marketplaceFeeCents: 0 }] } } }); // ML: 300 unidades avulsas, mesmo preço/unidade
    const r = await getInsights(admin, P7);
    expect(find(r.insights, "diferenca_canais", P)).toBeUndefined();              // preço por unidade igual: nada a apontar
    // nominalmente seria "R$ 5.000 × R$ 50": o motor não compara o pacote com a unidade
  });
});

describe("23D.1 — contrato, confiança e segurança", () => {
  it("todo insight tem evidência, confiança explicada, ação e link; nenhuma afirmação causal", async () => {
    await funil(P, { view: 80, cart: 40, checkout: 10, payment: 8, purchase: 1 });
    const r = await getInsights(admin, P7);
    expect(r.insights.length).toBeGreaterThan(0);
    for (const i of r.insights) {
      expect(i.evidence.length, i.id).toBeGreaterThan(0);
      expect(i.confidenceReason.length, i.id).toBeGreaterThan(10);
      expect(i.suggestedAction.length, i.id).toBeGreaterThan(10);
      expect(i.href, i.id).toMatch(/^\/admin\//);
      expect(`${i.title} ${i.description} ${i.suggestedAction}`, i.id).not.toMatch(/\b(causou|causado por|por causa d[eo]|é a causa|está indo mal|com certeza)\b/i);
    }
  });

  it("confiança: amostra, efeito e consistência somam de forma previsível", () => {
    expect(confidenceOf(150, 2, true).level).toBe("alta");
    expect(confidenceOf(150, 1, null).level).toBe("media");
    expect(confidenceOf(60, 1, false).level).toBe("baixa");
    expect(confidenceOf(40, 3, true).level).toBe("media");
    expect(confidenceOf(40, 3, true).reason).toMatch(/amostra de 40 sessão\(ões\) \(pequena\)/);
  });

  it("filtros: severidade, tipo e produto; valores inválidos caem no padrão; limiares não vêm do navegador", async () => {
    const imp = await getInsights(admin, { ...P7, severidade: "importante" });
    expect(imp.insights.every((i) => i.severity === "importante")).toBe(true);
    const tipo = await getInsights(admin, { ...P7, tipo: "carrinho_sem_compra" });
    expect(tipo.insights.every((i) => i.type === "carrinho_sem_compra")).toBe(true);
    const so = await getInsights(admin, { ...P7, produto: P });
    expect(so.insights.every((i) => i.product?.id === P)).toBe(true);
    const lixo = await getInsights(admin, { ...P7, severidade: "<script>", tipo: "DROP", produto: "1 OR 1=1", minSessions: 1, highInterestSessions: 0 });
    expect(lixo.filters).toMatchObject({ severidade: undefined, tipo: undefined, produto: undefined });
    expect(lixo.thresholds.minSessions).toBe(T.minSessions);
    await expect(getInsights(admin, { periodo: "personalizado", de: "2019-01-01", ate: "2026-12-31" })).rejects.toThrow(/366/);
  });

  it("RBAC e privacidade: sem finance.read não há insights; nenhuma sessão ou dado pessoal na resposta", async () => {
    await expect(getInsights(estoque, P7)).rejects.toBeInstanceOf(ForbiddenError);
    const json = JSON.stringify(await getInsights(admin, P7));
    expect(json).not.toMatch(/session_?id|"sessionId"/i);
    for (const k of ["@exemplo.com", "Cliente Insights", "Rua de Teste", "11999990000"]) expect(json).not.toContain(k);
  });

  it("insights não alteram nada: estoque, preços e pedidos iguais antes e depois", async () => {
    const antes = JSON.stringify([await db.product.findMany({ select: { id: true, stockOnHandCached: true, status: true }, orderBy: { id: "asc" } }), await db.channelPrice.count(), await db.order.count(), await db.auditLog.count()]);
    await getInsights(admin, P7);
    const depois = JSON.stringify([await db.product.findMany({ select: { id: true, stockOnHandCached: true, status: true }, orderBy: { id: "asc" } }), await db.channelPrice.count(), await db.order.count(), await db.auditLog.count()]);
    expect(depois).toBe(antes);
  });
});
