/**
 * Financeiro e Custos no visual do painel (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md) — as duas leituras de serviço:
 *  - `getSiteShippingCharged`: a ÚNICA leitura nova (autorizada pela coordenação) — SÓ soma `orders.shipping_cents` dos MESMOS
 *    pedidos que o Financeiro conta (v_sale_lines: site; pago/preparação/enviado/entregue; pela data do pedido);
 *  - `listCostOverview`: a leitura que saiu da tela de Custos (a tela não lê mais o banco direto) — só junta costAt/bundleCostAt
 *    e estimateMargin, as funções que já existem.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice, estimateMargin } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import { registerShipment } from "@/modules/orders/orders.service";
import * as Fin from "@/modules/finance/finance.service";
import { listCostOverview } from "@/modules/costs/cost-overview.service";
import { resolveRange, previousRange, periodInput } from "@/modules/insights/insights.service";
import { financePeriod } from "@/components/admin/finance-model";
import type { PaymentGateway, PaymentResult, PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000b", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const soFinanceiro: SessionUser = { ...admin, roles: ["custom"], permissions: ["finance.read", "orders.read"] };
const DADOS = { name: "Cliente Frete", phone: "11999993333", address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };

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
let off100 = ""; let pix = "";

/** Pedido do site com frete cobrado (o teste ajusta frete e total juntos — a CHECK do total continua valendo). */
async function pedido(email: string, freteCents: number, pagar: boolean) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 2);
  const o = await placeOrder(t, null, { ...DADOS, email });
  await db.$executeRaw`UPDATE orders SET shipping_cents = ${freteCents}, total_cents = subtotal_cents - discount_cents + ${freteCents} + tax_cents WHERE id = ${o.orderId}::uuid`;
  if (pagar) await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  return o.orderId;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  Pay.setGatewayForTests(new FakeGateway());
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 100_000 });
  await setProductStatus(admin, pix, "active");
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("frete cobrado do cliente (loja própria) — só soma, mesmos pedidos do Financeiro", () => {
  it("soma o frete dos pedidos PAGOS do site; pedido aguardando pagamento não entra; o frete pago pela loja segue vindo de getKpis", async () => {
    const pago = await pedido("frete.pago@exemplo.com", 1500, true);
    await pedido("frete.aberto@exemplo.com", 900, false);   // aguardando pagamento: fora do Financeiro → fora da soma
    await registerShipment(admin, pago, { provider: "Transportadora", serviceName: "PAC", costCents: 1200 });
    const periodo = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) };
    const cobrado = await Fin.getSiteShippingCharged(soFinanceiro, { ...periodo, channel: "all" });
    expect(cobrado).toEqual({ ordersCount: 1, chargedCents: 1500, ordersWithoutShippingCost: 0 });   // custo de frete informado (R$ 12,00): nada pendente
    // mesmo conjunto de pedidos do Financeiro: o número de pedidos bate com os KPIs do site
    const kpis = await Fin.getKpis(soFinanceiro, { ...periodo, channel: "site" });
    expect(kpis.ordersCount).toBe(1);
    expect(kpis.shippingCostCents).toBe(1200);   // frete pago pela loja (custo real registrado na expedição) — já existia
    expect(await Fin.getSiteShippingCharged(soFinanceiro, { ...periodo, channel: "site" })).toEqual({ ordersCount: 1, chargedCents: 1500, ordersWithoutShippingCost: 0 });
  });
  it("M-2: conta os pedidos SEM custo de frete registrado (sem expedição, custo NULL); custo 0 informado e expedição dupla com um custo contam como registrados", async () => {
    {
      const periodo = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) };
      const base = await Fin.getSiteShippingCharged(soFinanceiro, { ...periodo, channel: "site" });
      const semExpedicao = await pedido("frete.sem.exp@exemplo.com", 700, true);           // pago, ainda sem expedição → desconhecido
      const custoNulo = await pedido("frete.nulo@exemplo.com", 800, true);                  // expedido, mas o custo não foi informado → desconhecido
      await registerShipment(admin, custoNulo, { provider: "Transportadora", serviceName: "PAC" });
      const custoZero = await pedido("frete.zero@exemplo.com", 0, true);                    // retirada/frete grátis: custo 0 INFORMADO → registrado
      await registerShipment(admin, custoZero, { provider: "Retirada", serviceName: "Retirada", costCents: 0 });
      const duas = await pedido("frete.duas@exemplo.com", 1000, true);                      // duas expedições, só uma com custo → registrado (o que falta não se sabe)
      await registerShipment(admin, duas, { provider: "Transportadora", serviceName: "PAC", costCents: 900 });
      await db.shipment.create({ data: { orderId: duas, provider: "Transportadora", serviceName: "Sedex" } });
      expect(semExpedicao).not.toBe(custoNulo);
      const depois = await Fin.getSiteShippingCharged(soFinanceiro, { ...periodo, channel: "site" });
      expect(depois!.ordersCount).toBe(base!.ordersCount + 4);
      expect(depois!.chargedCents).toBe(base!.chargedCents + 700 + 800 + 0 + 1000);
      expect(depois!.ordersWithoutShippingCost).toBe(base!.ordersWithoutShippingCost + 2);
      // o "pago pela loja" dos KPIs trata o desconhecido como 0 (é a view): por isso a tela precisa da contagem para não concluir
      const kpis = await Fin.getKpis(soFinanceiro, { ...periodo, channel: "site" });
      expect(kpis.shippingCostCents).toBe(1200 + 900);
    }
  });
  it("M-2: o filtro 'todos os canais' conta o mesmo conjunto do site (a contagem não olha o Mercado Livre)", async () => {
    const periodo = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) };
    const site = await Fin.getSiteShippingCharged(soFinanceiro, { ...periodo, channel: "site" });
    const todos = await Fin.getSiteShippingCharged(soFinanceiro, { ...periodo, channel: "all" });
    expect(todos).toEqual(site);
  });
  it("filtro só Mercado Livre: não há frete cobrado da loja própria (null — a tela explica)", async () => {
    expect(await Fin.getSiteShippingCharged(soFinanceiro, { channel: "mercado_livre" })).toBeNull();
  });
  it("período sem venda do site: zero pedidos e zero frete (não inventa)", async () => {
    expect(await Fin.getSiteShippingCharged(soFinanceiro, { from: new Date("2020-01-01T00:00:00-03:00"), to: new Date("2020-01-31T23:59:59-03:00") }))
      .toEqual({ ordersCount: 0, chargedCents: 0, ordersWithoutShippingCost: 0 });
  });
  it("exige finance.read", async () => {
    await expect(Fin.getSiteShippingCharged(atend, {})).rejects.toThrow(ForbiddenError);
  });
});

