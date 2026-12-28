/**
 * R-230 — carrinho e compra: a conferência feita dentro de uma transação usa a própria transação.
 * Gravações simultâneas têm de terminar todas, dentro do prazo.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";

const AO_MESMO_TEMPO = 30;
const PRAZO_MS = 25_000;

/** Espera todas, com prazo: devolve quantas deram certo e os motivos das que falharam (ou "sem resposta"). */
async function todas(tarefas: Promise<unknown>[]) {
  let certas = 0; const falhas: string[] = [];
  const fim = Promise.all(tarefas.map((t) => t.then(() => { certas++; }, (e: Error) => { falhas.push(e.message.replace(/\s+/g, " ").slice(0, 250)); })));
  let relogio: NodeJS.Timeout | undefined;
  const estourou = await Promise.race([fim.then(() => false), new Promise<boolean>((r) => { relogio = setTimeout(() => r(true), PRAZO_MS); })]);
  clearTimeout(relogio);
  return { certas, falhas: estourou ? [...falhas, "sem resposta"] : falhas };
}
const tudoCerto = (n: number) => ({ certas: n, falhas: [] as string[] });
const pedido = (email: string) => ({ name: "Cliente Teste", email, phone: "11999990000",
  address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
const carrinhos = async (n: number, pacotes = 1) => {
  const out: string[] = [];
  for (let i = 0; i < n; i++) { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, pacotes); out.push(t); }
  return out;
};
const quantidadeDe = async (token: string) => (await db.cartItem.findFirstOrThrow({ where: { cart: { sessionToken: token } } })).quantity;

beforeAll(async () => { await truncateAll(); await setupStore(); });

describe("R-230: gravações simultâneas no carrinho e na compra", () => {
  it("Adicionar ao carrinho: todas terminam certas", async () => {
    const tokens = Array.from({ length: AO_MESMO_TEMPO }, () => Cart.newCartToken());
    expect(await todas(tokens.map((t) => Cart.addItem(t, null, ctx.off100, 1)))).toEqual(tudoCerto(AO_MESMO_TEMPO));
    expect(await db.cartItem.count({ where: { cart: { sessionToken: { in: tokens } } } })).toBe(AO_MESMO_TEMPO);
  }, 40_000);

  it("Comprar agora: todas terminam certas, sem somar", async () => {
    const tokens = Array.from({ length: AO_MESMO_TEMPO }, () => Cart.newCartToken());
    expect(await todas(tokens.map((t) => Cart.setItemForBuyNow(t, null, ctx.off100, 2)))).toEqual(tudoCerto(AO_MESMO_TEMPO));
    expect(await quantidadeDe(tokens[0]!)).toBe(2);
  }, 40_000);

  it("mudar a quantidade: todas terminam certas", async () => {
    const tokens = await carrinhos(AO_MESMO_TEMPO);
    expect(await todas(tokens.map((t) => Cart.setQuantity(t, ctx.off100, 3)))).toEqual(tudoCerto(AO_MESMO_TEMPO));
    expect(await quantidadeDe(tokens.at(-1)!)).toBe(3);
  }, 60_000);

  it("juntar o carrinho do visitante com o da conta: todas terminam certas", async () => {
    const pares: { visitante: string; conta: string }[] = [];
    for (let i = 0; i < AO_MESMO_TEMPO; i++) {
      const conta = await customer(`junta${i}@exemplo.com`);
      const meu = Cart.newCartToken(); await Cart.addItem(meu, conta, ctx.off100, 1);
      const visitante = Cart.newCartToken(); await Cart.addItem(visitante, null, ctx.off100, 4);
      pares.push({ visitante, conta });
    }
    expect(await todas(pares.map((p) => Cart.mergeGuestCart(p.visitante, p.conta)))).toEqual(tudoCerto(AO_MESMO_TEMPO));
    expect((await db.cartItem.findFirstOrThrow({ where: { cart: { customerId: pares[0]!.conta } } })).quantity).toBe(4);
  }, 90_000);

  it("uma compra no meio das gravações: compra e carrinhos terminam", async () => {
    const [meu] = await carrinhos(1);
    const conta = await customer("meio@exemplo.com");
    const gravacoes = Array.from({ length: AO_MESMO_TEMPO }, () => Cart.addItem(Cart.newCartToken(), null, ctx.off100, 1));
    expect(await todas([...gravacoes, placeOrder(meu!, conta, pedido("meio@exemplo.com"))])).toEqual(tudoCerto(AO_MESMO_TEMPO + 1));
  }, 60_000);

  it("várias compras do mesmo produto: todas terminam certas", async () => {
    const n = 20;
    const tokens = await carrinhos(n);
    const conta = await customer("varias@exemplo.com");
    expect(await todas(tokens.map((t) => placeOrder(t, conta, pedido("varias@exemplo.com"))))).toEqual(tudoCerto(n));
  }, 60_000);

  it("compras sem conta acima da parte reservável: a recusa certa para quem passa, com o rastro gravado", async () => {
    const tokens = await carrinhos(15, 100);
    const r = await todas(tokens.map((t, i) => placeOrder(t, null, pedido(`visitante${i}@exemplo.com`))));
    expect(r.certas).toBeGreaterThan(0);
    expect(r.certas).toBeLessThan(tokens.length);
    expect(r.falhas.length).toBe(tokens.length - r.certas);
    for (const f of r.falhas) expect(f).toMatch(/sem (entrar na )?conta/);
    expect(await db.auditLog.count({ where: { action: "checkout.guest_hold.refused" } })).toBe(1);
  }, 60_000);
});
