/**
 * Revisão do PR dos baixos (parte 1), BAIXA-6 — R-96 × R-87 na repetição idempotente. O visitante clica em "Finalizar", a
 * resposta se perde com o pedido já criado SEM conta; ele entra na conta e clica de novo na mesma tela (mesma chave). O
 * `placeOrder` devolve o pedido existente, que a sessão não abre (R-87). Antes, nenhuma permissão era emitida, porque agora
 * `loggedIn` era verdadeiro (R-96), e ele caía em "Meus pedidos" pedindo código. A chave aleatória da tela prova quem criou o
 * pedido: com pedido REPETIDO e feito SEM conta, a permissão deste navegador é emitida.
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { grantsOrderCookie } from "@/modules/orders/order-access";

const ADDR = { zip: "04567-000", street: "Rua do Comprador", number: "77", district: "Centro", city: "São Paulo", state: "SP" };
const input = (email: string, idempotencyKey: string) => ({ name: "Quem Comprou", email, phone: "11933334444", address: ADDR, shippingOptionId: "internal_table:table", idempotencyKey });

beforeAll(async () => { await truncateAll(); await setupStore(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("BAIXA-6 — pedido sem conta repetido depois do login", () => {
  it("decisão pura: sem conta → emite; com conta e pedido novo → não (R-96); com conta e pedido REPETIDO feito sem conta → emite", () => {
    expect(grantsOrderCookie({ loggedIn: false, reused: false })).toBe(true);
    expect(grantsOrderCookie({ loggedIn: false, reused: true, withoutAccount: true })).toBe(true);
    expect(grantsOrderCookie({ loggedIn: true, reused: false, withoutAccount: false })).toBe(false);
    expect(grantsOrderCookie({ loggedIn: true, reused: true, withoutAccount: false })).toBe(false);   // pedido da própria conta: a sessão abre
    expect(grantsOrderCookie({ loggedIn: true, reused: true, withoutAccount: true })).toBe(true);
    expect(grantsOrderCookie({ loggedIn: true, reused: true })).toBe(false);                          // sem a informação: lado do R-96
  });

  it("placeOrder: a repetição com a MESMA chave, já com a conta, devolve o pedido existente e diz que ele foi feito SEM conta", async () => {
    const email = "baixa6-visitante@exemplo.com"; const key = randomUUID();
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const first = await placeOrder(t, null, input(email, key));
    expect(first).toMatchObject({ reused: false });
    const accountId = await customer("baixa6-conta@exemplo.com");
    const again = await placeOrder(t, accountId, { ...input(email, key), email: "baixa6-conta@exemplo.com" });
    expect(again).toMatchObject({ orderId: first.orderId, reused: true, withoutAccount: true });
    const o = await db.order.findUniqueOrThrow({ where: { id: first.orderId }, select: { placedWithoutAccount: true } });
    expect(o.placedWithoutAccount).toBe(true);                                                        // o pedido não mudou de dono
  });

  it("placeOrder: pedido feito COM a conta e repetido → withoutAccount falso (nenhuma permissão portadora, R-96)", async () => {
    const accountId = await customer("baixa6-propria@exemplo.com"); const key = randomUUID();
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const first = await placeOrder(t, accountId, input("baixa6-propria@exemplo.com", key));
    const again = await placeOrder(t, accountId, input("baixa6-propria@exemplo.com", key));
    expect(again).toMatchObject({ orderId: first.orderId, reused: true, withoutAccount: false });
  });

  it("a ação do checkout decide pela função (com o resultado do placeOrder), não por `!loggedIn` sozinho", () => {
    const src = readFileSync("src/app/(storefront)/checkout/actions.ts", "utf8");
    expect(src).toMatch(/grantsOrderCookie\(\{ loggedIn, reused: placed\.reused, withoutAccount: placed\.withoutAccount \}\)/);
    expect(src).not.toMatch(/if \(!loggedIn\) \{/);
  });
});

/** espera até haver `n` comandos aguardando trava de linha (pg_locks não concedido) — quem está na fila da trava do produto */
async function waitersAtLeast(n: number) {
  for (let i = 0; i < 300; i++) {
    const [{ c }] = await db.$queryRaw<{ c: number }[]>`SELECT count(*)::int AS c FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid','tuple')`;
    if (c >= n) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return false;
}

describe("Conferência do delta (4cf38e4..aa4e83e) — BAIXA-1 e BAIXA-2", () => {
  it("BAIXA-2 (puro): pedido da CONTA repetido quando a sessão já acabou → não emite a permissão portadora (R-96)", () => {
    expect(grantsOrderCookie({ loggedIn: false, reused: true, withoutAccount: false })).toBe(false);
    expect(grantsOrderCookie({ loggedIn: false, reused: true, withoutAccount: true })).toBe(true);    // visitante repetindo: emite
    expect(grantsOrderCookie({ loggedIn: false, reused: false })).toBe(true);                         // pedido novo sem conta: emite
    expect(grantsOrderCookie({ loggedIn: true, reused: false })).toBe(false);                         // pedido novo com a conta: não
  });

  it("BAIXA-1: a repetição que sai pela CORRIDA (a 2ª passou pela busca antecipada antes de a 1ª gravar) também diz withoutAccount", async () => {
    const key = randomUUID();
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const accountId = await customer("baixa1-conta@exemplo.com");
    // o teste segura a trava do produto: as duas requisições passam pela busca antecipada (nenhum pedido gravado ainda) e
    // esperam na fila da trava, nesta ordem — a do visitante grava primeiro; a da conta esbarra no índice único da chave
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let signalLocked!: () => void; const locked = new Promise<void>((r) => { signalLocked = r; });
    const holder = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${ctx.productId}::uuid FOR UPDATE`;
      signalLocked(); await gate;
    }, { timeout: 30_000, maxWait: 10_000 });
    await locked;
    let guest: ReturnType<typeof placeOrder> | undefined; let again: ReturnType<typeof placeOrder> | undefined;
    try {
      guest = placeOrder(t, null, input("baixa1-visitante@exemplo.com", key));
      expect(await waitersAtLeast(1)).toBe(true);
      again = placeOrder(t, accountId, input("baixa1-conta@exemplo.com", key));
      expect(await waitersAtLeast(2)).toBe(true);
    } finally { release(); await holder; }
    const [first, second] = await Promise.all([guest!, again!]);
    expect(first).toMatchObject({ reused: false });
    expect(second).toMatchObject({ orderId: first.orderId, reused: true, withoutAccount: true });
    expect(grantsOrderCookie({ loggedIn: true, reused: second.reused, withoutAccount: second.withoutAccount })).toBe(true);
    expect(await db.order.count({ where: { idempotencyKey: key } })).toBe(1);                           // um pedido só
    expect(await db.stockReservation.count({ where: { orderId: first.orderId } })).toBe(1);             // uma reserva só
    const o = await db.order.findUniqueOrThrow({ where: { id: first.orderId }, select: { placedWithoutAccount: true } });
    expect(o.placedWithoutAccount).toBe(true);                                                           // o dono não mudou
  });
});
