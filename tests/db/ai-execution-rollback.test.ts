/**
 * Infinity AI — AI-05: ROLLBACK de schema da execução (20261027120000) num banco DESCARTÁVEL (`…_test`, removido no fim).
 * O rollback preferido é o FUNCIONAL (flags); o de schema só vale sem nenhuma execução. Prova: recusa com o interruptor
 * ligado, com evidência de execução e com efeito comercial marcado pela IA — sempre sem alteração parcial; no estado
 * limpo reverte e preserva auditoria, produtos e consumo; reaplicar funciona.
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
const tmpName = `${base.pathname.slice(1)}_aiexrb${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const DOWN = readFileSync(path.resolve("docs/rollback/20261027120000_ai_proposal_execution.down.sql"), "utf8");
const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
let c: PgClient; let userId = ""; let proposalId = "";
const one = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
const runDown = async () => { try { await c.query(DOWN); return null; } catch (e) { await c.query("ROLLBACK").catch(() => undefined); return (e as Error).message; } };
const state = async () => ({
  epochCol: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'ai_proposals' AND column_name = 'epoch'`)).n,
  productCol: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'products' AND column_name = 'source_proposal_id'`)).n,
  perms: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM permissions WHERE code LIKE 'ai.execute.%'`)).n,
  settings: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM settings WHERE key IN ('ai.actions.enabled', 'ai.actions.paused')`)).n,
  migration: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261027120000_ai_proposal_execution'`)).n,
  proposals: JSON.stringify((await c.query(`SELECT id, status, close_reason FROM ai_proposals ORDER BY id`)).rows),
  audit: JSON.stringify((await c.query(`SELECT id, action FROM audit_logs ORDER BY id`)).rows),
  products: JSON.stringify((await c.query(`SELECT id, sku FROM products ORDER BY id`)).rows),
});

beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  userId = (await one<{ id: string }>(`INSERT INTO users (email, password_hash, name, updated_at) VALUES ('rb.exec@teste.local', 'x', 'RB', now()) RETURNING id`)).id;
  await c.query(`INSERT INTO audit_logs (actor_type, action, entity_type) VALUES ('user', 'ai.proposal.prepared', 'ai_proposal')`);
  await c.query(`INSERT INTO products (sku, name, slug, updated_at) VALUES ('RB-PROD', 'Produto comum', 'rb-prod', now())`);
  proposalId = (await one<{ id: string }>(`INSERT INTO ai_proposals (user_id, request_key, tool, tool_version, status, targets, params, preview, observed, blockers, warnings, fingerprint, perms_fingerprint, created_at, expires_at, closed_at, close_reason)
    VALUES ($1, gen_random_uuid(), 'rascunho_produto', 1, 'cancelled', '[]', '{}', '{}', '{}', '[]', '[]', repeat('a', 64), 'x', now() - interval '1 hour', now() - interval '30 minutes', now(), 'user') RETURNING id`, [userId])).id;
}, 240_000);
afterAll(async () => {
  await c?.end().catch(() => undefined);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}" WITH (FORCE)`); await a.end();
});

describe("rollback de 20261027120000_ai_proposal_execution", () => {
  it("RECUSA com a execução ainda ligada — nada muda", async () => {
    const before = await state();
    expect(await runDown()).toMatch(/desligue a execução/);
    expect(await state()).toEqual(before);
  });

  it("RECUSA com evidência de execução (proposta executada) — nada muda, a evidência fica", async () => {
    await c.query(`UPDATE settings SET value = 'false'::jsonb WHERE key = 'ai.actions.enabled'`);
    await c.query(`UPDATE ai_proposals SET status = 'succeeded', close_reason = 'executed', executed_at = now(), confirmed_at = now(), confirmed_by = $2, result = '{"effect":{}}' WHERE id = $1`, [proposalId, userId]);
    const before = await state();
    expect(await runDown()).toMatch(/evidência de execução/);
    expect(await state()).toEqual(before);
    await c.query(`UPDATE ai_proposals SET status = 'cancelled', close_reason = 'user', executed_at = NULL, result = NULL WHERE id = $1`, [proposalId]);
  });

  it("RECUSA com efeito comercial marcado pela IA (produto com source_proposal_id) — nada muda", async () => {
    await c.query(`UPDATE products SET source_proposal_id = $1 WHERE sku = 'RB-PROD'`, [proposalId]);
    const before = await state();
    expect(await runDown()).toMatch(/efeito comercial/);
    expect(await state()).toEqual(before);
    await c.query(`UPDATE products SET source_proposal_id = NULL WHERE sku = 'RB-PROD'`);
  });

  it("estado limpo ⇒ reverte o schema; auditoria, produtos e propostas sem efeito preservados; reaplicar funciona", async () => {
    const before = await state();
    expect(await runDown()).toBeNull();
    const after = await state();
    expect(after).toMatchObject({ epochCol: 0, productCol: 0, perms: 0, settings: 0, migration: 0 });
    expect([after.audit, after.products, after.proposals]).toEqual([before.audit, before.products, before.proposals]);
    await expect(c.query(`UPDATE ai_proposals SET status = 'executing' WHERE id = $1`, [proposalId])).rejects.toThrow();        // CHECK do Bloco 1 de volta
    deploy();
    expect(await state()).toMatchObject({ epochCol: 1, productCol: 1, perms: 6, settings: 2, migration: 1 });
  });
});

// Integração com a main: ordem reversa EXPLÍCITA nos rollbacks mais antigos da IA (27 → 26 → 25 → 24 → 23)
describe("rollbacks 20261024 e 20261023 recusam fora de ordem", () => {
  const run = async (file: string) => { try { await c.query(readFileSync(path.resolve(`docs/rollback/${file}`), "utf8")); return null; } catch (e) { await c.query("ROLLBACK").catch(() => undefined); return (e as Error).message; } };
  const chat = async () => ({
    tables: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name IN ('ai_chat_requests', 'ai_conversations')`)).n,
    convCol: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'ai_chat_requests' AND column_name = 'conversation_id'`)).n,
    migrations: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name IN ('20261023120000_ai_chat', '20261024120000_ai_conversations')`)).n,
    perm: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM permissions WHERE code = 'ai.query'`)).n,
  });
  it("24 com a 25 aplicada e 23 com a 24 aplicada ⇒ recusam sem mudar nada", async () => {
    const before = await chat();
    expect(before).toEqual({ tables: 2, convCol: 1, migrations: 2, perm: 1 });
    expect(await run("20261024120000_ai_conversations.down.sql")).toMatch(/reverta primeiro 20261025120000_ai_proposals/);
    expect(await run("20261023120000_ai_chat.down.sql")).toMatch(/reverta primeiro 20261024120000_ai_conversations/);
    expect(await chat()).toEqual(before);
  });
});
