/**
 * R-242 (docs/03-funcionalidades/R-242_COMPLEMENTOS_DA_COMPRA.md) — compra SEM conta com o e-mail de uma conta: a ordem das travas é a
 * mesma da exclusão do cadastro (cadastro → carrinho), sem criar uma ordem trocada nova com a compra COM conta.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { db, truncateAll } = await import("./setup");
const { ctx, customer, setupStore } = await import("./helpers/stage25");
const Cart = await import("@/modules/cart/cart.service");
const { getCheckoutReview, placeOrder } = await import("@/modules/checkout/checkout.service");

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const ZIP = "04567-000";
const SHIP = "internal_table:table";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const endereco = { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let n = 0;
const email = () => `r242.${++n}@exemplo.com`;

async function tela(token: string, customerId: string | null, mail: string) {
  const r = await getCheckoutReview(token, customerId, ZIP, SHIP, null);
  if (!r.ready || r.totalCents == null) throw new Error(`revisão: ${r.issues.join("; ")}`);
  return { name: "Cliente Teste", email: mail, phone: "11999990000", shippingOptionId: SHIP, address: { ...endereco }, idempotencyKey: randomUUID(), notes: null,
    expected: { totalCents: r.totalCents, shippingCents: r.shipping!.priceCents, couponCode: null,
      lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })) } };
}
const fim = (p: Promise<unknown>) => p.then(() => "criou", (e) => String((e as Error).message));

beforeAll(async () => { await truncateAll(); await setupStore(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-242 — compra sem conta enquanto o cadastro daquele e-mail é excluído", () => {
  it.each([1, 2, 3, 4])("o carrinho ainda é da conta: sem travar uma na outra (vez %i)", async () => {
    const mail = email(); const c = await customer(mail);
    const t = Cart.newCartToken(); await Cart.addItem(t, c, ctx.off100, 1);
    const a = await tela(t, null, mail);
    let compra!: Promise<string>;
    // a exclusão: trava o cadastro e depois apaga os carrinhos dele (privacy-anonymize.service)
    const exclusao = fim(db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${c}::uuid FOR UPDATE`;
      compra = fim(placeOrder(t, null, a));
      await sleep(700);
      await tx.cart.deleteMany({ where: { customerId: c } });
    }, { timeout: 20_000, maxWait: 10_000 }));
    expect(await exclusao).toBe("criou");                                   // a exclusão termina
    expect(await compra).toMatch(/Seu carrinho está vazio/);                // e a compra vê o carrinho que sumiu, sem erro do banco
  });

  it("compra com conta e compra sem conta do mesmo e-mail, com o mesmo produto: as duas terminam", async () => {
    const mail = email(); const c = await customer(mail);
    const t1 = Cart.newCartToken(); await Cart.addItem(t1, c, ctx.off100, 1);
    const t2 = Cart.newCartToken(); await Cart.addItem(t2, null, ctx.off100, 1);
    const logada = await tela(t1, c, mail), visitante = await tela(t2, null, mail);
    logada.name = "Nome Novo Da Conta";                                     // a compra com conta atualiza o cadastro
    let um!: Promise<string>, dois!: Promise<string>;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${ctx.productId}::uuid FOR UPDATE`;
      um = fim(placeOrder(t1, c, logada));
      await sleep(600);
      dois = fim(placeOrder(t2, null, visitante));
      await sleep(600);
    }, { timeout: 20_000, maxWait: 10_000 });
    expect([await um, await dois]).toEqual(["criou", "criou"]);
  });

  it("conta excluída antes de a compra andar: o pedido nasce num cadastro novo, nunca no excluído", async () => {
    const mail = email(); const c = await customer(mail);
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const a = await tela(t, null, mail);
    let compra!: Promise<string>;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${c}::uuid FOR UPDATE`;
      compra = fim(placeOrder(t, null, a));
      await sleep(700);
      await tx.customer.update({ where: { id: c }, data: { email: `excluido.${n}@exemplo.invalid`, deletedAt: new Date() } });
    }, { timeout: 20_000, maxWait: 10_000 });
    expect(await compra).toBe("criou");
    const pedido = await db.order.findFirstOrThrow({ where: { customerSnapshot: { path: ["email"], equals: mail } } });
    expect(pedido.customerId).not.toBe(c);
  });
});
