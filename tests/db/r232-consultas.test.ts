/**
 * R-232 — peso das consultas do carrinho por link: o número de consultas ao banco não cresce com os itens do link nem com os links da
 * lista, e o endereço da imagem pronta lê só o registro guardado. Serviço e rota reais, banco `_test`.
 */
// @ts-expect-error — o `pg` (usado pelo Prisma) não traz tipos no projeto
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import * as S from "@/modules/shared-cart/shared-cart.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { GET } from "@/app/(storefront)/separado/[codigo]/imagem/[versao]/route";

let consultas = 0;
const original = pg.Client.prototype.query;
const ofertas: string[] = [];
type Link = { code: string };
let pequeno: Link, grande: Link;

const criar = (n: number) => S.createSharedCart(admin, { name: "Peso", validityDays: 7, items: ofertas.slice(0, n).map((offerId) => ({ offerId, quantity: 1 })) });
async function contar(fn: () => Promise<unknown>) { consultas = 0; await fn(); return consultas; }

beforeAll(async () => {
  await truncateAll(); await setupStore();
  for (let n = 0; n < 50; n++) {
    const p = await db.product.create({ data: { sku: `PESO-${n}`, name: `Peça ${n}`, slug: `peso-${n}`, status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
    await recordMovement(admin, { productId: p.id, type: "in_", quantity: 1000 });
    ofertas.push(o.id);
  }
  pequeno = await criar(5); grande = await criar(50);
  pg.Client.prototype.query = function (this: unknown, ...a: unknown[]) { consultas++; return original.apply(this, a); };
}, 300_000);
afterAll(async () => { pg.Client.prototype.query = original; await db.$disconnect(); });

/** no máximo estas consultas, e as mesmas com 5 ou com 50 itens (folga de 3) */
async function igualEm5e50(fn: (l: Link) => Promise<unknown>, teto: number) {
  const cinco = await contar(() => fn(pequeno)), cinquenta = await contar(() => fn(grande));
  expect(cinco).toBeGreaterThan(0);                       // o contador está ligado
  expect(cinquenta).toBeLessThanOrEqual(teto);
  expect(cinquenta - cinco).toBeLessThanOrEqual(3);
}

describe("R-232 — consultas", () => {
  it("os itens da página do link", () => igualEm5e50((l) => S.viewSharedCart(l.code), 40));
  it("o endereço da imagem pronta lê só o registro", () => igualEm5e50(async (l) => {
    const r = await GET(new Request("http://loja.test/x"), { params: Promise.resolve({ codigo: l.code, versao: "v" }) });
    expect(r.status).toBe(200); await r.arrayBuffer();
  }, 3));
  it("\"Colocar no meu carrinho\"", () => igualEm5e50((l) => S.addSharedCartToCart(l.code, Cart.newCartToken(), null), 40));
  it("a lista do painel não cresce com os itens nem com os links", async () => {
    const com2 = await contar(() => S.listSharedCarts(admin));
    for (let i = 0; i < 6; i++) await criar(5);
    const com8 = await contar(() => S.listSharedCarts(admin));
    expect(com8).toBeLessThanOrEqual(40);
    expect(com8 - com2).toBeLessThanOrEqual(3);
  }, 120_000);
});
