/**
 * Checkout Pro — ROLLBACK FAIL-CLOSED da migration 20261016120000_checkout_pro_sessions, num banco DESCARTÁVEL criado só
 * para este teste (nome termina em `_test`; removido no fim). Recusa enquanto existir sessão que chegou (ou pode ter chegado)
 * ao Mercado Pago, sem alterar nada; só com sessões `failed` reverte, a cobrança direta segue funcionando e a migration reaplica.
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
const tmpName = `${base.pathname.slice(1)}_cprb${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const DOWN = readFileSync(path.resolve("docs/rollback/20261016120000_checkout_pro_sessions.down.sql"), "utf8");
const MIGRATION = "20261016120000_checkout_pro_sessions";
let c: PgClient;

const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
const one = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
async function runDown() {
  try { await c.query(DOWN); return null; }
  catch (e) { await c.query("ROLLBACK"); return (e as Error).message; }
}
const snapshot = async () => ({
  migration: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = $1`, [MIGRATION])).n,
  table: (await one<{ t: string | null }>(`SELECT to_regclass('public.checkout_sessions')::text AS t`)).t,
  trigger: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'payment_blocked_by_checkout_session'`)).n,
  sessions: (await c.query(`SELECT * FROM checkout_sessions ORDER BY id`).catch(() => ({ rows: [] }))).rows.length,
});
let orderId = "";
const newOrder = async () => (await one<{ id: string }>(`INSERT INTO orders (channel_id, customer_id, customer_snapshot, shipping_address, subtotal_cents, total_cents, updated_at)
  SELECT ch.id, cu.id, '{}'::jsonb, '{}'::jsonb, 10000, 10000, now() FROM sales_channels ch, customers cu LIMIT 1 RETURNING id`)).id;
const session = async (order: string) => (await one<{ id: string }>(`INSERT INTO checkout_sessions (id, order_id, gateway, amount_cents, methods, idempotency_key, external_reference, expected_environment, expected_account_id, term_ends_at)
  VALUES (gen_random_uuid(), $1, 'mercadopago', 10000, ARRAY['credit_card','pix'], gen_random_uuid()::text, gen_random_uuid()::text, 'homologation', '123', now() + interval '30 minutes') RETURNING id`, [order])).id;

beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  await c.query(`INSERT INTO sales_channels (code, name) VALUES ('site', 'Site (teste)')`);
  await c.query(`INSERT INTO customers (email, name, updated_at) VALUES ('cprb@exemplo.com', 'Rollback', now())`);
  orderId = await newOrder();
}, 240_000);
afterAll(async () => {
  await c?.end();
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.end();
});

describe("rollback 20261016 — fail-closed", () => {
  it("sessão em qualquer estado diferente de failed (ou com preferência) → RECUSA sem mudar nada", async () => {
    const id = await session(orderId);
    for (const step of [null, `state = 'unknown'`, `state = 'env_mismatch', preference_id = 'pref-1', env_check = 'unverified'`]) {
      if (step) await c.query(`UPDATE checkout_sessions SET ${step} WHERE id = $1`, [id]);
      const before = await snapshot();
      expect(await runDown()).toMatch(/sessões de Checkout Pro que chegaram \(ou podem ter chegado\) ao Mercado Pago/);
      expect(await snapshot()).toEqual(before);
    }
  });
  it("só sessões failed → reverte; cobrança direta continua inserível; a migration reaplica", async () => {
    const order2 = await newOrder();
    const id = await session(order2);
    await c.query(`UPDATE checkout_sessions SET state = 'failed', failure_code = 'not_sent_refused' WHERE id = $1`, [id]);
    // a sessão bloqueante do 1º teste impede o rollback: o pedido do 1º teste precisa ser resolvido antes (aqui: banco novo)
    expect(await runDown()).toMatch(/chegaram/);
    const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
    await c.end();
    await a.query(`DROP DATABASE "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
    deploy();
    c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
    await c.query(`INSERT INTO sales_channels (code, name) VALUES ('site', 'Site (teste)')`);
    await c.query(`INSERT INTO customers (email, name, updated_at) VALUES ('cprb@exemplo.com', 'Rollback', now())`);
    const o = await newOrder();
    const s = await session(o);
    await c.query(`UPDATE checkout_sessions SET state = 'failed', failure_code = 'not_sent_refused' WHERE id = $1`, [s]);
    expect(await runDown()).toBeNull();
    expect(await snapshot()).toEqual({ migration: 0, table: null, trigger: 0, sessions: 0 });
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_proc WHERE proname LIKE 'checkout_session%' OR proname = 'payment_blocked_by_checkout_session'`)).n).toBe(0);
    await c.query(`INSERT INTO payments (order_id, gateway, method, amount_cents, updated_at) VALUES ($1, 'mercadopago', 'pix', 10000, now())`, [o]);
    await c.end();
    deploy();                                                                       // reaplica só a 20261016
    c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
    expect(await snapshot()).toMatchObject({ migration: 1, table: "checkout_sessions", trigger: 1 });
  }, 240_000);
});
