import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import * as I from "@/modules/inventory/inventory.service";
import { setBundleItems } from "@/modules/products/products.service";

const mk = (role: keyof typeof roles): SessionUser => ({ id: "00000000-0000-4000-8000-000000000002", email: "t@x", name: "t", roles: [role], permissions: [...roles[role]] });
const admin = mk("admin"); const estoque = mk("estoque"); const atend = mk("atendimento");
let pcb = ""; let pix = ""; let kit = ""; let kitOwn = ""; let customerId = "";

async function makeOrder(items: { productId: string; qty: number }[]) {
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const order = await db.order.create({ data: { channelId: site.id, customerId, status: "awaiting_payment", subtotalCents: 1, totalCents: 1, customerSnapshot: {}, shippingAddress: {} } });
  for (const it of items) await db.orderItem.create({ data: { orderId: order.id, productId: it.productId, skuSnapshot: "x", nameSnapshot: "x", quantity: it.qty, baseUnits: it.qty, unitPriceCents: 1, totalCents: 1 } });
  return order.id;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  kit = (await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } })).id;
  kitOwn = (await db.product.findUniqueOrThrow({ where: { sku: "KIT-RCV-10" } })).id;
  customerId = (await db.customer.create({ data: { email: "c@x.com", name: "Cliente" } })).id;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 8 — estoque (área crítica)", () => {
  it("mutações administrativas exigem inventory.write e geram auditoria; kit from_components não recebe movimento direto", async () => {
    await expect(I.recordMovement(atend, { productId: pcb, type: "in_", quantity: 10 })).rejects.toThrow(ForbiddenError);
    await I.recordMovement(estoque, { productId: pcb, type: "in_", quantity: 10, note: "compra" });
    await I.recordMovement(estoque, { productId: pix, type: "in_", quantity: 1000, note: "compra pixels" });
    expect(await db.auditLog.count({ where: { action: "inventory.movement.recorded" } })).toBe(2);
    expect((await I.getStock(pcb))).toMatchObject({ onHand: 10, reserved: 0, available: 10, source: "own" });
    await expect(I.recordMovement(admin, { productId: kit, type: "in_", quantity: 1 })).rejects.toThrow(/componentes/);
    await expect(I.recordMovement(admin, { productId: pcb, type: "in_", quantity: 0 })).rejects.toThrow();
  });

  it("estoque físico nunca negativo: saída maior que o disponível é rejeitada pelo banco", async () => {
    await expect(I.recordMovement(admin, { productId: pcb, type: "out", quantity: 11 })).rejects.toThrow(/negativo/);
    expect((await I.getStock(pcb)).onHand).toBe(10);
  });

  it("histórico é imutável: UPDATE/DELETE em inventory_movements falham; correção = movimento de estorno idempotente", async () => {
    const wrong = await I.recordMovement(admin, { productId: pcb, type: "in_", quantity: 5, note: "erro de digitação" });
    await expect(db.inventoryMovement.update({ where: { id: wrong.id }, data: { quantity: 3 } })).rejects.toThrow(/imutável/);
    await expect(db.inventoryMovement.delete({ where: { id: wrong.id } })).rejects.toThrow(/imutável/);
    const r1 = await I.reverseMovement(admin, wrong.id, "lançado em duplicidade");
    const r2 = await I.reverseMovement(admin, wrong.id, "de novo");
    expect(r1.reused).toBe(false); expect(r2.reused).toBe(true); expect(r2.movementId).toBe(r1.movementId);
    expect((await I.getStock(pcb)).onHand).toBe(10);
  });

  it("reserve: transacional, disponível = on_hand − reserved; excedente rejeitado; estoque externo do ML não conta", async () => {
    const listing = await db.marketplaceListing.findFirstOrThrow({ where: { productId: pcb } });
    expect(listing.externalStock).toBeGreaterThan(10); // ML mostra 78/93 — irrelevante para o físico
    const o = await makeOrder([{ productId: pcb, qty: 4 }]);
    const r = await I.reserve({ productId: pcb, quantity: 4, orderId: o, customerId });
    expect(r.reused).toBe(false);
    expect(await I.getStock(pcb)).toMatchObject({ onHand: 10, reserved: 4, available: 6 });
    await expect(I.reserve({ productId: pcb, quantity: 7 })).rejects.toThrow(I.InsufficientStockError);
  });

  it("reserva duplicada (mesmo pedido/produto) é idempotente: devolve a mesma reserva, sem somar", async () => {
    const o = await makeOrder([{ productId: pcb, qty: 2 }]);
    const a = await I.reserve({ productId: pcb, quantity: 2, orderId: o });
    const b = await I.reserve({ productId: pcb, quantity: 2, orderId: o });
    expect(b.reused).toBe(true); expect(b.reservations[0].id).toBe(a.reservations[0].id);
    expect((await I.getStock(pcb)).reserved).toBe(6);
    // tentativa direta de segunda reserva ativa para o mesmo par é barrada pelo índice único parcial
    await expect(db.stockReservation.create({ data: { productId: pcb, orderId: o, quantity: 1, expiresAt: new Date(Date.now() + 60000) } })).rejects.toThrow();
  });

  it("duas reservas concorrentes contra o mesmo estoque: nunca overselling (disponível 4 → 3 e 3 → só uma passa)", async () => {
    expect((await I.getStock(pcb)).available).toBe(4);
    const results = await Promise.allSettled([I.reserve({ productId: pcb, quantity: 3, orderId: await makeOrder([]) }), I.reserve({ productId: pcb, quantity: 3, orderId: await makeOrder([]) })]);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toBe(1); expect(failed[0].reason).toBeInstanceOf(I.InsufficientStockError);
    const s = await I.getStock(pcb); expect(s.reserved).toBe(9); expect(s.available).toBe(1);
    // 20 reservas concorrentes de 1 unidade com 1 disponível → exatamente 1 passa
    const burst = await Promise.allSettled(Array.from({ length: 20 }, () => I.reserve({ productId: pcb, quantity: 1 })));
    expect(burst.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await I.getStock(pcb)).available).toBe(0);
  });

  it("consume: gera UM movimento sale; consumo duplicado é idempotente (mesmo movimento); trigger impede segundo sale por reserva", async () => {
    const o = (await db.stockReservation.findFirst({ where: { productId: pcb, quantity: 4, status: "active" } }))!;
    const c1 = await I.consume(o.id); const c2 = await I.consume(o.id);
    expect(c1.reused).toBe(false); expect(c2.reused).toBe(true); expect(c2.movementId).toBe(c1.movementId);
    expect(await db.inventoryMovement.count({ where: { referenceId: o.id, type: "sale" } })).toBe(1);
    await expect(db.inventoryMovement.create({ data: { productId: pcb, type: "sale", quantity: -1, referenceType: "stock_reservation", referenceId: o.id } })).rejects.toThrow();
    // ativas restantes: 2 + 3 (concorrente) + 1 (burst) = 6
    const s = await I.getStock(pcb); expect(s.onHand).toBe(6); expect(s.reserved).toBe(6); expect(s.available).toBe(0);
  });

  it("release: idempotente; consumida não pode ser liberada; libera devolve disponibilidade", async () => {
    const consumed = (await db.stockReservation.findFirst({ where: { productId: pcb, status: "consumed" } }))!;
    await expect(I.release(consumed.id, "manual")).rejects.toThrow(/consumida/);
    const active = (await db.stockReservation.findFirst({ where: { productId: pcb, status: "active", quantity: 2 } }))!;
    const r1 = await I.release(active.id, "rejected"); const r2 = await I.release(active.id, "rejected");
    expect(r1).toEqual({ released: true, reused: false }); expect(r2).toEqual({ released: false, reused: true });
    expect((await I.getStock(pcb)).available).toBe(2);
    expect(await db.auditLog.count({ where: { action: "inventory.reservation.released.rejected" } })).toBe(1);
  });

  it("expiração: só reservas vencidas são liberadas; rodar de novo não faz nada", async () => {
    const o = await makeOrder([]);
    await I.reserve({ productId: pcb, quantity: 1, orderId: o, ttlMinutes: 1 });
    expect(await I.expireReservations(new Date())).toBe(0);
    const n = await I.expireReservations(new Date(Date.now() + 2 * 60_000));
    expect(n).toBeGreaterThanOrEqual(1);
    expect(await I.expireReservations(new Date(Date.now() + 2 * 60_000))).toBe(0);
    expect(await db.stockReservation.count({ where: { orderId: o, status: "released" } })).toBe(1);
  });

  it("cancelamento de pedido: reservas ativas liberadas, consumidas devolvidas por movimento cancellation (idempotente)", async () => {
    const before = await I.getStock(pcb);
    const o = await makeOrder([{ productId: pcb, qty: 1 }, { productId: pix, qty: 100 }]);
    await I.reserve({ productId: pcb, quantity: 1, orderId: o }); await I.reserve({ productId: pix, quantity: 100, orderId: o });
    await I.consume((await db.stockReservation.findFirstOrThrow({ where: { orderId: o, productId: pcb } })).id); // pago só o PCB
    const c1 = await I.cancelOrderStock(o); const c2 = await I.cancelOrderStock(o);
    expect(c1.returned).toBe(1); expect(c2.returned).toBe(0);
    expect(await db.inventoryMovement.count({ where: { type: "cancellation", note: { contains: o } } })).toBe(1);
    const after = await I.getStock(pcb);
    expect(after.onHand).toBe(before.onHand); expect(after.available).toBe(before.available);
    expect((await I.getStock(pix)).reserved).toBe(0);
  });

  it("inventário físico gera um único movimento com a diferença e não pode ficar abaixo do reservado", async () => {
    const s = await I.getStock(pcb);
    await expect(I.recordInventoryCount(admin, { productId: pcb, counted: s.reserved - 1 })).rejects.toThrow(/reservado/);
    const r = await I.recordInventoryCount(admin, { productId: pcb, counted: s.onHand + 3, note: "achei 3 na prateleira" });
    expect(r.delta).toBe(3);
    expect((await I.recordInventoryCount(admin, { productId: pcb, counted: s.onHand + 3 })).delta).toBe(0);
    expect((await I.getStock(pcb)).onHand).toBe(s.onHand + 3);
  });

  it("bundle from_components: sem BOM não reserva (composição pendente — nada inventado); com BOM, disponível = min(componentes) e reserva/consumo atingem os componentes", async () => {
    expect((await I.getStock(kit)).available).toBe(0);
    await expect(I.reserve({ productId: kit, quantity: 1 })).rejects.toThrow(/composição/);
    // BOM de TESTE (não é a composição real — B5 permanece pendente); desfeita ao final
    await setBundleItems(admin, kit, [{ componentProductId: pcb, quantity: 1 }, { componentProductId: pix, quantity: 100 }]);
    const pcbS = await I.getStock(pcb); const pixS = await I.getStock(pix);
    const k = await I.getStock(kit);
    expect(k.source).toBe("from_components");
    expect(k.available).toBe(Math.min(pcbS.available, Math.floor(pixS.available / 100)));
    const o = await makeOrder([{ productId: kit, qty: 2 }]);
    const r = await I.reserve({ productId: kit, quantity: 2, orderId: o });
    expect(r.reservations.map((x) => [x.productId, x.quantity]).sort()).toEqual([[pcb, 2], [pix, 200]].sort());
    expect((await I.getStock(pcb)).reserved).toBe(pcbS.reserved + 2);
    await I.consumeOrder(o);
    expect((await I.getStock(pix)).onHand).toBe(pixS.onHand - 200);
    await expect(I.reserve({ productId: kit, quantity: 999 })).rejects.toThrow(I.InsufficientStockError);
    await setBundleItems(admin, kit, []);
    expect(await db.bundleItem.count({ where: { bundleProductId: kit } })).toBe(0);
  });

  it("bundle own: estoque próprio, movimentado e reservado como uma peça", async () => {
    await db.product.update({ where: { id: kitOwn }, data: { bundleStockMode: "own" } });
    await I.recordMovement(admin, { productId: kitOwn, type: "in_", quantity: 3, note: "kits montados" });
    expect(await I.getStock(kitOwn)).toMatchObject({ onHand: 3, available: 3, source: "own" });
    await I.reserve({ productId: kitOwn, quantity: 2 });
    expect((await I.getStock(kitOwn)).available).toBe(1);
    await expect(I.reserve({ productId: kitOwn, quantity: 2 })).rejects.toThrow(I.InsufficientStockError);
  });

  it("caches do produto batem com a fonte da verdade após tudo isso", async () => {
    for (const id of [pcb, pix, kitOwn]) {
      const p = await db.product.findUniqueOrThrow({ where: { id } }); const s = await I.getStock(id);
      expect(p.stockOnHandCached).toBe(s.onHand); expect(p.stockReservedCached).toBe(s.reserved);
    }
  });
});
