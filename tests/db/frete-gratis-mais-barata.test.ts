/**
 * Frete grátis só na entrega mais barata (docs/03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md) — escrito ANTES do código. Banco `_test`.
 * O Melhor Envio é falso (módulo trocado por `vi.mock`): quatro transportadoras A/B/C/D — R$ 16,90, 21,40, 28,70 e 44,90 — como no desenho aprovado.
 * Pedido de R$ 199,00 (a partir de R$ 150,00; a loja ajuda até R$ 30,00).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore, testGateway } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import * as Ship from "@/modules/shipping/shipping.service";
import * as ShipAdmin from "@/modules/shipping/shipping-admin.service";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { getCheckoutReview, placeOrder, CheckoutChangedError } from "@/modules/checkout/checkout.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";

const me = vi.hoisted(() => ({ on: true, options: [] as unknown[] }));
vi.mock("@/integrations/shipping/melhorenvio/melhorenvio-provider", () => ({
  MelhorEnvioProvider: class { id = "melhorenvio"; isConfigured() { return me.on; } async quote() { return structuredClone(me.options); } },
}));
const svc = (serviceCode: string, displayName: string, priceCents: number, etaDays: number) => ({ providerId: "melhorenvio", serviceCode, displayName, priceCents, priceStatus: "quoted", etaDays, estimated: false });
const A = svc("A", "Transportadora A", 1690, 8); const B = svc("B", "Transportadora B", 2140, 6);
const C = svc("C", "Transportadora C", 2870, 4); const D = svc("D", "Transportadora D", 4490, 2);
const ZIP = "04567-000";
const MODE_KEY = "shipping.free_shipping_mode";
const addr = { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const form = (shippingOptionId: string, expected?: unknown) => ({ name: "Cliente Mais Barata", email: `maisbarata.${randomUUID().slice(0, 8)}@exemplo.com`, phone: "11999990000", address: addr, shippingOptionId, ...(expected ? { expected } : {}) });
const CP_ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const CP_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };

/** Carrinho com `packs` pacotes de 100 (R$ 49,75 cada): 4 = R$ 199,00 (≥ R$ 150); 2 = R$ 99,50. */
async function cart(packs: number) { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, packs); return t; }
async function reviewed(t: string, optionId: string) {
  const r = await getCheckoutReview(t, null, ZIP, optionId);
  return { r, expected: { totalCents: r.totalCents!, shippingCents: r.shipping!.priceCents, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents! })) } };
}
const quoteAll = async (t: string) => { const { packages, subtotalCents } = await Ship.packagesForCart(t); return Ship.quoteShipping(ZIP, packages, subtotalCents); };
/** [código, o que o cliente paga, o que a loja paga] das opções da Melhor Envio */
const view = (q: Awaited<ReturnType<typeof quoteAll>>) => q.options.filter((o) => o.providerId === "melhorenvio").map((o) => [o.serviceCode, o.priceCents, o.storeSubsidyCents ?? 0]);
const setCheap = (mode: "cheapest" | "all", capCents = 3_000) => ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents, mode });
const setFreeAbove = (freeAboveCents: number | null) => db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 5000, etaDays: 4 }], freeAboveCents } } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
}, 180_000);
beforeEach(async () => {
  Pay.setGatewayForTests(testGateway); Ship.clearShippingCache();
  me.on = true; me.options = [A, B, C, D];
  await setFreeAbove(15_000);
  await db.setting.deleteMany({ where: { key: { in: ["shipping.free_shipping_cap_cents", MODE_KEY] } } });   // como na produção: sem escolha gravada
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("instalar não muda nada (sem escolha gravada = 'Em todas as entregas')", () => {
  it("sem a linha da escolha, a cotação é a de hoje: A, B e C grátis; D R$ 14,90", async () => {
    expect(await db.setting.count({ where: { key: MODE_KEY } })).toBe(0);
    expect(view(await quoteAll(await cart(4)))).toEqual([["A", 0, 1690], ["B", 0, 2140], ["C", 0, 2870], ["D", 1490, 3000]]);
  });
  it("o painel mostra 'Em todas as entregas' e o formato antigo de salvar (sem a escolha) continua valendo", async () => {
    const s = await ShipAdmin.getShippingSettings(admin);
    expect(s.freeShipping).toEqual({ freeAboveCents: 15_000, capCents: 3_000 });            // o formato do R-190, sem campo novo dentro
    expect(s.freeShippingMode).toBe("all");
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 1_000 });    // formulário antigo: sem `mode`
    expect(await db.setting.count({ where: { key: MODE_KEY } })).toBe(0);                    // não inventou escolha
    expect((await ShipAdmin.getShippingSettings(admin)).freeShippingMode).toBe("all");
  });
});

