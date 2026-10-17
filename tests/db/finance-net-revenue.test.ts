/**
 * Pacote financeiro (docs/03-funcionalidades/PACOTE_FINANCEIRO.md; R-129, R-130, R-131, R-132) — banco `_test`, serviços reais,
 * gateway de TESTE. Escrito ANTES do código: na `main` 708181d falha pelo motivo de cada risco.
 *  - R-130: o frete cobrado entra no faturamento; o desconto do pedido e o estorno parcial CONFIRMADO o reduzem; estorno sem
 *    resultado confirmado não abate (nunca "estornado por suposição"); devolver a cobrança adicional não abate; a taxa do meio de
 *    pagamento não some com o estorno parcial; rateio exato por linha (soma = valor do pedido).
 *  - R-131: custo de frete ausente → lucro "estimado" com a contagem (custo 0 informado não é ausente).
 *  - R-129: venda de kit grava o custo = soma dos componentes (site, orçamento e importação do Mercado Livre); componente sem
 *    custo → NULL (nunca zero).
 *  - R-132: sem `costs.read`, a margem por produto também é nula.
 * Revisão do PR #77 (doc §9): rateio exato de verdade com 3, 7 e 10 linhas nas seis colunas (A1); por produto, a receita é a dos
 * ITENS, sem o frete (A2); estorno observado "não reconhecido" deixa o lucro estimado (A3); com o #78, o orçamento com kit pelas
 * peças vira pedido (A4).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { costAt } from "@/modules/costs/costs.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus, setGatewayForTests } from "@/modules/payments/payments.service";
import { refundOrder, registerShipment } from "@/modules/orders/orders.service";
import * as Fin from "@/modules/finance/finance.service";
import * as Q from "@/modules/quotes/quotes.service";
import * as Imp from "@/modules/imports/imports.service";
import { moneyByProduct } from "@/modules/analytics/analytics.service";
import { getMetricDrill, periodTotals } from "@/modules/insights/insights.service";
import { getBusinessOverview } from "@/modules/insights/business-overview.service";
import type { PaymentGateway, ProviderRefund, RefundResult } from "@/modules/payments/ports/payment-gateway";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000001f1", email: "pf@x", name: "Admin PF", roles: ["admin"], permissions: [...roles.admin] };
/** finance.read sem costs.read (nenhum papel padrão é assim — R-132 é teórico, mas a regra tem de valer). */
const soFinanceiro: SessionUser = { ...admin, roles: ["custom"], permissions: ["finance.read", "orders.read"] };
const ADDR = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const SP = (s: string) => new Date(`${s}-03:00`);

/** Gateway de TESTE: estorno aprovado na hora (com id), ou resultado DESCONHECIDO (erro genérico). Nada sai da máquina. */
class TestRefunds implements PaymentGateway {
  id = "teste"; seq = 970_000; mode: "instant" | "unknown" = "instant"; done = new Map<string, ProviderRefund[]>();
  isConfigured() { return true; }
  async createPayment(): Promise<never> { throw new Error("não usado"); }
  async getPayment(externalId: string) { return { externalId, status: "approved" as const }; }
  async findPaymentsByReference() { return []; }
  async cancel() { /* nada */ }
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null }; }
  async refund(externalId: string, amountCents?: number): Promise<RefundResult> {
    if (this.mode === "unknown") throw new Error("tempo esgotado (teste)");   // sem resposta = resultado desconhecido
    const r: ProviderRefund = { providerRefundId: String(++this.seq), amountCents: amountCents!, status: "approved", createdAt: new Date() };
    this.done.set(externalId, [...(this.done.get(externalId) ?? []), r]);
    return { externalId, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: "approved" };
  }
  async listRefunds(externalId: string) { return (this.done.get(externalId) ?? []).map((x) => ({ ...x })); }
}
const gw = new TestRefunds();

let pix = ""; let off100 = ""; let pcb = ""; let pcbOffer = ""; let kit = ""; let kitOffer = ""; let kitSemCusto = ""; let kitSemCustoOffer = "";
let kitProprio = ""; let kitProprioOffer = "";
let dia = 0;
/** Cada cenário num dia próprio (junho/2026) para os KPIs do período lerem só aquele pedido. */
const proximoDia = () => { dia += 1; const d = String(dia).padStart(2, "0"); return { at: SP(`2026-06-${d}T12:00:00`), from: SP(`2026-06-${d}T00:00:00`), to: SP(`2026-06-${d}T23:59:59`) }; };

