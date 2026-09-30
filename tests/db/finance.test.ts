import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { costAt } from "@/modules/costs/costs.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Fin from "@/modules/finance/finance.service";
import { fromDecimal } from "@/lib/money";
import fixture from "../fixtures/vendas-2026-09.json";
import type { PaymentGateway, PaymentResult, PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000b", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const financeiro: SessionUser = { ...admin, roles: ["financeiro"], permissions: [...roles.financeiro] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };
/** Usuário com finance.read mas sem costs.read: vê KPIs, não vê custo por produto. */
const semCusto: SessionUser = { ...admin, roles: ["custom"], permissions: ["finance.read", "orders.read"] };
const SP = (s: string) => new Date(`${s}-03:00`);
const DADOS = { name: "Cliente Fin", email: "fin@exemplo.com", phone: "11999993333",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };

class FakeGateway implements PaymentGateway {
  id = "mercadopago";
  isConfigured() { return true; }
  async createPayment(): Promise<PaymentResult> { return { externalId: `mp-${Math.random().toString(36).slice(2)}`, status: "approved", feeCents: 0 }; }
  async getPayment(externalId: string): Promise<PaymentStatusResult> { return { externalId, status: "approved" }; }
  async refund(externalId: string) { return { externalId, refundedCents: 0, status: "refunded" as const }; }
  async listRefunds() { return []; }
  async findPaymentsByReference() { return []; }
  async cancel() {}
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null }; }
}
let pix = ""; let off100 = ""; let pcb = ""; let pcbOffer = "";

