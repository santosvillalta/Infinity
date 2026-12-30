/**
 * R-231 — um envio do carrinho vira um pedido (docs/03-funcionalidades/R-231_CARRINHO_ENVIADO_DUAS_VEZES.md).
 * Duas abas (chaves diferentes), sem chave, reenvio depois do primeiro, e os casos em que o pedido já criado NÃO é devolvido.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const falha = vi.hoisted(() => ({ noRegistroDoPedido: false }));
const queda = vi.hoisted(() => ({ ligada: false }));
vi.mock("@/modules/cart/cart.service", async (orig) => {
  const m = await orig<typeof import("@/modules/cart/cart.service")>();
  return { ...m, getCart: async (...a: Parameters<typeof m.getCart>) => {
    if (queda.ligada) { queda.ligada = false; throw new Error("sem conexão (ensaio)"); }
    return m.getCart(...a);
  } };
});
vi.mock("@/modules/audit/audit.service", async (orig) => {
  const m = await orig<typeof import("@/modules/audit/audit.service")>();
  return { ...m, audit: async (...a: Parameters<typeof m.audit>) => {
    if (falha.noRegistroDoPedido && a[0].action === "order.placed") { falha.noRegistroDoPedido = false; throw new Error("falha no meio"); }
    return m.audit(...a);
  } };
});

const { db, truncateAll } = await import("./setup");
const { admin, ctx, customer, setupStore } = await import("./helpers/stage25");
const Cart = await import("@/modules/cart/cart.service");
const { getCheckoutReview, placeOrder } = await import("@/modules/checkout/checkout.service");
const { setChannelPrice } = await import("@/modules/pricing/pricing.service");
const { recordMovement } = await import("@/modules/inventory/inventory.service");
const { resolvePartnerClick } = await import("@/modules/partners/partners.service");
const { encodePartnerCookie } = await import("@/modules/partners/partner-cookie");
const { createPartner } = await import("@/modules/partners/partners-admin.service");
const { upsertCoupon } = await import("./helpers/coupons");
type Partner = Awaited<ReturnType<typeof resolvePartnerClick>>;

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const ZIP = "04567-000";
const SHIP = "internal_table:table";
const VAZIO = /Seu carrinho está vazio/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const email = () => `r231.${++n}@exemplo.com`;
const endereco = { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };

async function carrinho(qty = 1, offerId = ctx.off100) { const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qty); return t; }

/** O que a tela de revisão manda: os valores que o servidor mostrou, o cupom da caixa e uma chave nova por tela aberta. */
async function tela(token: string, customerId: string | null = null, mail = email(), partner: Partner = null) {
  const r = await getCheckoutReview(token, customerId, ZIP, SHIP, partner);
  if (!r.ready || r.totalCents == null) throw new Error(`revisão: ${r.issues.join("; ")}`);
  return { name: "Cliente Teste", email: mail, phone: "11999990000", shippingOptionId: SHIP, address: { ...endereco }, idempotencyKey: randomUUID() as string | undefined,
    notes: null as string | null,
    expected: { totalCents: r.totalCents, shippingCents: r.shipping!.priceCents, couponCode: (r.coupon?.code ?? null) as string | null,
      lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
      ...(r.partner ? { partnerDiscount: r.partner.applied } : {}) } };
}
type Tela = Awaited<ReturnType<typeof tela>>;
const outraAba = (s: Tela): Tela => ({ ...structuredClone(s), idempotencyKey: randomUUID() });
const pedidosDe = (mail: string) => db.order.count({ where: { customerSnapshot: { path: ["email"], equals: mail } } });
const reservasDe = (orderId: string) => db.stockReservation.count({ where: { orderId } });
const juntos = async (t: string, customerId: string | null, telas: Tela[], partner: Partner = null) => {
  const r = await Promise.allSettled(telas.map((s) => placeOrder(t, customerId, s, partner)));
  const erros = r.flatMap((x) => (x.status === "rejected" ? [(x.reason as Error).message] : []));
  return { erros, ok: r.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])) };
};