describe("pela entrega mais barata — a conta do desenho", () => {
  it("A grátis; B R$ 4,50; C R$ 11,80; D R$ 28,00 — a loja paga R$ 16,90 em todas; ajuda + cliente = cotado", async () => {
    await setCheap("cheapest");
    const q = await quoteAll(await cart(4));
    expect(view(q)).toEqual([["A", 0, 1690], ["B", 450, 1690], ["C", 1180, 1690], ["D", 2800, 1690]]);
    for (const o of q.options.filter((x) => x.providerId === "melhorenvio")) expect(o.priceCents + (o.storeSubsidyCents ?? 0)).toBe([A, B, C, D].find((x) => x.serviceCode === o.serviceCode)!.priceCents);
    expect(q.options.find((o) => o.serviceCode === "A")).toMatchObject({ priceStatus: "free", note: "Frete grátis para este pedido" });
    expect(q.options.find((o) => o.serviceCode === "B")!.note!.replace(/\u00a0/g, " ")).toContain("A loja paga R$ 16,90 deste frete");
  });
  it("revisão, pedido e Checkout Pro batem na opção B: frete R$ 4,50, total R$ 203,50; o pedido guarda a ajuda e o cotado", async () => {
    await setCheap("cheapest");
    const t = await cart(4);
    const { r, expected } = await reviewed(t, "melhorenvio:B");
    expect([r.shipping!.priceCents, r.totalCents]).toEqual([450, 19_900 + 450]);
    const o = await placeOrder(t, null, form("melhorenvio:B", expected));
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([450, 20_350]);
    expect(order.shippingSelected).toMatchObject({ priceStatus: "quoted", costCents: 450, storeSubsidyCents: 1690, fullPriceCents: 2140 });
    const fake = new FakeCheckoutPro();
    CS.setCheckoutProForTests({ gateway: fake, env: CP_ON, observed: CP_OBSERVED, contracts: null });
    try { await CS.openCheckoutSession(o.orderId); expect(fake.prefs.at(-1)!.input.amountCents).toBe(20_350); }   // o Mercado Pago cobra o mesmo total do pedido
    finally { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); }
  });
  it("a mais barata (A): pedido com frete R$ 0,00 'free'; a loja pagou R$ 16,90", async () => {
    await setCheap("cheapest");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:A");
    const order = await db.order.findUniqueOrThrow({ where: { id: (await placeOrder(t, null, form("melhorenvio:A", expected))).orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([0, 19_900]);
    expect(order.shippingSelected).toMatchObject({ priceStatus: "free", storeSubsidyCents: 1690, fullPriceCents: 1690 });
  });
  it("a rápida (D): o cliente paga R$ 28,00; a loja R$ 16,90 — nunca mais que os R$ 30,00 de hoje", async () => {
    await setCheap("cheapest");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:D");
    const order = await db.order.findUniqueOrThrow({ where: { id: (await placeOrder(t, null, form("melhorenvio:D", expected))).orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([2800, 22_700]);
    expect(order.shippingSelected).toMatchObject({ storeSubsidyCents: 1690, fullPriceCents: 4490 });
  });
  it("a mais barata passa do teto (R$ 38,00 / R$ 52,00): igual a hoje — R$ 8,00 e R$ 22,00", async () => {
    me.options = [svc("X", "Transportadora X", 3800, 5), svc("Y", "Transportadora Y", 5200, 2)];
    await setCheap("cheapest");
    expect(view(await quoteAll(await cart(4)))).toEqual([["X", 800, 3000], ["Y", 2200, 3000]]);
  });
  it("abaixo de R$ 150,00 (R$ 99,50): nenhuma ajuda", async () => {
    await setCheap("cheapest");
    expect(view(await quoteAll(await cart(2)))).toEqual([["A", 1690, 0], ["B", 2140, 0], ["C", 2870, 0], ["D", 4490, 0]]);
  });
  it("a mais barata não respondeu: a ajuda é o preço da próxima (R$ 21,40), nunca acima do teto", async () => {
    me.options = [B, C, D]; await setCheap("cheapest");
    expect(view(await quoteAll(await cart(4)))).toEqual([["B", 0, 2140], ["C", 730, 2140], ["D", 2350, 2140]]);
  });
  it("a loja nunca paga mais que 'Em todas', em nenhuma opção", async () => {
    const t = await cart(4);
    await setCheap("all"); const hoje = view(await quoteAll(t));
    Ship.clearShippingCache(); await setCheap("cheapest"); const novo = view(await quoteAll(t));
    for (const [i, row] of novo.entries()) { expect(Number(row[2])).toBeLessThanOrEqual(Number(hoje[i][2])); expect(Number(row[1])).toBeGreaterThanOrEqual(Number(hoje[i][1])); }
  });
  it("Melhor Envio fora → tabela (R$ 50,00): o cliente paga R$ 20,00, igual a hoje", async () => {
    me.on = false; await setCheap("cheapest");
    const q = await quoteAll(await cart(4));
    expect(q.options.find((o) => o.providerId === "internal_table")).toMatchObject({ priceCents: 2000, priceStatus: "quoted", storeSubsidyCents: 3000 });
  });
  it("sem cotação nenhuma: continua 'a combinar'/bloqueado — nunca vira grátis", async () => {
    me.on = false; await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [], freeAboveCents: 15_000 } } });
    await setCheap("cheapest");
    expect((await quoteAll(await cart(4))).options.filter((o) => o.providerId !== "pickup")).toEqual([]);
  });
});

describe("falhas entre a tela e o pagamento", () => {
  it("a mais barata some entre a revisão e o 'Finalizar' → o frete das outras muda → recusa 'frete mudou', nada gravado", async () => {
    await setCheap("cheapest");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:D");          // com A: D = R$ 28,00
    me.options = [B, C, D]; Ship.clearShippingCache();                                          // A saiu: a ajuda passa a ser R$ 21,40 → D = R$ 23,50
    const before = await db.order.count();
    const e = await placeOrder(t, null, form("melhorenvio:D", expected)).then(() => null, (x: Error) => x);
    expect(e).toBeInstanceOf(CheckoutChangedError); expect((e as CheckoutChangedError).reason).toBe("shipping");
    expect(await db.order.count()).toBe(before);
  });
  it("o dono troca a escolha ('mais barata' → 'em todas') com o cliente na finalização → recusa, nada gravado", async () => {
    await setCheap("cheapest");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:B");          // R$ 4,50
    await setCheap("all");                                                                       // B passa a R$ 0,00
    const before = await db.order.count();
    const e = await placeOrder(t, null, form("melhorenvio:B", expected)).then(() => null, (x: Error) => x);
    expect(e).toBeInstanceOf(CheckoutChangedError); expect((e as CheckoutChangedError).reason).toBe("shipping");
    expect(await db.order.count()).toBe(before);
  });
  it("e o contrário ('em todas' → 'mais barata'): B de R$ 0,00 passa a R$ 4,50 → recusa em vez de cobrar diferente", async () => {
    await setCheap("all");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:B");
    await setCheap("cheapest");
    const e = await placeOrder(t, null, form("melhorenvio:B", expected)).then(() => null, (x: Error) => x);
    expect(e).toBeInstanceOf(CheckoutChangedError); expect((e as CheckoutChangedError).reason).toBe("shipping");
  });
  it("depois da recusa o cliente recalcula e o pedido sai com o valor novo, uma vez só (clique duplo não recobra)", async () => {
    await setCheap("cheapest");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:B");
    await setCheap("all");
    await placeOrder(t, null, form("melhorenvio:B", expected)).catch(() => null);
    const { expected: novo } = await reviewed(t, "melhorenvio:B");
    const f = { ...form("melhorenvio:B", novo), idempotencyKey: randomUUID() };
    const [x, y] = await Promise.all([placeOrder(t, null, f), placeOrder(t, null, f).catch(() => null)]);
    const order = await db.order.findUniqueOrThrow({ where: { id: x.orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([0, 19_900]);
    if (y) expect(y.orderId).toBe(x.orderId);
    expect(await db.order.count({ where: { id: x.orderId } })).toBe(1);
  });
  it("pedido já feito guarda o frete dele: trocar a escolha depois não muda nada", async () => {
    await setCheap("cheapest");
    const t = await cart(4); const { expected } = await reviewed(t, "melhorenvio:C");
    const o = await placeOrder(t, null, form("melhorenvio:C", expected));
    await setCheap("all");
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([1180, 21_080]);
    expect(order.shippingSelected).toMatchObject({ costCents: 1180, storeSubsidyCents: 1690, fullPriceCents: 2870 });
  });
});

describe("cupom de frete grátis (R-148) continua zerando a entrega escolhida", () => {
  it("na mais barata (já grátis) o cupom não é gasto; na B ele zera a diferença (R$ 4,50)", async () => {
    await setCheap("cheapest");
    const code = `FRETE${randomUUID().slice(0, 4).toUpperCase()}`;
    await db.coupon.create({ data: { code, type: "free_shipping", value: 0 } });
    const t1 = await cart(4); await Cart.applyCoupon(t1, code);
    const a = await db.order.findUniqueOrThrow({ where: { id: (await placeOrder(t1, null, form("melhorenvio:A"))).orderId } });
    expect([a.shippingCents, a.couponCode]).toEqual([0, null]);
    const t2 = await cart(4); await Cart.applyCoupon(t2, code);
    const b = await db.order.findUniqueOrThrow({ where: { id: (await placeOrder(t2, null, form("melhorenvio:B"))).orderId } });
    expect([b.shippingCents, b.couponCode]).toEqual([0, code]);
    expect(b.shippingSelected).toMatchObject({ freeByCoupon: true, quotedCents: 450, storeSubsidyCents: 1690, fullPriceCents: 2140 });
  });
});

describe("o painel: a escolha, o código, o histórico e as recusas", () => {
  it("salvar grava a escolha com auditoria (setting.updated e shipping.free_shipping) e a cotação muda na hora", async () => {
    await setCheap("cheapest");
    expect((await ShipAdmin.getShippingSettings(admin)).freeShippingMode).toBe("cheapest");
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: MODE_KEY } })).toBeGreaterThanOrEqual(1);
    expect(await db.auditLog.count({ where: { action: "shipping.free_shipping" } })).toBeGreaterThanOrEqual(1);
    expect(view(await quoteAll(await cart(4)))[1]).toEqual(["B", 450, 1690]);
    await setCheap("all");                                                                       // a volta é pelo painel, na hora
    Ship.clearShippingCache();
    expect(view(await quoteAll(await cart(4)))[1]).toEqual(["B", 0, 2140]);
  });
  it("valor fora das duas escolhas é recusado e nada é gravado (nem o teto)", async () => {
    await expect(ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 1_000, mode: "banana" })).rejects.toThrow();
    await expect(ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 1_000, mode: "" })).rejects.toThrow();
    expect(await db.setting.count({ where: { key: MODE_KEY } })).toBe(0);
    expect((await ShipAdmin.getShippingSettings(admin)).freeShipping.capCents).toBe(3_000);
  });
  it("formulário antigo (sem a escolha) não desfaz a escolha já gravada", async () => {
    await setCheap("cheapest");
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 2_000 });
    expect((await ShipAdmin.getShippingSettings(admin)).freeShippingMode).toBe("cheapest");
  });
  it("sem permissão (outra pessoa) a escolha não é gravada", async () => {
    const outra = { ...admin, roles: [], permissions: [] } as typeof admin;
    await expect(ShipAdmin.setFreeShipping(outra, { freeAboveCents: 15_000, capCents: 3_000, mode: "cheapest" })).rejects.toThrow();
    expect(await db.setting.count({ where: { key: MODE_KEY } })).toBe(0);
  });
  it("valor estranho gravado direto no banco → vale a regra em que a loja paga menos ('mais barata'), com log", async () => {
    await setCheap("all");
    await db.setting.update({ where: { key: MODE_KEY }, data: { value: "todas-as-entregas" } });
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(view(await quoteAll(await cart(4)))).toEqual([["A", 0, 1690], ["B", 450, 1690], ["C", 1180, 1690], ["D", 2800, 1690]]);
      expect(err.mock.calls.some((c) => String(c[0]).includes("shipping.free_shipping_mode.invalid"))).toBe(true);
    } finally { err.mockRestore(); }
  });
});
