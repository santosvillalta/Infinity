/**
 * Arquiteto 13-b — M-2 da revisão do #159 (coordenacao/r159-revisao.md), escrito ANTES da mudança, no banco `_test`.
 * A vitrine fazia, por CARTÃO, 1 consulta do produto + `getStock` (1 + 2 agregações; kit: + 2 por peça). Agora a listagem pede o
 * estoque de TODOS os cartões de uma vez (`getStockMany`, `publicAvailabilityMany`). A regra não pode mudar: o retrato em lote tem de
 * ser IGUAL ao de `getStock` produto a produto (o mesmo do carrinho e da reserva) — produto comum com reserva, kit pelas peças, kit
 * sem composição, produto sem movimento, produto inexistente e produto fora da loja.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setBundleItems } from "@/modules/products/products.service";
import { getStock, getStockMany, recordMovement, reserve } from "@/modules/inventory/inventory.service";
import { publicAvailability, publicAvailabilityMany } from "@/modules/products/products.public-repo";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000013c1", email: "arq13b@x", name: "Admin Arq13b", roles: ["admin"], permissions: [...roles.admin] };
const id = async (sku: string) => (await db.product.findUniqueOrThrow({ where: { sku } })).id;
let ids: string[] = [];

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const [pcb, rcv, pix, kit, kitVazio] = await Promise.all(["PCB-P39", "RCV-MRV412", "PIX-P39-OUT", "KIT-RCV-10", "KIT-PCB-P39-PENDENTE"].map(id));
  await db.product.update({ where: { id: pcb }, data: { status: "active" } });
  await recordMovement(admin, { productId: pcb, type: "in_", quantity: 20 });
  await reserve({ productId: pcb, quantity: 3 });                                  // reserva ativa desconta
  await recordMovement(admin, { productId: rcv, type: "in_", quantity: 25 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1000 });
  await setBundleItems(admin, kit, [{ componentProductId: rcv, quantity: 10 }, { componentProductId: pix, quantity: 100 }]);
  await db.product.update({ where: { id: kit }, data: { status: "active" } });   // só no teste: kit "no ar" para a faixa pública
  await db.product.update({ where: { id: kitVazio }, data: { status: "active" } });
  ids = [pcb, rcv, pix, kit, kitVazio, await id("RCV-DH7508")];                 // o último: sem movimento nenhum
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Arq13-b — estoque em lote = estoque produto a produto", () => {
  it("getStockMany devolve, para cada produto, exatamente o retrato de getStock", async () => {
    const many = await getStockMany(ids);
    // a ordem das peças não é regra (nenhuma das duas consultas ordena): compara ordenado
    const norm = <T extends { components?: { productId: string }[] }>(x: T | undefined) => x && { ...x, components: x.components?.slice().sort((a, b) => a.productId.localeCompare(b.productId)) };
    for (const p of ids) expect(norm(many.get(p)), p).toEqual(norm(await getStock(p)));
    expect(many.get(ids[0])!.available).toBe(17);                               // 20 − 3 reservadas
    expect(many.get(ids[3])!.available).toBe(2);                                // kit: min(25/10, 1000/100) = 2
    expect(many.get(ids[4])!.available).toBe(0);                                // kit sem composição
  });
  it("produto inexistente fica de fora (quem chama decide); lista vazia não consulta nada", async () => {
    const many = await getStockMany([ids[0], "00000000-0000-4000-8000-0000000013cf"]);
    expect([...many.keys()]).toEqual([ids[0]]);
    expect((await getStockMany([])).size).toBe(0);
  });
  // B-4 da revisão do #166: valores escritos à mão (antes comparava a função com ela mesma — `publicAvailability` usa a de lista)
  it("publicAvailabilityMany: faixa esperada de cada um (inclusive fora da loja → quote_only)", async () => {
    const many = await publicAvailabilityMany(ids);
    expect(ids.map((p) => many.get(p))).toEqual([
      "in_stock",      // PCB: 17 disponíveis (20 − 3 reservadas)
      "quote_only",    // RCV-MRV412: rascunho no seed, fora da loja
      "quote_only",    // PIX-P39-OUT: rascunho no seed
      "low_stock",     // kit pelas peças: 2 kits (≤ 3)
      "out_of_stock",  // kit sem composição
      "quote_only",    // RCV-DH7508: rascunho no seed
    ]);
    expect(await publicAvailability(ids[3])).toBe("low_stock");                 // a de um produto só usa a mesma conta
  });
});