async function outroProduto(stock = 50) {
  const sku = `R231-${++n}`;
  const p = await db.product.create({ data: { sku, name: `Peça R231 ${n}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
  await db.productImage.create({ data: { productId: p.id, url: `/uploads/${sku}.jpg`, isPrimary: true, sortOrder: 0 } });
  await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
  if (stock) await recordMovement(admin, { productId: p.id, type: "in_", quantity: stock });
  return { id: p.id, offerId: o.id };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "expresso", displayName: "Outro envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-231 — um envio, um pedido", () => {
  it("duas abas (chaves diferentes) ao mesmo tempo: um pedido, uma reserva, as duas vão para ele", async () => {
    const t = await carrinho(); const a = await tela(t);
    const { erros, ok } = await juntos(t, null, [a, outraAba(a)]);
    expect(erros).toEqual([]);
    expect(await pedidosDe(a.email)).toBe(1);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
    expect(ok.map((x) => x.reused).sort()).toEqual([false, true]);
    expect(ok.find((x) => x.reused)!.withoutAccount).toBe(true);   // visitante: este navegador ganha a permissão do pedido
    expect(await reservasDe(ok[0]!.orderId)).toBe(1);
  });

  it("quatro envios sem chave ao mesmo tempo: um pedido", async () => {
    const t = await carrinho(); const a = await tela(t); a.idempotencyKey = undefined;
    const { erros, ok } = await juntos(t, null, [a, a, a, a]);
    expect(erros).toEqual([]);
    expect(await pedidosDe(a.email)).toBe(1);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
  });

  it("mesma chave ao mesmo tempo: um pedido (como antes)", async () => {
    const t = await carrinho(); const a = await tela(t);
    const { erros, ok } = await juntos(t, null, [a, a, a]);
    expect(erros).toEqual([]);
    expect(await pedidosDe(a.email)).toBe(1);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
  });

  it("o segundo envio chega depois do primeiro: vai para o mesmo pedido", async () => {
    const t = await carrinho(); const a = await tela(t); const b = outraAba(a);
    const um = await placeOrder(t, null, a);
    const dois = await placeOrder(t, null, b);
    expect(dois).toMatchObject({ orderId: um.orderId, orderNumber: um.orderNumber, reused: true, withoutAccount: true });
    expect(await pedidosDe(a.email)).toBe(1);
  });

  it("com conta: as duas abas vão para o mesmo pedido, sem permissão de visitante", async () => {
    const mail = email(); const c = await customer(mail); const t = await carrinho(); const a = await tela(t, c, mail);
    const { erros, ok } = await juntos(t, c, [a, outraAba(a)]);
    expect(erros).toEqual([]);
    expect(await pedidosDe(mail)).toBe(1);
    expect(ok.find((x) => x.reused)).toMatchObject({ orderId: ok[0]!.orderId, withoutAccount: false });
  });

  it("o primeiro falha no meio: nada fica gravado por ele e o segundo cria o pedido", async () => {
    const t = await carrinho(); const a = await tela(t);
    falha.noRegistroDoPedido = true;
    const { erros, ok } = await juntos(t, null, [a, outraAba(a)]);
    expect(erros).toEqual(["falha no meio"]);
    expect(ok).toHaveLength(1);
    expect(ok[0]!.reused).toBe(false);
    expect(await pedidosDe(a.email)).toBe(1);
    expect(await reservasDe(ok[0]!.orderId)).toBe(1);
  });

  it("\"Comprar agora\" e duas abas: um pedido", async () => {
    const t = Cart.newCartToken(); await Cart.setItemForBuyNow(t, null, ctx.off100, 2); await Cart.setItemForBuyNow(t, null, ctx.off100, 2);
    const a = await tela(t);
    const { erros, ok } = await juntos(t, null, [a, outraAba(a)]);
    expect(erros).toEqual([]);
    expect(await pedidosDe(a.email)).toBe(1);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
  });

  it("estoque para um só pedido: o segundo envio vai para o pedido, não recebe \"sem estoque\"", async () => {
    const p = await outroProduto(10); const mail = email(); const c = await customer(mail);
    const t = await carrinho(10, p.offerId); const a = await tela(t, c, mail);
    const { erros, ok } = await juntos(t, c, [a, outraAba(a)]);
    expect(erros).toEqual([]);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
  });

  it("cupom conta um uso só", async () => {
    await upsertCoupon(admin, { code: "R231UM", type: "percent", value: 10, maxUses: 1, isActive: true });
    const t = await carrinho(); await Cart.applyCoupon(t, "R231UM"); const a = await tela(t);
    expect(a.expected.couponCode).toBe("R231UM");
    const { erros, ok } = await juntos(t, null, [a, outraAba(a)]);
    expect(erros).toEqual([]);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
    expect(await db.couponRedemption.count({ where: { orderId: ok[0]!.orderId } })).toBe(1);
  });

  it("link de parceiro: um pedido marcado, um uso do cupom do parceiro", async () => {
    await createPartner(admin, { name: "Parceiro R231", slug: "r231par", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", pos_topo: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on", isActive: true });
    const partner = await resolvePartnerClick(encodePartnerCookie("r231par", 7).value);
    expect(partner).not.toBeNull();
    const t = await carrinho(); const a = await tela(t, null, email(), partner);
    const { erros, ok } = await juntos(t, null, [a, outraAba(a)], partner);
    expect(erros).toEqual([]);
    expect(new Set(ok.map((x) => x.orderId)).size).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: ok[0]!.orderId }, select: { partnerDiscount: true } })).partnerDiscount).toBe(true);
    expect(await db.couponRedemption.count({ where: { orderId: ok[0]!.orderId } })).toBe(1);
  });

  it("comprar os mesmos itens de novo depois continua criando pedido novo", async () => {
    const t = await carrinho(); const mail = email(); const um = await placeOrder(t, null, await tela(t, null, mail));
    await Cart.addItem(t, null, ctx.off100, 1);
    const dois = await placeOrder(t, null, await tela(t, null, mail));
    expect(dois).toMatchObject({ reused: false });
    expect(dois.orderId).not.toBe(um.orderId);
    expect(await pedidosDe(mail)).toBe(2);
  });
});

describe("R-231 — quando o pedido já criado NÃO é devolvido (fica a resposta de hoje)", () => {
  /** Pedido feito por `dono`; o segundo envio, igual ou alterado. */
  async function cenario(dono: "visitante" | "conta" = "visitante") {
    const mail = email(); const c = dono === "conta" ? await customer(mail) : null;
    const t = await carrinho(); const a = await tela(t, c, mail);
    const um = await placeOrder(t, c, a);
    return { t, c, a, um };
  }

  const telaDiferente: [string, (s: Tela) => void][] = [
    ["número do endereço", (s) => { s.address.number = "2"; }],
    ["CEP", (s) => { s.address.zip = "04568-000"; }],
    ["complemento", (s) => { (s.address as { complement?: string }).complement = "apto 3"; }],
    ["quem recebe", (s) => { (s.address as { recipient?: string }).recipient = "Outra Pessoa"; }],
    ["serviço de frete com o mesmo preço", (s) => { s.shippingOptionId = "internal_table:expresso"; }],
    ["cupom", (s) => { s.expected.couponCode = "OUTRO10"; }],
    ["total", (s) => { s.expected.totalCents -= 1; }],
    ["quantidade", (s) => { s.expected.lines[0]!.quantity = 2; }],
    ["e-mail", (s) => { s.email = "outro.r231@exemplo.com"; }],
    ["telefone", (s) => { s.phone = "11888880000"; }],
    ["observação", (s) => { s.notes = "entregar à tarde"; }],
    ["sem os valores revisados", (s) => { delete (s as { expected?: unknown }).expected; }],
    // r271, N-2: as duas comparações que não tinham teste
    ["documento", (s) => { (s as { document?: string }).document = "52998224725"; }],
    ["desconto do parceiro na tela", (s) => { s.expected.partnerDiscount = true; }],
  ];
  it.each(telaDiferente)("outra tela: %s", async (_nome, mudar) => {
    const { t, a, um } = await cenario();
    const b = outraAba(a); mudar(b);
    await expect(placeOrder(t, null, b)).rejects.toThrow(VAZIO);
    expect(await pedidosDe(a.email)).toBe(1);
    expect(await placeOrder(t, null, outraAba(a))).toMatchObject({ orderId: um.orderId, reused: true });   // controle: igual, devolve
  });

  const estadoDiferente: [string, (orderId: string, token: string) => Promise<unknown>][] = [
    ["pedido cancelado", (id) => db.order.update({ where: { id }, data: { status: "cancelled" } })],
    ["pedido estornado", (id) => db.order.update({ where: { id }, data: { status: "refunded" } })],
    ["reserva vencida", (id) => db.stockReservation.updateMany({ where: { orderId: id }, data: { expiresAt: new Date(Date.now() - 1_000) } })],
    ["reserva solta", (id) => db.stockReservation.updateMany({ where: { orderId: id }, data: { status: "released" } })],
    ["pedido de 31 minutos atrás", (id) => db.order.update({ where: { id }, data: { placedAt: new Date(Date.now() - 31 * 60_000) } })],
    ["cupom digitado depois", (_id, token) => db.cart.update({ where: { sessionToken: token }, data: { couponCode: "NOVO" } })],
  ];
  it.each(estadoDiferente)("%s", async (_nome, mudar) => {
    const { t, a, um } = await cenario();
    await mudar(um.orderId, t);
    await expect(placeOrder(t, null, outraAba(a))).rejects.toThrow(VAZIO);
    expect(await pedidosDe(a.email)).toBe(1);
  });

  it("pedido já pago dentro do prazo: devolve", async () => {
    const { t, a, um } = await cenario();
    await db.order.update({ where: { id: um.orderId }, data: { status: "paid" } });
    await db.stockReservation.updateMany({ where: { orderId: um.orderId }, data: { status: "consumed" } });
    expect(await placeOrder(t, null, outraAba(a))).toMatchObject({ orderId: um.orderId, reused: true });
  });

  it("pedido de conta: sem sessão ou com a sessão de outra pessoa não devolve", async () => {
    const { t, c, a, um } = await cenario("conta");
    await expect(placeOrder(t, null, outraAba(a))).rejects.toThrow(VAZIO);
    await expect(placeOrder(t, await customer(email()), outraAba(a))).rejects.toThrow(VAZIO);
    expect(await placeOrder(t, c, outraAba(a))).toMatchObject({ orderId: um.orderId, reused: true, withoutAccount: false });
  });

  it("pedido de visitante: com sessão aberta depois não devolve", async () => {
    const { t, a } = await cenario();
    await expect(placeOrder(t, await customer(email()), outraAba(a))).rejects.toThrow(VAZIO);
  });

  it("outro carrinho nunca recebe o pedido", async () => {
    const { a } = await cenario();
    await expect(placeOrder(Cart.newCartToken(), null, outraAba(a))).rejects.toThrow(VAZIO);
  });
});

describe("R-231 — o carrinho fica travado durante a compra", () => {
  /** Segura o produto para a compra parar no meio, depois de ter lido o carrinho. */
  it("item adicionado durante a compra continua no carrinho e não entra no pedido", async () => {
    const p = await outroProduto(); const t = await carrinho(); const a = await tela(t);
    let compra!: ReturnType<typeof placeOrder>; let soma!: Promise<void>;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${ctx.productId}::uuid FOR UPDATE`;
      compra = placeOrder(t, null, a);
      await sleep(700);
      soma = Cart.addItem(t, null, p.offerId, 1);
      await sleep(500);
    }, { timeout: 20_000, maxWait: 10_000 });
    const um = await compra; await soma;
    expect((await db.orderItem.findMany({ where: { orderId: um.orderId } })).map((i) => i.productId)).toEqual([ctx.productId]);
    expect((await db.cartItem.findMany({ where: { cart: { sessionToken: t } } })).map((i) => i.productId)).toEqual([p.id]);
  });

  /** A anonimização trava o cadastro e depois apaga o carrinho: a compra pega o cadastro antes do carrinho e não se cruza com ela. */
  it("compra com conta enquanto o cadastro é excluído: sem travar uma na outra, sem pedido", async () => {
    const mail = email(); const c = await customer(mail); const t = await carrinho(); const a = await tela(t, c, mail);
    let compra!: Promise<string>;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${c}::uuid FOR UPDATE`;
      compra = placeOrder(t, c, a).then(() => "criou", (e) => String((e as Error).message));
      await sleep(700);
      await tx.cart.deleteMany({ where: { sessionToken: t } });
    }, { timeout: 20_000, maxWait: 10_000 });
    expect(await compra).toMatch(VAZIO);
    expect(await pedidosDe(mail)).toBe(0);
  });
});

describe("R-231 — a tela manda o cupom mostrado e o servidor o recebe", () => {
  it("o formato da requisição da tela passa pelos dois esquemas sem perder o campo", async () => {
    const { checkoutRequestSchema, toCheckoutInput } = await import("@/modules/checkout/checkout-request");
    const { checkoutInputSchema } = await import("@/modules/checkout/checkout.service");
    const pedido = checkoutRequestSchema.parse({ contact: { name: "Cliente Teste", email: "tela.r231@exemplo.com", phone: "11999990000", document: "" },
      address: { ...endereco, complement: "", recipient: "" }, shippingOptionId: SHIP, paymentMethod: null, notes: "", idempotencyKey: randomUUID(),
      expected: { totalCents: 1000, shippingCents: 0, lines: [], couponCode: null } });
    expect(checkoutInputSchema.parse(toCheckoutInput(pedido)).expected).toMatchObject({ couponCode: null });
  });
});

describe("R-231 — o resgate do envio repetido é só para recusa da loja", () => {
  it("falha que não é recusa (banco fora, por exemplo) sai como veio, sem consultar o pedido de novo", async () => {
    const token = await carrinho(); const input = await tela(token);
    await placeOrder(token, null, input);
    queda.ligada = true;
    await expect(placeOrder(token, null, outraAba(input))).rejects.toThrow("sem conexão (ensaio)");
  });
});