describe("M-1 — o período do Financeiro é o MESMO da Visão Geral (e o anterior também)", () => {
  const agora = new Date("2026-10-15T13:00:00.000Z");   // 10:00 em Brasília
  const vg = (periodo: "hoje" | "7d" | "30d" | "mes") => resolveRange(periodInput.parse({ periodo }), agora);
  const anterior = (r: { from: Date; to: Date }) => previousRange({ ...r, label: "", days: 0 });
  it.each([
    ["Hoje", "hoje", { from: "2026-10-15", to: "2026-10-15" }],
    ["7 dias", "7d", { from: "2026-10-09", to: "2026-10-15" }],
    ["30 dias", "30d", { from: "2026-09-16", to: "2026-10-15" }],
    ["Este mês", "mes", { from: "2026-10-01", to: "2026-10-15" }],
  ] as const)("atalho '%s': De, Até e o período anterior iguais aos da Visão Geral", (_nome, periodo, sp) => {
    const fin = financePeriod(sp, agora); const geral = vg(periodo);
    expect(fin.from).toEqual(geral.from); expect(fin.to).toEqual(geral.to);
    const a = anterior(fin); const b = anterior(geral);
    expect(a.from).toEqual(b.from); expect(a.to).toEqual(b.to);
  });
  it("o padrão (sem parâmetros) é o '30 dias' da Visão Geral", () => {
    const fin = financePeriod({}, agora); const geral = vg("30d");
    expect(fin.from).toEqual(geral.from); expect(fin.to).toEqual(geral.to);
  });
  it("'Hoje' às 10h: o anterior termina à meia-noite de ontem e tem a MESMA duração do atual (10 h), não o dia inteiro", () => {
    const a = anterior(financePeriod({ from: "2026-10-15", to: "2026-10-15" }, agora));
    expect(a.to).toEqual(new Date("2026-10-15T02:59:59.999Z"));         // 23:59:59.999 de 14/10 em Brasília
    expect(a.to.getTime() - a.from.getTime()).toBe(10 * 3_600_000);     // começa às 13:59:59.999 de ontem: 10 h exatas, como o atual
  });
});

describe("visão dos custos (leitura que saiu da tela de Custos)", () => {
  it("custo vigente e, por opção de venda, a MESMA margem estimada da tela de Preços; produto sem custo fica sem custo (null)", async () => {
    const rows = await listCostOverview(admin);
    const p = rows.find((r) => r.sku === "PIX-P39-OUT")!;
    const o = p.offers.find((x) => x.offerId === off100)!;
    const m = await estimateMargin(admin, { offerId: off100 });
    expect(o).toMatchObject({ priceCents: m.unitPriceCents, costPerPackCents: m.costPerPackCents, profitCents: m.profitCents, marginRatio: m.marginRatio, belowMinimum: m.belowMinimum, packQty: 100 });
    expect(p.unitCostCents).toBe(m.unitCostCents);
    const semCusto = rows.find((r) => r.sku === "PCB-P29")!;   // seed: placa sem custo cadastrado
    expect(semCusto.unitCostCents).toBeNull();
    expect(semCusto.offers.every((x) => x.profitCents === null && x.marginRatio === null)).toBe(true);
  });
  it("opção sem preço no site: preço e margem null (não estima)", async () => {
    const rows = await listCostOverview(admin);
    const semPreco = rows.flatMap((r) => r.offers).filter((x) => x.priceCents === null);
    expect(semPreco.length).toBeGreaterThan(0);
    expect(semPreco.every((x) => x.profitCents === null && x.marginRatio === null && x.belowMinimum === false)).toBe(true);
  });
  it("exige costs.read (quem só tem finance.read não abre)", async () => {
    await expect(listCostOverview(soFinanceiro)).rejects.toThrow(ForbiddenError);
  });
});
