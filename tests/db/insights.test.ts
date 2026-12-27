/**
 * Etapa 23C.1 — visão geral e drill-down. Foco: totais reconciliáveis com as linhas, permissões por dado,
 * IDOR, entradas validadas, custo ausente, cupom, frete cobrado × real, transporte parcial, período vazio.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { fromDecimal } from "@/lib/money";
import { costAt } from "@/modules/costs/costs.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { adjustStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { upsertCoupon } from "./helpers/coupons";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Orders from "@/modules/orders/orders.service";
import { getKpis } from "@/modules/finance/finance.service";
import * as I from "@/modules/insights/insights.service";
import fixture from "../fixtures/vendas-2026-09.json";
import type { PaymentGateway } from "@/modules/payments/ports/payment-gateway";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000023c1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const semCusto: SessionUser = { ...admin, roles: ["x"], permissions: ["finance.read", "orders.read", "products.read"] };
const atendimento: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };
const nobody: SessionUser = { ...admin, roles: [], permissions: [] };
const SEMANA = { periodo: "personalizado", de: "2026-09-07", ate: "2026-09-13" };
const gw: PaymentGateway = { id: "mercadopago", isConfigured: () => true, createPayment: async () => ({ externalId: `mp-${Math.random()}`, status: "approved", feeCents: 150 }),
  getPayment: async (e) => ({ externalId: e, status: "approved" }), refund: async (e) => ({ externalId: e, refundedCents: 0, status: "refunded" }), listRefunds: async () => [], findPaymentsByReference: async () => [], cancel: async () => {},
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }) };
let pix = ""; let off100 = ""; let pcb = ""; let pcbOffer = ""; let pedidoCupom = ""; let pedidoSemEnvio = ""; let pedidoSemCusto = ""; let semCustoProd = "";

async function importarPlanilha() {
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const byOrder = new Map<string, typeof fixture.rows>();
  for (const r of fixture.rows) { const base = r.line.replace(/-[A-Z]$/, ""); byOrder.set(base, [...(byOrder.get(base) ?? []), r]); }
  for (const [externalOrderId, rows] of byOrder) {
    const orderedAt = new Date(`${rows[0].date}T12:00:00-03:00`);
    const items = [];
    for (const r of rows) {
      const alias = await db.productAlias.findUniqueOrThrow({ where: { alias: r.sku }, include: { offer: true } });
      items.push({ productId: alias.productId!, offerId: alias.offerId, externalSku: r.sku, quantity: r.qty, baseUnits: r.qty * (alias.offer?.packQty ?? 1),
        unitPriceCents: fromDecimal(r.unitPrice), marketplaceFeeCents: fromDecimal(r.fee), shippingCostCents: fromDecimal(r.shipping), taxCents: 0, unitCostSnapshotCents: await costAt(alias.productId!, orderedAt) });
    }
    await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId, orderedAt, grossCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0), importedFrom: "spreadsheet", items: { create: items } } });
  }
}
const DADOS = (email: string, city = "Campinas", state = "SP") => ({ name: "Cliente Visão", email, phone: "11999990000", address: { zip: "13010-000", street: "Rua de Teste", number: "10", district: "Centro", city, state } });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  await updateSetting(admin, "shipping.default_lead_time_days", 2);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  for (const [id, offerId, price] of [[pix, off100, 4975], [pcb, pcbOffer, 35000]] as const) {
    await db.product.update({ where: { id }, data: { needsReview: false } });
    await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: price });
    await addImage(admin, id, { url: "/u.jpg" });
    await updateProduct(admin, id, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
    await adjustStock(admin, { productId: id, kind: "entrada", quantity: 100_000, reason: "teste" });
    await setProductStatus(admin, id, "active");
  }
  // produto REAL do seed sem custo cadastrado (PCB-P29): para o cenário "custo ausente"
  semCustoProd = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } })).id;
  const semCustoOffer = (await db.productOffer.findFirstOrThrow({ where: { productId: semCustoProd } })).id;
  await db.product.update({ where: { id: semCustoProd }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: semCustoOffer, regularPriceCents: 20000 });
  await addImage(admin, semCustoProd, { url: "/u.jpg" });
  await updateProduct(admin, semCustoProd, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await adjustStock(admin, { productId: semCustoProd, kind: "entrada", quantity: 50, reason: "teste" });
  await setProductStatus(admin, semCustoProd, "active");
  await importarPlanilha();
  // pedido do site com 2 produtos, quantidades diferentes e cupom de 10%
  await upsertCoupon(admin, { code: "DEZ", type: "percent", value: 10, isActive: true });
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 3); await Cart.addItem(t, null, pcbOffer, 1); await Cart.applyCoupon(t, "DEZ");
  pedidoCupom = (await placeOrder(t, null, DADOS("cupom@exemplo.com"))).orderId;
  await Pay.payOrder({ orderId: pedidoCupom, method: "pix" });
  // registra expedição com custo real diferente do cobrado (transporte com informação parcial: sem rastreio)
  await Orders.registerShipment(admin, pedidoCupom, { provider: "transportadora-x", serviceName: "Rodoviário", costCents: 4200 });
  // pedido pago sem envio, com destino em outro estado
  const t2 = Cart.newCartToken(); await Cart.addItem(t2, null, off100, 1);
  pedidoSemEnvio = (await placeOrder(t2, null, DADOS("semenvio@exemplo.com", "Curitiba", "PR"))).orderId;
  await Pay.payOrder({ orderId: pedidoSemEnvio, method: "pix" });
  const t3 = Cart.newCartToken(); await Cart.addItem(t3, null, semCustoOffer, 2);
  pedidoSemCusto = (await placeOrder(t3, null, DADOS("semcusto@exemplo.com"))).orderId;
  await Pay.payOrder({ orderId: pedidoSemCusto, method: "pix" });
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("23C.1 — drill-down reconcilia com o card", () => {
  it("semana de 07/09 (conjunto histórico): card e soma das linhas = números da planilha", async () => {
    const d = await I.getMetricDrill(admin, "faturamento", SEMANA);
    expect(d.value).toBe(161373);
    expect(d.rows.reduce((s, r) => s + r.revenueCents, 0)).toBe(d.value);
    expect(d.rows.reduce((s, r) => s + r.items, 0)).toBe(8);
    expect(d.rows).toHaveLength(6);                                                 // 6 pedidos distintos
    expect((await I.getMetricDrill(admin, "pedidos", SEMANA)).value).toBe(6);
    expect((await I.getMetricDrill(admin, "lucro", SEMANA)).value).toBe(43737);
    expect((await I.getMetricDrill(admin, "margem", SEMANA)).value).toBeCloseTo(0.2710, 3);
    // mesma base do Financeiro
    const k = await getKpis(admin, { from: d.range.from, to: d.range.to });
    expect(k.revenueCents).toBe(d.value);
    // lucro das linhas soma o lucro do card quando todo custo é conhecido
    expect(d.rows.reduce((s, r) => s + (r.profitCents ?? 0), 0)).toBe(43737);
  });

  it("filtros: canal e produto recortam card e linhas juntos; período sem dados = zero, sem inventar", async () => {
    const ml = await I.getMetricDrill(admin, "faturamento", { ...SEMANA, canal: "mercado_livre" });
    expect(ml.value).toBe(161373);
    const site = await I.getMetricDrill(admin, "faturamento", { ...SEMANA, canal: "site" });
    expect(site.value).toBe(0); expect(site.rows).toEqual([]);
    const soPcb = await I.getMetricDrill(admin, "itens", { periodo: "ano", produto: pcb });
    expect(soPcb.rows.reduce((s, r) => s + r.items, 0)).toBe(soPcb.value);
    const vazio = await I.getMetricDrill(admin, "faturamento", { periodo: "personalizado", de: "2025-01-01", ate: "2025-01-31" });
    expect(vazio).toMatchObject({ value: 0, rows: [] });
    expect((await I.getMetricDrill(admin, "ticket", { periodo: "personalizado", de: "2025-01-01", ate: "2025-01-31" })).value).toBeNull(); // sem pedido não há ticket
  });

  it("custo ausente: lucro e margem ficam indisponíveis (nunca zero), no card e na linha", async () => {
    const d = await I.getMetricDrill(admin, "lucro", { periodo: "hoje" });
    expect(d.current.missingCostLines).toBeGreaterThan(0);                          // PCB-P29 vendido hoje sem custo
    expect(d.value).toBeNull();
    expect((await I.getMetricDrill(admin, "margem", { periodo: "hoje" })).value).toBeNull();
    const linha = d.rows.find((r) => r.orderRef === pedidoSemCusto)!;
    expect(linha).toMatchObject({ costCents: null, profitCents: null });             // nunca zero
    const comCusto = d.rows.find((r) => r.orderRef === pedidoCupom)!;
    expect(comCusto.costCents).not.toBeNull();                                     // pedido com custo conhecido segue calculado
    expect(comCusto.profitCents).not.toBeNull();
  });

  it("comparação com o período anterior de mesma duração", async () => {
    const d = await I.getMetricDrill(admin, "faturamento", { periodo: "personalizado", de: "2026-09-14", ate: "2026-09-20" });
    expect(d.previousValue).toBe(161373);                                           // semana anterior = conjunto histórico
  });
});

describe("23C.1 — entradas validadas e limites", () => {
  it("período acima do limite, datas invertidas e métrica desconhecida são recusados", async () => {
    await expect(I.getMetricDrill(admin, "faturamento", { periodo: "personalizado", de: "2024-01-01", ate: "2026-01-01" })).rejects.toThrow(/366 dias/);
    await expect(I.getMetricDrill(admin, "faturamento", { periodo: "personalizado", de: "2026-09-10", ate: "2026-09-01" })).rejects.toThrow(/inválido/);
    await expect(I.getMetricDrill(admin, "custo_interno", SEMANA)).rejects.toThrow();
  });

  it("valores fora da allowlist caem no padrão seguro (canal, período, produto, página)", async () => {
    const i = I.periodInput.parse({ periodo: "DROP TABLE", canal: "'; --", produto: "nao-uuid", pagina: "-5" });
    expect(i).toEqual({ periodo: "30d", canal: "all", produto: undefined, pagina: 1 });
    expect(I.opsInput.parse({ filtro: "<script>", uf: "XX" })).toMatchObject({ filtro: "a_enviar", uf: undefined });
    expect(I.periodInput.parse({ pagina: "999999999" }).pagina).toBe(1);             // teto de paginação
  });
});

describe("23C.1 — permissões", () => {
  it("sem finance.read não há drill financeiro nem KPIs na visão geral", async () => {
    await expect(I.getMetricDrill(atendimento, "faturamento", SEMANA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(I.getMetricDrill(estoque, "lucro", SEMANA)).rejects.toBeInstanceOf(ForbiddenError);
    const ov = await I.getOverview(atendimento, {});
    expect(ov.kpis).toBeNull();
    expect(ov.attention.map((a) => a.key)).not.toContain("sem_custo");
    expect(ov.attention.map((a) => a.key)).toEqual(expect.arrayContaining(["a_preparar", "orcamentos"]));
  });

  it("finance.read sem costs.read: vê totais, não vê custo nem lucro por pedido", async () => {
    const d = await I.getMetricDrill(semCusto, "faturamento", SEMANA);
    expect(d.value).toBe(161373);
    expect(d.canSeeCost).toBe(false);
    expect(d.rows.every((r) => r.costCents === null && r.profitCents === null)).toBe(true);
    expect(JSON.stringify(d.rows)).not.toMatch(/"costCents":\d/);
  });

  it("operação e contexto do item exigem orders.read; sem acesso, nada", async () => {
    await expect(I.getOperations(estoque, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(I.getOperations(nobody, {})).rejects.toBeInstanceOf(ForbiddenError);
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: pedidoCupom } });
    await expect(I.getOrderItemContext(estoque, pedidoCupom, item.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await I.getNavBadges(nobody)).toEqual({});
  });

  it("IDOR: item de outro pedido na URL não é exibido", async () => {
    const itemDeOutro = await db.orderItem.findFirstOrThrow({ where: { orderId: pedidoSemEnvio } });
    await expect(I.getOrderItemContext(admin, pedidoCupom, itemDeOutro.id)).rejects.toThrow(/não encontrado/);
    await expect(I.getOrderItemContext(admin, "nao-uuid", itemDeOutro.id)).rejects.toThrow();
  });
});

describe("23C.1 — operação de hoje e contexto do item", () => {
  it("vários itens/quantidades, cupom, frete cobrado × real, transporte parcial e destino resumido", async () => {
    const ops = await I.getOperations(admin, { filtro: "todos" });
    const r = ops.rows.find((x) => x.orderId === pedidoCupom)!;
    expect(r.items.map((i) => [i.sku, i.quantity])).toEqual(expect.arrayContaining([["PIX-P39-OUT", 3], ["PCB-P39", 1]]));
    expect(r.items.find((i) => i.sku === "PIX-P39-OUT")).toMatchObject({ unitPriceCents: 4975, totalCents: 14925 });
    expect(r.couponCode).toBe("DEZ");
    expect(r.discountCents).toBe(Math.round((14925 + 35000) * 0.10));
    expect(r.totalCents).toBe(r.subtotalCents - r.discountCents + r.shippingChargedCents);
    expect(r.shippingRealCostCents).toBe(4200);
    expect(r).toMatchObject({ carrier: "transportadora-x", service: "Rodoviário", trackingCode: null, city: "Campinas", uf: "SP" });
    expect(r.nextAction).toMatch(/Postar e informar rastreio|Registrar expedição|Separar/);
    expect(r.shipDeadline).toBeInstanceOf(Date);                                    // prazo configurado pela loja (2 dias úteis)
    expect(JSON.stringify(r)).not.toMatch(/street|Rua de Teste|zip|13010|phone|email/); // endereço completo e contato fora da visão resumida
  });

  it("sem finance.read, o custo real do frete não aparece na operação", async () => {
    const r = (await I.getOperations(atendimento, { filtro: "todos" })).rows.find((x) => x.orderId === pedidoCupom)!;
    expect(r.shippingRealCostCents).toBeNull();
  });

  it("filtro por UF e 'atrasados' (sem inventar prazo)", async () => {
    const pr = await I.getOperations(admin, { filtro: "a_enviar", uf: "PR" });
    expect(pr.rows.map((x) => x.orderId)).toEqual([pedidoSemEnvio]);
    const atras = await I.getOperations(admin, { filtro: "atrasados" });
    expect(atras.rows).toEqual([]);                                                 // pagos agora: prazo ainda não venceu
    await db.order.update({ where: { id: pedidoSemEnvio }, data: { paidAt: new Date(Date.now() - 10 * 86_400_000) } });
    expect((await I.getOperations(admin, { filtro: "atrasados" })).rows.map((x) => x.orderId)).toEqual([pedidoSemEnvio]);
    expect((await I.getOverview(admin, {})).attention.find((a) => a.key === "atrasados")).toMatchObject({ count: 1, severity: "acao" });
  });

  it("contexto do item: custo ausente → lucro/margem indisponíveis; sem costs.read não vê custo", async () => {
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: pedidoCupom, productId: pix } });
    const c = await I.getOrderItemContext(admin, pedidoCupom, item.id);
    expect(c.product).toMatchObject({ quantity: 3, unitPriceCents: 4975 });
    expect(c.orderMoney.couponCode).toBe("DEZ");
    expect(c.finance).toMatchObject({ costKnown: true });
    expect(c.finance!.profitCents).not.toBeNull();
    expect(c.destination).toEqual({ customerName: "Cliente Visão", city: "Campinas", uf: "SP" });
    const itemSemCusto = await db.orderItem.findFirstOrThrow({ where: { orderId: pedidoSemCusto } });
    const sc = await I.getOrderItemContext(admin, pedidoSemCusto, itemSemCusto.id);
    expect(sc.finance).toMatchObject({ costKnown: false, costCents: null, profitCents: null, marginRatio: null });
    const s = await I.getOrderItemContext(semCusto, pedidoCupom, item.id);
    expect(s.finance).toMatchObject({ costCents: null, profitCents: null, canSeeCost: false });
  });

  it("resumo do produto: vendas reais; custo e lucro só com costs.read", async () => {
    const a = await I.getProductSummary(admin, pcb);
    expect(a.sales!.units).toBeGreaterThan(0);
    expect(a.sales!.revenueCents).toBeGreaterThan(0);
    const e = await I.getProductSummary(estoque, pcb);
    expect(e.sales).toBeNull();                                                     // sem finance.read
    expect(e.recentOrders).toBeNull();                                              // sem orders.read
    const s = await I.getProductSummary(semCusto, pcb);
    expect(s.currentCostCents).toBeNull();
    expect(s.sales!.costCents).toBeNull();
  });
});

describe("23C.1 — nenhuma métrica fictícia", () => {
  it("a visão geral só expõe métricas com fonte real (sem NF-e, perguntas, funil ou previsão de entrega)", async () => {
    const ov = await I.getOverview(admin, {});
    const texto = JSON.stringify(ov);
    for (const inexistente of ["nfe", "nota", "fiscal", "pergunta", "visualiza", "funil", "previs"]) expect(texto.toLowerCase()).not.toContain(inexistente);
    expect(Object.keys(ov.kpis!.current).sort()).toEqual(["costCents", "estimatedCostLines", "feesCents", "items", "marginRatio", "missingCostLines", "orders", "profitCents", "revenueCents", "shippingCostCents", "taxCents", "ticketCents"].sort());
  });
});
