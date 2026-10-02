/**
 * Checkout Pro — ROLLBACK FAIL-CLOSED de 20261019 (encerramento de disputa só com cobrança validada), 20261018 (atualidade/disputa), 20261017 (cobranças) e 20261016 (sessões), num banco
 * DESCARTÁVEL criado só para este teste (nome termina em `_test`; removido no fim). Sequência obrigatória 19 → 18 → 17 → 16. Cada script recusa — sem alterar nada —
 * enquanto existir cobrança de sessão ou sessão que chegou (ou pode ter chegado) ao Mercado Pago; só com sessões `failed`
 * reverte, restaura exatamente o índice da R-37 e a cobrança direta segue funcionando; depois as migrations reaplicam.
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
const DOWN16 = readFileSync(path.resolve("docs/rollback/20261016120000_checkout_pro_sessions.down.sql"), "utf8");
const DOWN17 = readFileSync(path.resolve("docs/rollback/20261017120000_checkout_pro_charges.down.sql"), "utf8");
const DOWN18 = readFileSync(path.resolve("docs/rollback/20261018120000_checkout_pro_observation_freshness.down.sql"), "utf8");
const DOWN19 = readFileSync(path.resolve("docs/rollback/20261019120000_checkout_pro_dispute_close_validated.down.sql"), "utf8");
let c: PgClient;

const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
const one = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
async function runDown(sql: string) {
  try { await c.query(sql); return null; }
  catch (e) { await c.query("ROLLBACK"); return (e as Error).message; }
}
async function freshDb() {
  await c?.end().catch(() => undefined);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  await c.query(`INSERT INTO sales_channels (code, name) VALUES ('site', 'Site (teste)')`);
  await c.query(`INSERT INTO customers (email, name, updated_at) VALUES ('cprb@exemplo.com', 'Rollback', now())`);
}
const snapshot = async () => ({
  migrations: (await c.query(`SELECT migration_name FROM _prisma_migrations WHERE migration_name LIKE '2026101_12%checkout%' ORDER BY 1`)).rows.map((r) => r.migration_name),
  sessionsTable: (await one<{ t: string | null }>(`SELECT to_regclass('public.checkout_sessions')::text AS t`)).t,
  obsTable: (await one<{ t: string | null }>(`SELECT to_regclass('public.checkout_charge_observations')::text AS t`)).t,
  freshCol: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'checkout_charge_observations' AND column_name = 'queried_at'`)).n,
  refundTrigger: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'payment_refunds_block_disputed'`)).n,
  guardValidated: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'checkout_charge_obs_guard' AND prosrc LIKE '%OLD."verdict" = ''linked'' AND NEW."verdict" = ''linked''%'`)).n,
  chargeCol: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'checkout_session_id'`)).n,
  liveIdx: (await one<{ d: string }>(`SELECT indexdef AS d FROM pg_indexes WHERE indexname = 'payments_one_live_attempt_uq'`)).d,
  payments: (await c.query(`SELECT id FROM payments ORDER BY id`)).rows.length,
});
const newOrder = async () => (await one<{ id: string }>(`INSERT INTO orders (channel_id, customer_id, customer_snapshot, shipping_address, subtotal_cents, total_cents, updated_at)
  SELECT ch.id, cu.id, '{}'::jsonb, '{}'::jsonb, 10000, 10000, now() FROM sales_channels ch, customers cu LIMIT 1 RETURNING id`)).id;
const session = async (order: string) => (await one<{ id: string }>(`INSERT INTO checkout_sessions (id, order_id, gateway, amount_cents, methods, idempotency_key, external_reference, expected_environment, expected_account_id, term_ends_at)
  VALUES (gen_random_uuid(), $1, 'mercadopago', 10000, ARRAY['credit_card','pix'], gen_random_uuid()::text, gen_random_uuid()::text, 'homologation', '123', now() + interval '30 minutes') RETURNING id`, [order])).id;

beforeAll(async () => { expect(tmpName.endsWith("_test")).toBe(true); await freshDb(); }, 240_000);
afterAll(async () => {
  await c?.end();
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.end();
});

describe("rollback 20261019 → 20261018 → 20261017 → 20261016 — fail-closed", () => {
  it("16 recusa com 17; 17 recusa com 18; 18 recusa com 19; depois de 19, 18 e 17 recusam com sessão viva, cobrança de sessão ou observação — nada muda", async () => {
    const o = await newOrder();
    const before0 = await snapshot();
    expect(await runDown(DOWN16)).toMatch(/reverta antes a migration 20261017120000_checkout_pro_charges/);
    expect(await runDown(DOWN17)).toMatch(/reverta antes a migration 20261018120000_checkout_pro_observation_freshness/);
    expect(await runDown(DOWN18)).toMatch(/reverta antes a migration 20261019120000_checkout_pro_dispute_close_validated/);
    expect(await snapshot()).toEqual(before0);
    expect(before0.guardValidated).toBe(1);
    expect(await runDown(DOWN19)).toBeNull();                                         // sem disputa aberta: 19 reverte (só a função-guarda)
    expect(await snapshot()).toEqual({ ...before0, guardValidated: 0, migrations: before0.migrations.slice(0, 3) });
    const s = await session(o);
    for (const step of [null, `state = 'unknown'`, `state = 'env_mismatch', preference_id = 'pref-1', env_check = 'unverified'`]) {
      if (step) await c.query(`UPDATE checkout_sessions SET ${step} WHERE id = $1`, [s]);
      const before = await snapshot();
      expect(await runDown(DOWN18)).toMatch(/sessões de Checkout Pro que chegaram \(ou podem ter chegado\)/);
      expect(await snapshot()).toEqual(before);
    }
    // cobrança ligada à sessão (e observação): recusa mesmo que todas as sessões fossem `failed`
    await c.query(`INSERT INTO payments (order_id, gateway, method, status, amount_cents, external_id, checkout_session_id, updated_at) VALUES ($1, 'mercadopago', 'pix', 'pending', 10000, '555', $2, now())`, [o, s]);
    await c.query(`INSERT INTO checkout_charge_observations (external_id, session_id, order_id, verdict, first_source, last_source) VALUES ('556', $1, $2, 'held_amount', 'job', 'job')`, [s, o]);
    const before = await snapshot();
    expect(await runDown(DOWN18)).toMatch(/observações de cobrança do Checkout Pro/);
    expect(await snapshot()).toEqual(before);
  }, 240_000);

  it("19 recusa com cobrança em disputa aberta — nada muda", async () => {
    await freshDb();
    const o = await newOrder();
    const s = await session(o);
    await c.query(`INSERT INTO checkout_charge_observations (external_id, session_id, order_id, verdict, first_source, last_source, dispute_open, dispute_kind) VALUES ('557', $1, $2, 'held_amount', 'job', 'job', true, 'in_mediation')`, [s, o]);
    const before = await snapshot();
    expect(before.guardValidated).toBe(1);
    expect(await runDown(DOWN19)).toMatch(/disputa aberta/);
    expect(await snapshot()).toEqual(before);
  }, 240_000);

  it("só sessões failed → 19, 18, 17 e 16 revertem; índice da R-37 volta ao original; cobrança direta segue; reaplica", async () => {
    await freshDb();
    const o = await newOrder();
    const s = await session(o);
    await c.query(`UPDATE checkout_sessions SET state = 'failed', failure_code = 'not_sent_refused' WHERE id = $1`, [s]);
    expect(await runDown(DOWN19)).toBeNull();
    expect(await snapshot()).toMatchObject({ migrations: ["20261016120000_checkout_pro_sessions", "20261017120000_checkout_pro_charges", "20261018120000_checkout_pro_observation_freshness"],
      guardValidated: 0, freshCol: 1, refundTrigger: 1 });
    expect(await runDown(DOWN18)).toBeNull();
    expect(await snapshot()).toMatchObject({ migrations: ["20261016120000_checkout_pro_sessions", "20261017120000_checkout_pro_charges"], obsTable: "checkout_charge_observations", freshCol: 0, refundTrigger: 0 });
    expect(await runDown(DOWN17)).toBeNull();
    const after17 = await snapshot();
    expect(after17).toMatchObject({ migrations: ["20261016120000_checkout_pro_sessions"], sessionsTable: "checkout_sessions", obsTable: null, chargeCol: 0 });
    expect(after17.liveIdx).not.toMatch(/checkout_session_id/);
    expect(after17.liveIdx).toMatch(/creation_status/);
    expect(await runDown(DOWN16)).toBeNull();
    expect(await snapshot()).toMatchObject({ migrations: [], sessionsTable: null, obsTable: null, chargeCol: 0 });
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_proc WHERE proname LIKE 'checkout_%' OR proname IN ('payment_blocked_by_checkout_session','payment_checkout_charge_guard','orders_block_fulfillment_checkout_charge','shipments_block_fulfillment_checkout_charge')`)).n).toBe(0);
    await c.query(`INSERT INTO payments (order_id, gateway, method, amount_cents, updated_at) VALUES ($1, 'mercadopago', 'pix', 10000, now())`, [o]);
    await c.end();
    deploy();                                                                       // reaplica 16, 17, 18 e 19
    c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
    expect(await snapshot()).toMatchObject({ migrations: ["20261016120000_checkout_pro_sessions", "20261017120000_checkout_pro_charges", "20261018120000_checkout_pro_observation_freshness", "20261019120000_checkout_pro_dispute_close_validated"],
      guardValidated: 1, sessionsTable: "checkout_sessions", obsTable: "checkout_charge_observations", chargeCol: 1, freshCol: 1, refundTrigger: 1 });
  }, 240_000);
});
