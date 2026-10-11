import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { listOrders } from "@/modules/orders/orders.service";

/**
 * Filtro "De / Até" da lista de pedidos do painel: as datas são DIAS de Brasília (como no financeiro e nos indicadores).
 * Antes: `z.coerce.date()` lia "2026-10-11" como 00:00 UTC — "Até 11/10" deixava de fora o próprio dia 11 e
 * "De 11/10" começava às 21h do dia 10 (horário de Brasília).
 */
const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000c1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const ids: Record<string, string> = {};

async function pedido(key: string, placedAt: string) {
  const channel = await db.salesChannel.findFirstOrThrow({ where: { code: "site" } });
  const customer = await db.customer.upsert({ where: { email: "datas@exemplo.com" }, update: {}, create: { email: "datas@exemplo.com", name: "Cliente Datas" } });
  const o = await db.order.create({ data: { channelId: channel.id, customerId: customer.id, subtotalCents: 1000, totalCents: 1000, placedAt: new Date(placedAt),
    customerSnapshot: { name: key, email: "datas@exemplo.com" }, shippingAddress: { city: "São Paulo", state: "SP" } } });
  ids[key] = o.id;
}
const nomes = async (f: Record<string, string>) => (await listOrders(admin, f)).items.map((o) => (o.customerSnapshot as { name: string }).name).sort();

beforeAll(async () => {
  await truncateAll();
  await db.salesChannel.create({ data: { code: "site", name: "Loja própria" } });
  await pedido("dia10-22h", "2026-10-11T01:00:00Z");      // 10/10 22:00 em Brasília
  await pedido("dia11-00h30", "2026-10-11T03:30:00Z");    // 11/10 00:30
  await pedido("dia11-10h", "2026-10-11T13:00:00Z");      // 11/10 10:00
  await pedido("dia11-23h30", "2026-10-12T02:30:00Z");    // 11/10 23:30
  await pedido("dia12-01h", "2026-10-12T04:00:00Z");      // 12/10 01:00
});
afterAll(async () => { await truncateAll(); });

describe("lista de pedidos: filtro de datas em dias de Brasília", () => {
  it("“Até 11/10” inclui o dia 11 inteiro (até 23:59 de Brasília)", async () => {
    expect(await nomes({ to: "2026-10-11" })).toEqual(["dia10-22h", "dia11-00h30", "dia11-10h", "dia11-23h30"]);
  });

  it("“De 11/10” começa à meia-noite de Brasília (não às 21h do dia 10)", async () => {
    expect(await nomes({ from: "2026-10-11" })).toEqual(["dia11-00h30", "dia11-10h", "dia11-23h30", "dia12-01h"]);
  });

  it("“De 11/10 até 11/10” = só o dia 11", async () => {
    expect(await nomes({ from: "2026-10-11", to: "2026-10-11" })).toEqual(["dia11-00h30", "dia11-10h", "dia11-23h30"]);
  });

  it("data inválida é recusada (não vira um intervalo inventado)", async () => {
    await expect(listOrders(admin, { from: "2026-02-30" })).rejects.toThrow();
    await expect(listOrders(admin, { to: "ontem" })).rejects.toThrow();
  });
});