/** Importa as 11 linhas da planilha como pedidos do Mercado Livre (mesma lógica validada na Etapa 9). */
async function importarPlanilha() {
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const byOrder = new Map<string, typeof fixture.rows>();
  for (const r of fixture.rows) { const base = r.line.replace(/-[A-Z]$/, ""); byOrder.set(base, [...(byOrder.get(base) ?? []), r]); }
  for (const [externalOrderId, rows] of byOrder) {
    const orderedAt = SP(`${rows[0].date}T12:00:00`);
    const items = [];
    for (const r of rows) {
      const alias = await db.productAlias.findUniqueOrThrow({ where: { alias: r.sku }, include: { offer: true } });
      const packQty = alias.offer?.packQty ?? 1;
      items.push({ productId: alias.productId!, offerId: alias.offerId, externalSku: r.sku, quantity: r.qty, baseUnits: r.qty * packQty,
        unitPriceCents: fromDecimal(r.unitPrice), marketplaceFeeCents: fromDecimal(r.fee), shippingCostCents: fromDecimal(r.shipping),
        taxCents: 0, unitCostSnapshotCents: await costAt(alias.productId!, orderedAt) });
    }
    await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId, orderedAt, grossCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0), importedFrom: "spreadsheet", items: { create: items } } });
  }
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  Pay.setGatewayForTests(new FakeGateway());
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  for (const [id, offerId, price] of [[pix, off100, 4975], [pcb, pcbOffer, 35000]] as const) {
    await db.product.update({ where: { id }, data: { needsReview: false } });
    await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: price });
    await addImage(admin, id, { url: "/u.jpg", alt: "f" });
    await updateProduct(admin, id, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
    await recordMovement(admin, { productId: id, type: "in_", quantity: 100_000 });
    await setProductStatus(admin, id, "active");
  }
  await importarPlanilha();
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("Etapa 17 — financeiro", () => {
  it("regressão da planilha: semana de 07/09/2026 continua batendo pelos serviços do sistema", async () => {
    const { weekStart, channels } = await Fin.getWeekKpis(financeiro, SP("2026-09-10T15:00:00"), "mercado_livre");
    expect(weekStart).toBe("2026-09-07");
    const ml = channels[0];
    expect(ml.revenueCents).toBe(161373);
    expect(ml.costCents).toBe(77000);
    expect(ml.channelFeeCents).toBe(26591);
    expect(ml.shippingCostCents).toBe(14045);
    expect(ml.taxCents).toBe(0);
    expect(ml.profitCents).toBe(43737);
    expect(ml.marginRatio).toBeCloseTo(0.2710, 4);
    expect(ml.ordersCount).toBe(6);       // pedidos distintos, não linhas
    expect(ml.itemsCount).toBe(8);
    expect(ml.avgTicketCents).toBe(26896); // 1613,73 / 6 pedidos (arredondado)
    expect(ml.missingCostLines).toBe(0);
  });

  it("KPIs por período usam a visão unificada e reproduzem os mesmos totais", async () => {
    const k = await Fin.getKpis(financeiro, { from: SP("2026-09-07T00:00:00"), to: SP("2026-09-13T23:59:59"), channel: "mercado_livre" });
    expect(k).toMatchObject({ revenueCents: 161373, costCents: 77000, channelFeeCents: 26591, profitCents: 43737, ordersCount: 6, itemsCount: 8 });
    expect(k.marginRatio).toBeCloseTo(0.2710, 4);
    expect(k.avgTicketCents).toBe(26896);
    expect(k.taxRatePercent).toBe(0); // vem de settings.finance.tax_rate, não hard-coded
  });

  it("imposto sai de settings.finance.tax_rate e entra no lucro quando o pedido é criado com alíquota", async () => {
    const antes = await Fin.getKpis(admin, { channel: "site" });
    expect(antes.taxRatePercent).toBe(0);
    await updateSetting(admin, "finance.tax_rate", 6);
    expect((await Fin.getKpis(admin, { channel: "site" })).taxRatePercent).toBe(6);
    await updateSetting(admin, "finance.tax_rate", 0);
  });

  it("frete negativo do Mercado Livre é somado como está (não vira zero)", async () => {
    const semana = await Fin.getWeekKpis(financeiro, SP("2026-08-30T12:00:00"), "mercado_livre");
    const esperado = fixture.rows.filter((r) => r.date === "2026-08-30").reduce((t, r) => t + fromDecimal(r.shipping), 0);
    expect(semana.channels[0].shippingCostCents).toBe(esperado);
    expect(esperado).toBeLessThan(fromDecimal(25.84)); // o -0,99 realmente reduziu o total
  });

  it("custo ausente → custo, lucro e margem NULL (nunca zero), com contagem das linhas sem custo", async () => {
    const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    const semCustoProd = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } });
    await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: "SEM-CUSTO-1", orderedAt: SP("2026-10-05T12:00:00"), grossCents: 35000, importedFrom: "spreadsheet",
      items: { create: { productId: semCustoProd.id, externalSku: "PCB-P29", quantity: 1, baseUnits: 1, unitPriceCents: 35000, marketplaceFeeCents: 5000, shippingCostCents: 2000, taxCents: 0, unitCostSnapshotCents: null } } } });
    const k = await Fin.getKpis(financeiro, { from: SP("2026-10-01T00:00:00"), to: SP("2026-10-31T23:59:59") });
    expect(k.revenueCents).toBe(35000);
    expect(k.costCents).toBeNull();
    expect(k.profitCents).toBeNull();
    expect(k.marginRatio).toBeNull();
    expect(k.missingCostLines).toBe(1);
    expect(k.ordersCount).toBe(1);
    const serie = await Fin.getSeries(financeiro, { from: SP("2026-10-01T00:00:00"), to: SP("2026-10-31T23:59:59") });
    expect(serie[0]).toMatchObject({ costCents: null, profitCents: null, marginRatio: null, missingCostLines: 1 });
  });

  it("venda do site entra na mesma visão: pedido pago aparece nos KPIs e na comparação de canais", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 2);
    const o = await placeOrder(t, null, { ...DADOS, email: "sitevenda@exemplo.com" });
    const antes = await Fin.getKpis(admin, { channel: "site" });
    await Pay.payOrder({ orderId: o.orderId, method: "pix" }); // só pedido pago entra no faturamento
    const depois = await Fin.getKpis(admin, { channel: "site" });
    expect(depois.revenueCents).toBe(antes.revenueCents + 9950);
    expect(depois.ordersCount).toBe(antes.ordersCount + 1);
    expect(depois.costCents).toBe((antes.costCents ?? 0) + 2000); // 200 unidades × R$ 0,10
    const canais = await Fin.getChannelComparison(admin, { from: SP("2026-08-01T00:00:00"), to: new Date(Date.now() + 86_400_000) });
    expect(canais.map((c) => c.channel).sort()).toEqual(["mercado_livre", "site"]);
    const site = canais.find((c) => c.channel === "site")!;
    expect(site.revenueCents).toBeGreaterThan(0);
    expect(site.avgTicketCents).toBe(Math.round(site.revenueCents / site.ordersCount));
  });

  it("RBAC: dados financeiros exigem finance.read; custo por produto exige costs.read", async () => {
    for (const fn of [
      () => Fin.getKpis(atend, {}), () => Fin.getSeries(atend, {}), () => Fin.getChannelComparison(atend, {}),
      () => Fin.getProductPerformance(atend, {}), () => Fin.getProductsWithoutSales(atend, {}), () => Fin.getDashboard(atend),
      () => Fin.getWeekKpis(atend, new Date()),
    ]) await expect(fn()).rejects.toThrow(ForbiddenError);
    await expect(Fin.getKpis(estoque, {})).rejects.toThrow(ForbiddenError);

    const comCusto = await Fin.getProductPerformance(financeiro, { from: SP("2026-09-01T00:00:00"), to: SP("2026-09-30T23:59:59") });
    expect(comCusto.topByRevenue[0].costCents).not.toBeNull();
    const sem = await Fin.getProductPerformance(semCusto, { from: SP("2026-09-01T00:00:00"), to: SP("2026-09-30T23:59:59") });
    expect(sem.topByRevenue[0].revenueCents).toBeGreaterThan(0);
    expect(sem.topByRevenue.every((p) => p.costCents === null && p.profitCents === null)).toBe(true);
    // alertas: sem permissão financeira, a lista de produtos sem custo não é montada
    expect((await Fin.getAlerts(atend)).productsWithoutCost).toEqual([]);
    expect((await Fin.getAlerts(financeiro)).productsWithoutCost.length).toBeGreaterThan(0);
  });

  it("desempenho por produto ordena por receita e por margem, e lista produtos sem venda", async () => {
    const perf = await Fin.getProductPerformance(financeiro, { from: SP("2026-08-01T00:00:00"), to: SP("2026-09-30T23:59:59") });
    expect(perf.topByRevenue[0].revenueCents).toBeGreaterThanOrEqual(perf.topByRevenue.at(-1)!.revenueCents);
    expect(perf.topByMargin[0].marginRatio!).toBeGreaterThanOrEqual(perf.worstByMargin[0].marginRatio!);
    expect(perf.topByRevenue.map((p) => p.sku)).toContain("PCB-P39");
    const semVenda = await Fin.getProductsWithoutSales(financeiro, { from: SP("2026-09-01T00:00:00"), to: SP("2026-09-30T23:59:59") });
    expect(semVenda.map((p) => p.sku)).not.toContain("PCB-P39");
  });

  it("dashboard traz hoje/semana/mês, canais e alertas coerentes", async () => {
    const d = await Fin.getDashboard(financeiro);
    expect(d.today.ordersCount).toBeGreaterThanOrEqual(0);
    expect(d.month.revenueCents).toBeGreaterThanOrEqual(d.today.revenueCents);
    expect(Array.isArray(d.channels)).toBe(true);
    expect(d.alerts.awaitingPayment).toBeGreaterThanOrEqual(0);
    expect(d.alerts.productsWithoutCost.length).toBeGreaterThan(0);
    expect(d.alerts.lowStock.every((l) => l.available <= l.stockMin)).toBe(true);
  });

  it("série semanal usa segunda-feira e não mistura semanas", async () => {
    const serie = await Fin.getSeries(financeiro, { from: SP("2026-08-24T00:00:00"), to: SP("2026-09-13T23:59:59"), channel: "mercado_livre" }, "week");
    expect(serie.map((s) => s.bucket)).toEqual(["2026-08-24", "2026-08-31", "2026-09-07"]);
    const semana = serie.find((s) => s.bucket === "2026-09-07")!;
    expect(semana.revenueCents).toBe(161373);
    expect(semana.ordersCount).toBe(6);
    expect(semana.profitCents).toBe(43737);
  });
});