/** Pedido real pelo checkout (frete da tabela interna: R$ 25,00), pago pelo fluxo de pagamento, com a data do cenário. */
async function pedido(email: string, linhas: { offerId: string; qty: number }[], opts: { coupon?: string; feeCents?: number } = {}) {
  const t = Cart.newCartToken();
  for (const l of linhas) await Cart.addItem(t, null, l.offerId, l.qty);
  if (opts.coupon) await Cart.applyCoupon(t, opts.coupon);
  const o = await placeOrder(t, null, { name: "Cliente PF", email, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `pf-${o.orderId}`, gatewayFeeCents: opts.feeCents ?? 0 } });
  await applyPaymentStatus(p.id, "approved", { source: "manual" });
  const d = proximoDia();
  await db.$executeRaw`UPDATE orders SET placed_at = ${d.at} WHERE id = ${o.orderId}::uuid`;
  return { orderId: o.orderId, paymentId: p.id, periodo: { from: d.from, to: d.to, channel: "site" as const } };
}
/** Soma, por pedido, das colunas da view (as colunas novas só existem depois da migration do pacote). */
async function linhas(orderId: string, cols: string) {
  const [r] = await db.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${cols} FROM v_sale_lines WHERE order_ref = $1::uuid`, orderId);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? null : Number(v)]));
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  setGatewayForTests(gw);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  for (const [id, offerId, price] of [[pix, off100, 4975], [pcb, pcbOffer, 35000]] as const) {
    await db.product.update({ where: { id }, data: { needsReview: false } });
    await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: price });
    await addImage(admin, id, { url: "/u.jpg", alt: "f" });
    await updateProduct(admin, id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await recordMovement(admin, { productId: id, type: "in_", quantity: 100_000 });
    await setProductStatus(admin, id, "active");
  }
  // kit com componentes COM custo: 100 pixels + 1 PCB
  const k = await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" }, include: { offers: true } });
  kit = k.id; kitOffer = k.offers[0].id;
  await setBundleItems(admin, kit, [{ componentProductId: pix, quantity: 100 }, { componentProductId: pcb, quantity: 1 }]);
  // kit com um componente SEM custo (PCB-P29 não tem custo no seed)
  const pcb29 = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } })).id;
  await recordMovement(admin, { productId: pcb29, type: "in_", quantity: 1_000 });
  const k2 = await db.product.findUniqueOrThrow({ where: { sku: "KIT-RCV-10" }, include: { offers: true } });
  kitSemCusto = k2.id; kitSemCustoOffer = k2.offers[0].id;
  await setBundleItems(admin, kitSemCusto, [{ componentProductId: pix, quantity: 100 }, { componentProductId: pcb29, quantity: 1 }]);
  // kit com estoque PRÓPRIO (o orçamento reserva o próprio kit): mesma composição, custo = soma dos componentes
  const k3 = await db.product.findUniqueOrThrow({ where: { sku: "KIT-PCB-P39-PENDENTE" }, include: { offers: true } });
  kitProprio = k3.id; kitProprioOffer = k3.offers[0].id;
  await db.product.update({ where: { id: kitProprio }, data: { bundleStockMode: "own" } });
  await setBundleItems(admin, kitProprio, [{ componentProductId: pix, quantity: 100 }, { componentProductId: pcb, quantity: 1 }]);
  await recordMovement(admin, { productId: kitProprio, type: "in_", quantity: 10 });
  const NOMES: Record<string, string> = { [kit]: "Kit manutenção P3.9 (teste)", [kitSemCusto]: "Kit teste sem custo", [kitProprio]: "Kit teste estoque próprio" };
  for (const [id, offerId] of [[kit, kitOffer], [kitSemCusto, kitSemCustoOffer], [kitProprio, kitProprioOffer]] as const) {
    await db.product.update({ where: { id }, data: { needsReview: false, name: NOMES[id] } });
    await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: 60000 });
    await addImage(admin, id, { url: "/u.jpg", alt: "f" });
    await updateProduct(admin, id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await setProductStatus(admin, id, "active");
  }
  await db.setting.upsert({ where: { key: "store.origin_zip" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "loja", label: "CEP" }, update: { value: "01001-000" } });
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
  await db.coupon.create({ data: { code: "PF10", type: "fixed", value: 1000 } });
}, 180_000);
afterAll(async () => { setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-130 — o faturamento do site inclui o frete cobrado e abate desconto e estorno confirmado", () => {
  it("frete cobrado entra no faturamento e no lucro (1 pacote R$ 49,75 + frete R$ 25,00; custo de frete R$ 18,00)", async () => {
    const o = await pedido("pf.frete@exemplo.com", [{ offerId: off100, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(4975 + 2500);
    expect(k.shippingCostCents).toBe(1800);
    expect(k.costCents).toBe(1000);   // 100 pixels × R$ 0,10
    expect(k.profitCents).toBe(4975 + 2500 - 1000 - 1800);
    expect(k.avgTicketCents).toBe(7475);   // o que o cliente pagou
    expect(k).toMatchObject({ itemsRevenueCents: 4975, shippingChargedCents: 2500, discountCents: 0, refundedCents: 0, profitEstimated: false });
    // série e canais leem a mesma view
    const [dia1] = await Fin.getSeries(admin, o.periodo);
    expect(dia1).toMatchObject({ revenueCents: 7475, profitCents: 4975 + 2500 - 1000 - 1800, estimatedOrders: 0 });
    const site = (await Fin.getChannelComparison(admin, o.periodo)).find((c) => c.channel === "site")!;
    expect(site).toMatchObject({ revenueCents: 7475, estimatedOrders: 0 });
  });

  it("cupom (desconto do pedido) reduz o faturamento", async () => {
    const o = await pedido("pf.cupom@exemplo.com", [{ offerId: off100, qty: 2 }], { coupon: "PF10" });
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 0 });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.discountCents).toBe(1000);
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(9950 - 1000 + 2500);
    expect(k.revenueCents).toBe(order.totalCents);   // faturamento = o que o pedido cobrou
    expect(k).toMatchObject({ itemsRevenueCents: 9950, discountCents: 1000, shippingChargedCents: 2500 });
  });

  it("estorno parcial CONFIRMADO reduz o faturamento; a taxa do meio de pagamento continua contando", async () => {
    const o = await pedido("pf.estorno@exemplo.com", [{ offerId: off100, qty: 1 }], { feeCents: 300 });
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    gw.mode = "instant";
    expect((await refundOrder(admin, o.orderId, 1000, `pf-r-${randomUUID()}`)).status).toBe("succeeded");
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("partially_refunded");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");   // parcial: segue no faturamento
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(7475 - 1000);
    expect(k.refundedCents).toBe(1000);
    expect(k.gatewayFeeCents).toBe(300);   // antes, o pagamento `partially_refunded` sumia da conta da taxa
    expect(k.profitCents).toBe(7475 - 1000 - 1000 - 300 - 1800);
    expect(k.profitEstimated).toBe(false);
  });

  it("estorno com resultado DESCONHECIDO não abate (nunca por suposição) e deixa o lucro 'estimado' com a contagem", async () => {
    const o = await pedido("pf.desconhecido@exemplo.com", [{ offerId: off100, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    gw.mode = "unknown";
    expect((await refundOrder(admin, o.orderId, 1000, `pf-u-${randomUUID()}`)).status).toBe("unknown");
    gw.mode = "instant";
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(7475);
    expect(k.refundedCents).toBe(0);
    expect(k).toMatchObject({ profitEstimated: true, ordersWithRefundPending: 1, ordersWithoutShippingCost: 0 });
    expect(k.profitCents).not.toBeNull();
  });

  it("devolver a COBRANÇA ADICIONAL (não é o pagamento que liquidou o pedido) não reduz o faturamento", async () => {
    const o = await pedido("pf.adicional@exemplo.com", [{ offerId: off100, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    // a 2ª cobrança, já devolvida por inteiro no painel do Mercado Pago (estorno APROVADO observado por id). A trava de "uma
    // cobrança viva por pedido" impede criar outra aprovada aqui; devolvida, ela fica como na vida real depois do estorno
    const extra = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "refunded", amountCents: 7475, externalId: `pf-extra-${o.orderId}` } });
    await db.providerRefundObservation.create({ data: { paymentId: extra.id, providerRefundId: `obs-${o.orderId}`, amountCents: 7475, status: "approved", source: "teste" } });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).settledPaymentId).toBe(o.paymentId);
    const [{ out }] = await db.$queryRaw<{ out: number }[]>`SELECT payment_refunded_out(${extra.id}::uuid)::int AS out`;
    expect(out).toBe(7475);   // o dinheiro da 2ª cobrança voltou, mas ele nunca foi contado como venda
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(7475);
    expect(k.refundedCents).toBe(0);
  });

  it("legado sem identidade com DOIS pagamentos candidatos: nada é abatido e o pedido fica marcado ('estimado')", async () => {
    const o = await pedido("pf.legado@exemplo.com", [{ offerId: off100, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "refunded", amountCents: 7475, externalId: `pf-leg-${o.orderId}` } });
    await db.$executeRaw`UPDATE orders SET settled_payment_id = NULL WHERE id = ${o.orderId}::uuid`;
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(7475);
    expect(k).toMatchObject({ refundedCents: 0, profitEstimated: true, ordersWithRefundPending: 1 });
  });

  it("rateio exato: as linhas somam EXATAMENTE o frete cobrado e o pago (2 linhas, sem 'sobra R$ 0,01' — causa do R-133)", async () => {
    const o = await pedido("pf.rateio@exemplo.com", [{ offerId: off100, qty: 1 }, { offerId: pcbOffer, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 2500 });
    // 2500 × 4975/39975 = 311,1… e 2500 × 35000/39975 = 2188,8…: a divisão inteira perdia 1 centavo
    expect(await linhas(o.orderId, "SUM(shipping_cost_cents) AS pago, SUM(revenue_cents) AS fat")).toEqual({ pago: 2500, fat: 4975 + 35000 + 2500 });
    expect(await linhas(o.orderId, "SUM(shipping_charged_cents) AS cobrado, SUM(items_revenue_cents) AS itens")).toEqual({ cobrado: 2500, itens: 39975 });
  });
});

describe("R-131 — custo de frete ausente: lucro 'estimado' com a contagem", () => {
  it("pedido pago sem custo de frete registrado → lucro calculado, mas estimado; custo 0 informado → não é estimado", async () => {
    const o = await pedido("pf.semfrete@exemplo.com", [{ offerId: off100, qty: 1 }]);
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.profitCents).toBe(7475 - 1000);   // o custo ausente conta 0 na coluna…
    expect(k).toMatchObject({ profitEstimated: true, ordersWithoutShippingCost: 1, ordersWithRefundPending: 0 });   // …mas não é exato
    expect((await Fin.getSeries(admin, o.periodo))[0].estimatedOrders).toBe(1);
    expect((await Fin.getChannelComparison(admin, o.periodo)).find((c) => c.channel === "site")!.estimatedOrders).toBe(1);
    await registerShipment(admin, o.orderId, { provider: "Retirada", serviceName: "Retirada na loja", costCents: 0 });
    expect(await Fin.getKpis(admin, o.periodo)).toMatchObject({ profitEstimated: false, ordersWithoutShippingCost: 0 });
  });
});

describe("R-129 — venda de kit grava o custo (soma dos componentes)", () => {
  const custoKit = async () => (await costAt(pix))! * 100 + (await costAt(pcb))!;
  it("site: kit com componentes com custo grava a soma; kit com componente sem custo grava NULL (nunca zero)", async () => {
    const o = await pedido("pf.kit@exemplo.com", [{ offerId: kitOffer, qty: 2 }]);
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(item.unitCostSnapshotCents).toBe(await custoKit());
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.costCents).toBe(2 * (await custoKit()));
    expect(k.missingCostLines).toBe(0);
    expect(k.profitCents).not.toBeNull();
    const o2 = await pedido("pf.kit.semcusto@exemplo.com", [{ offerId: kitSemCustoOffer, qty: 1 }]);
    expect((await db.orderItem.findFirstOrThrow({ where: { orderId: o2.orderId } })).unitCostSnapshotCents).toBeNull();
    expect((await Fin.getKpis(admin, o2.periodo)).profitCents).toBeNull();
  });

  /** Orçamento ACEITO pelo cliente com 1 kit (frete R$ 20,00). */
  async function orcamentoAceito(email: string, offerId: string, ip: string) {
    const r = await Q.requestQuote({ name: "Cliente PF", email, phone: "11999994444", items: [{ offerId, quantity: 1 }] });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 2000, validUntil: new Date(Date.now() + 5 * 86_400_000) });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r.quoteId))! }, { customerEmail: email }, { ip });
    return r.quoteId;
  }
  it("orçamento: o pedido do orçamento com kit grava a soma", async () => {
    const email = "pf.kit.orcamento@exemplo.com";
    const id = await orcamentoAceito(email, kitProprioOffer, "pf-kit-1");
    const o = await Q.convertQuoteToOrder(admin, id, { name: "Cliente PF", email, phone: "11999994444", address: ADDR });
    expect((await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } })).unitCostSnapshotCents).toBe(await custoKit());
  });
  it("R-135 (corrigido no PR #78): orçamento com kit de estoque PELAS PEÇAS vira pedido, reserva as peças e grava o custo do kit", async () => {
    const email = "pf.kit.componentes@exemplo.com";
    const id = await orcamentoAceito(email, kitOffer, "pf-kit-2");
    const o = await Q.convertQuoteToOrder(admin, id, { name: "Cliente PF", email, phone: "11999994444", address: ADDR });
    const res = await db.stockReservation.findMany({ where: { orderId: o.orderId, status: "active" }, select: { productId: true, quantity: true } });
    expect(res.map((r) => [r.productId, r.quantity]).sort()).toEqual([[pix, 100], [pcb, 1]].sort());
    expect((await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } })).unitCostSnapshotCents).toBe(await custoKit());
    expect((await db.quote.findUniqueOrThrow({ where: { id } })).status).toBe("converted");
  });

  it("importação do Mercado Livre: prévia sem aviso de custo e venda importada com a soma; componente sem custo → NULL", async () => {
    await db.productAlias.create({ data: { alias: "ML-KIT-PF-1", productId: kit, offerId: kitOffer, source: "manual", status: "resolved" } });
    await db.productAlias.create({ data: { alias: "ML-KIT-PF-2", productId: kitSemCusto, offerId: kitSemCustoOffer, source: "manual", status: "resolved" } });
    const rows = [
      { date: "2026-09-28", line: "9900000000000001", sku: "ML-KIT-PF-1", qty: 1, unitPrice: 600, fee: 60, shipping: 20 },
      { date: "2026-09-28", line: "9900000000000002", sku: "ML-KIT-PF-2", qty: 1, unitPrice: 600, fee: 60, shipping: 20 },
    ];
    // depois de 30/08/2026 (vigência dos custos do seed): o custo da venda importada é o da DATA da venda
    const p = await Imp.previewMercadoLivreSales(admin, "kit.csv", rows);
    expect(p.counts.itemsWithoutCost).toBe(1);   // só o kit com componente sem custo
    await Imp.applyMercadoLivreSales(admin, p.importId);
    const com = await db.channelOrderItem.findFirstOrThrow({ where: { externalSku: "ML-KIT-PF-1" } });
    const sem = await db.channelOrderItem.findFirstOrThrow({ where: { externalSku: "ML-KIT-PF-2" } });
    expect(com.unitCostSnapshotCents).toBe(await custoKit());
    expect(sem.unitCostSnapshotCents).toBeNull();
  });
});

describe("R-132 — margem por produto exige costs.read", () => {
  it("sem costs.read: custo, lucro e MARGEM nulos; listas por margem vazias (a ordem já revelaria a margem)", async () => {
    const periodo = { from: SP("2026-06-01T00:00:00"), to: SP("2026-06-30T23:59:59") };
    const comCusto = await Fin.getProductPerformance(admin, periodo);
    expect(comCusto.topByMargin.length).toBeGreaterThan(0);
    const sem = await Fin.getProductPerformance(soFinanceiro, periodo);
    expect(sem.topByRevenue.length).toBeGreaterThan(0);
    expect(sem.topByRevenue.every((p) => p.costCents === null && p.profitCents === null && p.marginRatio === null)).toBe(true);
    expect(sem.topByMargin).toEqual([]);
    expect(sem.worstByMargin).toEqual([]);
  });
});

describe("revisão do PR #77 — rateio exato de verdade, por produto sem o frete, estorno não reconhecido", () => {
  /** Ofertas de produtos simples do seed, publicadas a R$ 10,00 (cada uma vira uma linha do pedido). */
  const ofertas: string[] = [];
  beforeAll(async () => {
    const skus = ["PIX-P39-IN", "PIX-P29", "PCB-P29", "RCV-DH7508", "RCV-DH7512", "RCV-MRV412", "RCV-MRV208N"];
    for (const sku of skus) {
      const pr = await db.product.findUniqueOrThrow({ where: { sku }, include: { offers: { orderBy: { packQty: "asc" } } } });
      await db.product.update({ where: { id: pr.id }, data: { needsReview: false, name: `Produto teste ${sku}`, descriptionHtml: "Produto de teste." } });
      if (!(await db.productImage.count({ where: { productId: pr.id } }))) await addImage(admin, pr.id, { url: "/u.jpg", alt: "f" });
      await updateProduct(admin, pr.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
      await recordMovement(admin, { productId: pr.id, type: "in_", quantity: 100_000 });
      const of = pr.offers.find((x) => !x.needsReview) ?? pr.offers[0];
      await db.productOffer.update({ where: { id: of.id }, data: { needsReview: false } });
      await setChannelPrice(admin, { channelCode: "site", offerId: of.id, regularPriceCents: 1000 });
      // só no banco de teste: alguns produtos do seed têm marca provisória e não passam no checklist de publicação
      if (pr.status !== "active") await db.product.update({ where: { id: pr.id }, data: { status: "active" } });
      ofertas.push(of.id);
    }
  }, 180_000);
  const SEIS = "SUM(discount_cents) AS desconto, SUM(shipping_charged_cents) AS cobrado, SUM(refunded_cents) AS estorno, SUM(gateway_fee_cents) AS taxa, SUM(shipping_cost_cents) AS pago, SUM(tax_cents) AS imposto, SUM(revenue_cents) AS fat";

  it("A1: 3 linhas (R$ 49,75 + R$ 350,00 + R$ 600,00) com frete de R$ 25,00, taxa R$ 2,99, frete pago R$ 25,01: cada coluna soma EXATAMENTE o do pedido", async () => {
    const o = await pedido("pf.rateio3@exemplo.com", [{ offerId: off100, qty: 1 }, { offerId: pcbOffer, qty: 1 }, { offerId: kitOffer, qty: 1 }], { feeCents: 299 });
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 2501 });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(await linhas(o.orderId, SEIS)).toEqual({ desconto: 0, cobrado: 2500, estorno: 0, taxa: 299, pago: 2501, imposto: 0, fat: order.totalCents });
  });

  it("A1: 7 linhas iguais de R$ 10,00 + cupom de R$ 10,00: o desconto das linhas soma EXATAMENTE R$ 10,00 (não R$ 10,01)", async () => {
    const o = await pedido("pf.rateio7@exemplo.com", ofertas.slice(0, 7).map((offerId) => ({ offerId, qty: 1 })), { coupon: "PF10", feeCents: 301 });
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1999 });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.discountCents).toBe(1000);
    expect(await linhas(o.orderId, SEIS)).toEqual({ desconto: 1000, cobrado: 2500, estorno: 0, taxa: 301, pago: 1999, imposto: 0, fat: order.totalCents });
  });

  it("A1: 10 linhas + estorno parcial confirmado de R$ 29,99: cada coluna soma exatamente o do pedido", async () => {
    const o = await pedido("pf.rateio10@exemplo.com", [...ofertas.map((offerId) => ({ offerId, qty: 1 })), { offerId: off100, qty: 1 }, { offerId: pcbOffer, qty: 1 }, { offerId: kitOffer, qty: 1 }], { feeCents: 997 });
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 3333 });
    gw.mode = "instant";
    expect((await refundOrder(admin, o.orderId, 2999, `pf-r10-${randomUUID()}`)).status).toBe("succeeded");
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(await linhas(o.orderId, SEIS)).toEqual({ desconto: 0, cobrado: 2500, estorno: 2999, taxa: 997, pago: 3333, imposto: 0, fat: order.totalCents - 2999 });
  });

  it("A3: estorno OBSERVADO no Mercado Pago com situação 'unrecognized' → não abate e o lucro fica 'estimado'", async () => {
    const o = await pedido("pf.unrecognized@exemplo.com", [{ offerId: off100, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    await db.providerRefundObservation.create({ data: { paymentId: o.paymentId, providerRefundId: `obs-unr-${o.orderId}`, amountCents: 1000, status: "unrecognized", source: "teste" } });
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.refundedCents).toBe(0);
    expect(k).toMatchObject({ profitEstimated: true, ordersWithRefundPending: 1 });
  });

  it("B5: estorno APROVADO só no Mercado Pago, no pagamento que liquidou → abate e o lucro é exato", async () => {
    const o = await pedido("pf.mp.aprovado@exemplo.com", [{ offerId: off100, qty: 1 }]);
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    await db.providerRefundObservation.create({ data: { paymentId: o.paymentId, providerRefundId: `obs-ok-${o.orderId}`, amountCents: 1000, status: "approved", source: "teste" } });
    const k = await Fin.getKpis(admin, o.periodo);
    expect(k.revenueCents).toBe(7475 - 1000);
    expect(k).toMatchObject({ refundedCents: 1000, profitEstimated: false });
  });

  it("A2: por produto vale a receita dos ITENS (sem o frete): preço por unidade e margem não mudam com o frete cobrado", async () => {
    const o = await pedido("pf.porproduto@exemplo.com", [{ offerId: off100, qty: 1 }]);   // R$ 49,75 + frete R$ 25,00, custo R$ 10,00
    const m = (await moneyByProduct({ from: o.periodo.from, to: o.periodo.to, days: 1, label: "" }, [pix], "site")).get(pix)!;
    expect(m.revenueCents).toBe(4975);
    expect(m.revenueCents / m.baseUnits).toBeCloseTo(49.75, 2);   // 49,75 centavos por pixel — não 74,75 com o frete
    expect(m.profitCents).toBe(4975 - 1000);
    expect(m.marginRatio).toBeCloseTo((4975 - 1000) / 4975, 6);
    const perf = await Fin.getProductPerformance(admin, o.periodo);
    expect(perf.topByRevenue.find((x) => x.productId === pix)).toMatchObject({ revenueCents: 4975, profitCents: 4975 - 1000 });
    // o total da loja continua com o frete
    expect((await Fin.getKpis(admin, o.periodo)).revenueCents).toBe(7475);
  });

  it("M1 (2ª revisão): com filtro de PRODUTO, o indicador (card e detalhe) = o card do produto = moneyByProduct — itens, sem frete", async () => {
    const o = await pedido("pf.m1@exemplo.com", [{ offerId: off100, qty: 1 }]);   // R$ 49,75 + frete R$ 25,00; custo R$ 10,00
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    const range = { from: o.periodo.from, to: o.periodo.to, days: 1, label: "" };
    const t = await periodTotals(range, "all", pix);
    const m = (await moneyByProduct(range, [pix])).get(pix)!;
    expect(t.revenueCents).toBe(4975);
    expect(m.revenueCents).toBe(4975);
    expect(t.profitCents).toBe(m.profitCents);
    expect(t.shippingCostCents).toBe(0);   // o frete pago é do pedido, não do produto
    const dia = o.periodo.from.toISOString().slice(0, 10);
    const d = await getMetricDrill(admin, "faturamento", { periodo: "personalizado", de: dia, ate: dia, produto: pix });
    expect(d.value).toBe(4975);
    expect(d.rows.find((x) => x.orderRef === o.orderId)).toMatchObject({ revenueCents: 4975, shippingCostCents: 0 });
    // sem filtro de produto, o total da loja segue com o frete cobrado e o pago
    expect(await periodTotals(range, "all")).toMatchObject({ revenueCents: 7475, shippingCostCents: 1800 });
  });

  it("N-1 (conferência final): com filtro de PRODUTO, a soma do GRÁFICO da Visão Geral = o card (receita, lucro e canal) — itens, sem frete", async () => {
    const o = await pedido("pf.n1@exemplo.com", [{ offerId: off100, qty: 1 }]);   // R$ 49,75 + frete R$ 25,00; custo R$ 10,00
    await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "PAC", costCents: 1800 });
    const dia = o.periodo.from.toISOString().slice(0, 10);
    const v = await getBusinessOverview(admin, { periodo: "personalizado", de: dia, ate: dia, produto: pix });
    const card = v.totals!.current;
    const pts = v.charts!.current;
    expect(card.revenueCents).toBe(4975);
    expect(pts.reduce((s, x) => s + x.revenueCents, 0)).toBe(card.revenueCents);
    expect(pts.reduce((s, x) => s + (x.profitCents ?? 0), 0)).toBe(card.profitCents);
    expect(v.charts!.channels).toMatchObject({ site: 4975, ml: 0 });
    // sem filtro, o gráfico segue o resultado da loja (com o frete): a mesma soma do card da loja
    const loja = await getBusinessOverview(admin, { periodo: "personalizado", de: dia, ate: dia });
    expect(loja.charts!.current.reduce((s, x) => s + x.revenueCents, 0)).toBe(loja.totals!.current.revenueCents);
  });
});
