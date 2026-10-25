/**
 * R-149 (cupom adivinhável e resposta que revela o cupom) e B-1 da 2ª passada da revisão final (frete grátis do cupom que não
 * vale: avisar e registrar). Desenho: docs/04-pagamentos/R-149_CUPOM_TENTATIVAS.md. Pelos SERVIÇOS reais, banco `_test`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";

// a action do carrinho como o Next a chama: sessão, cookie e IP substituídos (o IP vem SÓ da origem confiável — R-33)
const h = vi.hoisted(() => ({ ip: null as string | null, token: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/request-ip", () => ({ trustedRequestIp: async () => h.ip }));
vi.mock("@/lib/customer-session", () => ({ currentCustomer: async () => null }));
vi.mock("@/modules/cart/cart.session", () => ({ ensureCartToken: async () => h.token, readCartToken: async () => h.token }));
const { applyCouponAction } = await import("@/app/(storefront)/carrinho/actions");
import { admin, customer, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { upsertCoupon } from "@/modules/coupons/coupons.service";
import { getCheckoutReview, placeOrder } from "@/modules/checkout/checkout.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";

const ZIP = "04567-000";
const dados = (email: string) => ({ name: "Cliente Teste", email, phone: "11999990000", shippingOptionId: "internal_table:table",
  address: { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
const off = async () => (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id;
const cart = async () => { const t = Cart.newCartToken(); await Cart.addItem(t, null, await off(), 1); return t; };
/** mensagem da recusa (ou null se aplicou) */
const apply = (t: string, code: string, ip: string | null, customerId: string | null = null) =>
  Cart.applyCoupon(t, code, customerId, ip).then(() => null, (e: Error) => e.message);
let ipN = 0; const ip = () => `203.0.113.${++ipN}`;
const GENERIC = "Cupom inválido ou indisponível.";

let A = "";
beforeAll(async () => {
  await truncateAll(); await setupStore(); A = await customer("conta-a@exemplo.com");
  const day = 86_400_000;
  await upsertCoupon(admin, { code: "VALE10", type: "percent", value: 10, isActive: true });
  await upsertCoupon(admin, { code: "DESLIGADO", type: "percent", value: 10, isActive: false });
  await upsertCoupon(admin, { code: "FUTURO", type: "percent", value: 10, startsAt: new Date(Date.now() + day), isActive: true });
  await upsertCoupon(admin, { code: "VENCIDO", type: "percent", value: 10, startsAt: new Date(Date.now() - 3 * day), endsAt: new Date(Date.now() - day), isActive: true });
  await upsertCoupon(admin, { code: "ACABOU", type: "fixed", value: 500, maxUses: 1, isActive: true });
  await upsertCoupon(admin, { code: "MINIMO", type: "percent", value: 10, minSubtotalCents: 100_000, isActive: true });
  await upsertCoupon(admin, { code: "FRETEZERO", type: "free_shipping", value: 0, isActive: true });
  await placeOrder(await (async () => { const t = await cart(); await Cart.applyCoupon(t, "ACABOU", null, ip()); return t; })(), null, dados("primeiro@exemplo.com"));
}, 120_000);
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-149 — a resposta não diz se um cupom que não serve existe", () => {
  it("inexistente, desativado, futuro, vencido e esgotado → a MESMA frase", async () => {
    for (const code of ["NAOEXISTE", "DESLIGADO", "FUTURO", "VENCIDO", "ACABOU"]) expect(await apply(await cart(), code, ip())).toBe(GENERIC);
  });
  it("cupom que vale continua aplicando; e o que vale só a partir de um valor explica o mínimo (ajuda quem compra)", async () => {
    expect(await apply(await cart(), "VALE10", ip())).toBeNull();
    expect(await apply(await cart(), "MINIMO", ip())).toMatch(/a partir de R\$/);
  });
});

describe("R-149 — limite de tentativas (antes de olhar o cupom)", () => {
  it("11ª tentativa no mesmo carrinho em 15 min → recusa por limite, mesmo com um cupom que vale", async () => {
    const t = await cart();
    for (let i = 0; i < 10; i++) expect(await apply(t, `CHUTE${i}`, ip())).toBe(GENERIC);
    expect(await apply(t, "VALE10", ip())).toMatch(/muitas tentativas/i);
  });
  it("carrinhos novos a cada chute, mesmo IP: a 31ª tentativa → recusa por limite", async () => {
    const same = ip();
    for (let i = 0; i < 30; i++) expect(await apply(await cart(), `ROBO${i}`, same)).toBe(GENERIC);
    expect(await apply(await cart(), "VALE10", same)).toMatch(/muitas tentativas/i);
  });
});

