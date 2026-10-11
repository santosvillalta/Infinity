import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { orderItemPreviews, orderProductThumbs } from "@/modules/orders/order-thumbs";

/** Fotos dos produtos nos pedidos do painel: só leitura, com orders.read; o pedido não muda. */
const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000a1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };   // sem orders.read

let cat = ""; const p: Record<string, string> = {}; let pedido1 = ""; let pedido5 = "";

async function produto(key: string, imgs: { url: string; isPrimary?: boolean; sortOrder?: number }[]) {
  const pr = await db.product.create({ data: { sku: `THUMB-${key}`, name: `Peça ${key}`, slug: `thumb-${key.toLowerCase()}`, categoryId: cat,
    images: { create: imgs.map((i) => ({ url: i.url, alt: `foto ${key}`, isPrimary: i.isPrimary ?? false, sortOrder: i.sortOrder ?? 0 })) } } });
  p[key] = pr.id;
}
async function pedido(itens: { key: string; total: number; qty?: number }[]) {
  const channel = await db.salesChannel.findFirstOrThrow({ where: { code: "site" } });
  const customer = await db.customer.upsert({ where: { email: "thumbs@exemplo.com" }, update: {}, create: { email: "thumbs@exemplo.com", name: "Cliente Fotos" } });
  const sum = itens.reduce((s, i) => s + i.total, 0);
  const o = await db.order.create({ data: { channelId: channel.id, customerId: customer.id, subtotalCents: sum, totalCents: sum,
    customerSnapshot: { name: "Cliente Fotos", email: "thumbs@exemplo.com" }, shippingAddress: { city: "São Paulo", state: "SP" },
    items: { create: itens.map((i) => ({ productId: p[i.key], skuSnapshot: `THUMB-${i.key}`, nameSnapshot: `Peça ${i.key}`, quantity: i.qty ?? 1,
      baseUnits: i.qty ?? 1, unitPriceCents: i.total / (i.qty ?? 1), totalCents: i.total })) } } });
  return o.id;
}

beforeAll(async () => {
  await truncateAll();
  await db.salesChannel.create({ data: { code: "site", name: "Loja própria" } });
  cat = (await db.category.create({ data: { name: "Pixels / Lâmpadas LED", slug: "pixels-thumb" } })).id;
  // A: principal marcada vence a ordem · B: sem principal → menor sortOrder · C: sem foto · D, E: extras
  await produto("A", [{ url: "/a-2.jpg", sortOrder: 0 }, { url: "/a-principal.jpg", isPrimary: true, sortOrder: 5 }]);
  await produto("B", [{ url: "/b-3.jpg", sortOrder: 3 }, { url: "/b-1.jpg", sortOrder: 1 }]);
  await produto("C", []);
  await produto("D", [{ url: "/d.jpg" }]);
  await produto("E", [{ url: "/e.jpg" }]);
  pedido1 = await pedido([{ key: "C", total: 1000, qty: 2 }]);
  pedido5 = await pedido([{ key: "D", total: 500 }, { key: "A", total: 9000 }, { key: "E", total: 500 }, { key: "B", total: 3000 }, { key: "C", total: 100 }]);
});
afterAll(async () => { await truncateAll(); });

describe("fotos dos produtos nos pedidos do painel", () => {
  it("exige orders.read: quem não vê pedidos não lê as fotos deles", async () => {
    await expect(orderProductThumbs(estoque, [pedido5])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(orderItemPreviews(estoque, [pedido1])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(orderItemPreviews(atend, [pedido1])).resolves.toBeTruthy();
  });

  it("foto principal = a marcada como principal; sem marcação, a de menor ordem (mesma regra da loja)", async () => {
    const t = await orderProductThumbs(admin, [pedido5]);
    expect(t[p.A].url).toBe("/a-principal.jpg");
    expect(t[p.B].url).toBe("/b-1.jpg");
    expect(t[p.A].categoryName).toBe("Pixels / Lâmpadas LED");                 // para a ilustração da peça quando a foto falha
  });

  it("produto sem foto: url nula (a tela mostra a ilustração), nunca some da lista", async () => {
    const t = await orderProductThumbs(admin, [pedido1]);
    expect(t[p.C]).toEqual({ url: null, categoryName: "Pixels / Lâmpadas LED" });
    const v = (await orderItemPreviews(admin, [pedido1]))[pedido1];
    expect(v.total).toBe(1); expect(v.extra).toBe(0);
    expect(v.shown[0]).toMatchObject({ name: "Peça C", quantity: 2, thumb: { url: null } });
  });

  it("lista de pedidos: até 3 fotos, maior valor primeiro, total e “+N”; o pedido não muda", async () => {
    const antes = await db.orderItem.findMany({ where: { orderId: pedido5 }, orderBy: { id: "asc" } });
    const v = (await orderItemPreviews(admin, [pedido5]))[pedido5];
    expect(v.shown.map((s) => s.name)).toEqual(["Peça A", "Peça B", "Peça D"]);   // 9000, 3000, 500 (empate D×E: nome)
    expect(v.total).toBe(5); expect(v.extra).toBe(2);
    expect(v.shown[0].thumb.url).toBe("/a-principal.jpg");
    expect(await db.orderItem.findMany({ where: { orderId: pedido5 }, orderBy: { id: "asc" } })).toEqual(antes);
    expect(await orderItemPreviews(admin, [])).toEqual({});
  });
});

describe("escopo: só fotos de produtos que estão nos pedidos informados", () => {
  it("produto fora desses pedidos não é lido, mesmo existindo; nada além de url e categoria sai", async () => {
    const t = await orderProductThumbs(admin, [pedido1]);                       // pedido1 só tem a Peça C
    expect(Object.keys(t)).toEqual([p.C]);
    expect(t[p.A]).toBeUndefined();
    expect(Object.keys((await orderProductThumbs(admin, [pedido5]))[p.A]).sort()).toEqual(["categoryName", "url"]);
    expect(await orderProductThumbs(admin, [])).toEqual({});
  });
});
