/**
 * R-38 — 3ª revisão, HIPÓTESE B: barreira de cumprimento (trigger) × reserva de estorno CONCORRENTE, por SQL DIRETO em duas
 * conexões, num banco DESCARTÁVEL (nome termina em `_test`; removido no fim). Sem sleeps arbitrários: a corrida espera o
 * bloqueio REAL em `pg_locks`.
 * Ordem esperada (regra de negócio): reserva de estorno total confirmada ANTES ⇒ expedição recusada; expedição confirmada
 * antes ⇒ o estorno posterior é legítimo (pós-envio) e prossegue. Com a 20261012 as duas operações SERIALIZAM no pagamento
 * liquidante; sem ela (SHA revisado), a expedição passa sem enxergar a reserva ainda não confirmada e as duas confirmam.
 * Os fluxos pelos serviços (requestRefund × changeOrderStatus/registerShipment) já serializam pelo lock do PEDIDO — isto
 * prova a 2ª barreira, a do banco, para escritores diretos.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

type Row = Record<string, unknown>;
type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };
const base = new URL(process.env.DATABASE_URL!);
const tmpName = `${base.pathname.slice(1)}_r38cc${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const DOWN_12 = readFileSync(path.resolve("docs/rollback/20261012120000_r38_evidence_consistency.down.sql"), "utf8");
const DOWN_13 = readFileSync(path.resolve("docs/rollback/20261013120000_r38_refund_effects_obligation.down.sql"), "utf8");
const DOWN_14 = readFileSync(path.resolve("docs/rollback/20261014120000_r38_refund_effects_guard.down.sql"), "utf8");
const DOWN_15 = readFileSync(path.resolve("docs/rollback/20261015120000_r38_provider_status_confirmation.down.sql"), "utf8");
// pacote financeiro (PACOTE_FINANCEIRO.md §12): as views da 20261028190000 leem a evidência do R-38 — o rollback delas vem antes do da 12
const DOWN_FIN = readFileSync(path.resolve("docs/rollback/20261028190000_finance_net_revenue.down.sql"), "utf8");
const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
let c: PgClient;
const one = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
const client = async () => { const x = new pg.Client({ connectionString: tmpUrl }); await x.connect(); return x; };
let seq = 0;
async function paidOrder() {
  const o = (await one<{ id: string }>(`INSERT INTO orders (channel_id, customer_id, customer_snapshot, shipping_address, subtotal_cents, total_cents, status, updated_at)
    SELECT ch.id, cu.id, '{}'::jsonb, '{}'::jsonb, 10000, 10000, 'paid', now() FROM sales_channels ch, customers cu LIMIT 1 RETURNING id`)).id;
  const p = (await one<{ id: string }>(`INSERT INTO payments (order_id, gateway, method, status, amount_cents, external_id, updated_at)
    VALUES ($1, 'mercadopago', 'pix', 'approved', 10000, $2, now()) RETURNING id`, [o, String(9_300_000_000 + ++seq)])).id;
  await c.query(`UPDATE orders SET settled_payment_id = $1 WHERE id = $2`, [p, o]);
  return { o, p };
}
const reserveTotal = (x: PgClient, o: { o: string; p: string }) => x.query(`INSERT INTO payment_refunds (payment_id, order_id, amount_cents, status, mode, reason, idempotency_key, updated_at)
  VALUES ($1, $2, 10000, 'processing', 'gateway', 'adjustment', $3, now())`, [o.p, o.o, `cc-${o.o}`]);
const ship = (x: PgClient, o: { o: string }) => x.query(`UPDATE orders SET status = 'preparing' WHERE id = $1`, [o.o]);
async function waitBlocked() {
  for (let i = 0; i < 300; i++) {
    const [{ n }] = (await c.query(`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`)).rows as { n: number }[];
    if (n > 0) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
}
const settle = <T,>(p: Promise<T>) => p.then((v) => ({ ok: true as const, v }), (e: Error) => ({ ok: false as const, e }));

beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = await client();
  await c.query(`INSERT INTO sales_channels (code, name) VALUES ('site', 'Site (teste)')`);
  await c.query(`INSERT INTO customers (email, name, updated_at) VALUES ('cc38@exemplo.com', 'Concorrência R-38', now())`);
}, 240_000);
afterAll(async () => {
  await c?.end();
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.end();
});

describe("B — trigger de cumprimento × reserva de estorno concorrente (SQL direto, duas conexões)", () => {
  it("reserva TOTAL em curso antes da expedição: a expedição ESPERA o pagamento e, quando a reserva confirma, é recusada", async () => {
    const o = await paidOrder(); const r = await client(); const s = await client();
    try {
      await r.query("BEGIN"); await reserveTotal(r, o);                                            // trava o pagamento (trigger)
      const shipping = settle(ship(s, o));
      expect(await waitBlocked()).toBe(true);                                                       // a expedição está esperando
      await r.query("COMMIT");
      const out = await shipping;
      expect(out.ok).toBe(false);
      expect(String((out as { e: Error }).e.message)).toMatch(/expedição bloqueada.*possibly_fully_refunded/);
      expect((await one<{ s: string }>(`SELECT status::text AS s FROM orders WHERE id = $1`, [o.o])).s).toBe("paid");
    } finally { await r.end(); await s.end(); }
  });

  it("expedição em curso antes da reserva: a reserva espera; depois prossegue (estorno pós-envio é legítimo) — ordem estabelecida, sem deadlock", async () => {
    const o = await paidOrder(); const r = await client(); const s = await client();
    try {
      await s.query("BEGIN"); await ship(s, o);
      const reserving = settle(reserveTotal(r, o));
      expect(await waitBlocked()).toBe(true);
      await s.query("COMMIT");
      expect((await reserving).ok).toBe(true);
      expect((await one<{ s: string }>(`SELECT status::text AS s FROM orders WHERE id = $1`, [o.o])).s).toBe("preparing");
    } finally { await r.end(); await s.end(); }
  });

  it("SEM a 20261012 (barreira do SHA revisado): a expedição NÃO espera, não enxerga a reserva em curso e as duas confirmam (inconsistência reproduzida)", async () => {
    for (const sql of [DOWN_15, DOWN_14, DOWN_13, DOWN_FIN]) expect(await (async () => { try { await c.query(sql); return null; } catch (e) { await c.query("ROLLBACK"); return (e as Error).message; } })()).toBeNull();
    expect(await (async () => { try { await c.query(DOWN_12); return null; } catch (e) { await c.query("ROLLBACK"); return (e as Error).message; } })()).toBeNull();
    try {
      const o = await paidOrder(); const r = await client(); const s = await client();
      try {
        await r.query("BEGIN"); await reserveTotal(r, o);
        const out = await settle(ship(s, o));                                                       // não bloqueia
        expect(out.ok).toBe(true);
        await r.query("COMMIT");
        const st = await one<{ s: string; n: number }>(`SELECT o.status::text AS s, (SELECT count(*)::int FROM payment_refunds WHERE order_id = o.id AND status = 'processing') AS n FROM orders o WHERE o.id = $1`, [o.o]);
        expect(st).toEqual({ s: "preparing", n: 1 });                                               // em preparação COM estorno total reservado
      } finally { await r.end(); await s.end(); }
    } finally {
      expect(deploy()).toMatch(/successfully applied/i);
    }
  });
});