describe("R-149 — a action do carrinho passa o IP confiável; IPv6 conta por /64; cookie forjado não cria balde (autorrevisão)", () => {
  const viaAction = async (code: string) => { const fd = new FormData(); fd.set("code", code); return (await applyCouponAction({}, fd)).error ?? null; };
  it("31 tentativas, cada uma com carrinho novo e endereço IPv6 diferente da MESMA /64 → a 31ª é barrada", async () => {
    for (let i = 0; i < 30; i++) { h.token = await cart(); h.ip = `2001:db8:aa:bb::${(i + 1).toString(16)}`; expect(await viaAction(`DIC${i}`)).toBe(GENERIC); }
    h.token = await cart(); h.ip = "2001:db8:aa:bb:ffff:1:2:3";
    expect(await viaAction("VALE10")).toMatch(/muitas tentativas/i);
    h.ip = "2001:db8:aa:cc::1";                                                       // outra /64: segue normal
    expect(await viaAction("VALE10")).toBeNull();
  });
  it("cookie de carrinho fora do formato da loja → recusa sem criar balde nem consultar o cupom", async () => {
    h.ip = ip(); h.token = `forjado-${"x".repeat(4000)}`;
    expect(await viaAction("VALE10")).toMatch(/atualize a página/i);
  });
  it("chave por /64: formas diferentes do mesmo endereço dão a mesma chave; IPv4 e chave sem endereço ficam como vieram", () => {
    expect(Cart.couponIpKey("2001:db8:0:1::5")).toBe(Cart.couponIpKey("2001:db8:0:1:ffff:ffff:ffff:ffff"));
    expect(Cart.couponIpKey("2001:db8:0:1::5")).toBe("2001:db8:0:1::/64");
    expect(Cart.couponIpKey("::1")).toBe("0:0:0:0::/64");
    expect(Cart.couponIpKey("203.0.113.9")).toBe("203.0.113.9");
    expect(Cart.couponIpKey("ip-indisponivel:x-real-ip")).toBe("ip-indisponivel:x-real-ip");
  });
});

describe("B-1 — frete grátis do cupom que não vale nesta entrega: avisar e registrar", () => {
  it("entrega a combinar → aviso na revisão; o pedido registra para a equipe; o uso não é gasto", async () => {
    await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
    try {
      const t = await cart(); expect(await apply(t, "FRETEZERO", ip())).toBeNull();
      const review = await getCheckoutReview(t, null, "69900-000", "provisional:to_be_arranged");
      expect(review.couponNotice).toMatch(/frete grátis do cupom vale só/i);
      const r = await placeOrder(t, null, { ...dados("acombinar@exemplo.com"), shippingOptionId: "provisional:to_be_arranged", address: { ...dados("x").address, zip: "69900-000" } });
      const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
      expect(o.couponCode).toBeNull();
      expect(o.shippingSelected).toMatchObject({ priceStatus: "not_quoted", couponNotApplied: { code: "FRETEZERO", reason: "not_quoted" } });
      expect(await db.couponRedemption.count({ where: { coupon: { code: "FRETEZERO" } } })).toBe(0);
    } finally { await updateSetting(admin, "checkout.allow_unquoted_shipping", false); }
  });
  it("frete já grátis → sem aviso (já aparece Grátis); o pedido registra o motivo para a equipe", async () => {
    const m = await db.shippingMethod.findFirstOrThrow({ where: { provider: "internal_table", isActive: true } });
    await db.shippingMethod.update({ where: { id: m.id }, data: { config: { ...(m.config as object), freeAboveCents: 1000 } } });
    clearShippingCache();
    try {
      const t = await cart(); expect(await apply(t, "FRETEZERO", ip())).toBeNull();
      const review = await getCheckoutReview(t, A, ZIP, "internal_table:table");
      expect(review.couponNotice ?? null).toBeNull();
      const r = await placeOrder(t, A, dados("conta-a@exemplo.com"));
      expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).shippingSelected).toMatchObject({ priceStatus: "free", couponNotApplied: { code: "FRETEZERO", reason: "already_free" } });
    } finally { await db.shippingMethod.update({ where: { id: m.id }, data: { config: m.config as object } }); clearShippingCache(); }
  });
});
