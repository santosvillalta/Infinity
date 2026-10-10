/**
 * Infinity AI — Bloco 1: ROLLBACK das propostas provado num banco DESCARTÁVEL (nome termina em `_test`; removido no fim),
 * no mesmo padrão do rollback R-37. Prova:
 *  - recusa sem alteração parcial: interruptor ainda ligado, ou proposta aguardando dentro da validade;
 *  - CORRIDA: um preparo em andamento (transação aberta inserindo uma proposta) enquanto o rollback roda — o rollback
 *    precisa esperar e então RECUSAR, nunca apagar a proposta recém-criada;
 *  - rollback permitido nas condições documentadas, preservando auditoria, consumo (ledger) e histórico do chat;
 *  - reaplicar a migration funciona.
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
const tmpName = `${base.pathname.slice(1)}_aiprb${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const DOWN = readFileSync(path.resolve("docs/rollback/20261025120000_ai_proposals.down.sql"), "utf8");
let c: PgClient;
const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
const one = async <T,>(cl: PgClient, sql: string, p: unknown[] = []) => (await cl.query(sql, p)).rows[0] as T;
async function runDown(cl: PgClient = c) {
  try { await cl.query(DOWN); return null; }
  catch (e) { await cl.query("ROLLBACK").catch(() => undefined); return (e as Error).message; }
}
const snapshot = async () => ({
  table: (await one<{ t: string | null }>(c, `SELECT to_regclass('public.ai_proposals')::text AS t`)).t,
  proposals: (await one<{ t: string | null }>(c, `SELECT to_regclass('public.ai_proposals')::text AS t`)).t ? JSON.stringify((await c.query(`SELECT id, status FROM ai_proposals ORDER BY id`)).rows) : null,
  perms: (await one<{ n: number }>(c, `SELECT count(*)::int AS n FROM permissions WHERE code LIKE 'ai.propose.%'`)).n,
  grants: (await one<{ n: number }>(c, `SELECT count(*)::int AS n FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.code LIKE 'ai.propose.%'`)).n,
  setting: (await one<{ n: number }>(c, `SELECT count(*)::int AS n FROM settings WHERE key = 'ai.proposals.enabled'`)).n,
  migration: (await one<{ n: number }>(c, `SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name LIKE '%_ai_proposals%'`)).n,
  audit: JSON.stringify((await c.query(`SELECT id, action FROM audit_logs ORDER BY id`)).rows),
  ledger: JSON.stringify((await c.query(`SELECT id, feature FROM ai_usage_reservations ORDER BY id`)).rows),
  chat: JSON.stringify((await c.query(`SELECT id, question FROM ai_chat_requests ORDER BY id`)).rows),
});
let userId = "";
const insertProposal = (cl: PgClient, status: string, expires: string) => cl.query(
  `INSERT INTO ai_proposals (user_id, request_key, tool, tool_version, status, targets, params, preview, observed, blockers, warnings, fingerprint, perms_fingerprint, created_at, expires_at, closed_at, close_reason)
   VALUES ($1, gen_random_uuid(), 'entrada_estoque', 1, $2, '[]', '{}', '{}', '{}', '[]', '[]', repeat('a', 64), 'x', now() - interval '1 hour', ${expires},
     CASE WHEN $2 = 'awaiting_confirmation' THEN NULL ELSE now() END, CASE WHEN $2 = 'awaiting_confirmation' THEN NULL ELSE 'user' END)`, [userId, status]);
const switchTo = (on: boolean) => c.query(`UPDATE settings SET value = $1::jsonb WHERE key = 'ai.proposals.enabled'`, [JSON.stringify(on)]);
/** AI-05: a sequência documentada reverte PRIMEIRO a execução (20261027120000); os rollbacks do Bloco 1 recusam sem isso */
const DOWN_EXEC = readFileSync(path.resolve("docs/rollback/20261027120000_ai_proposal_execution.down.sql"), "utf8");
async function downExecution() {
  await c.query(`UPDATE settings SET value = 'false'::jsonb WHERE key = 'ai.actions.enabled'`);
  try { await c.query(DOWN_EXEC); return null; } catch (e) { await c.query("ROLLBACK").catch(() => undefined); return (e as Error).message; }
}

beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  // o Bloco 1 só é revertido depois da execução: o script dele recusa enquanto 20261027120000 estiver aplicada
  expect(await runDown()).toMatch(/reverta primeiro 20261027120000/);
  expect(await downExecution()).toBeNull();
  userId = (await one<{ id: string }>(c, `INSERT INTO users (email, password_hash, name, updated_at) VALUES ('rb.ia@teste.local', 'x', 'RB', now()) RETURNING id`)).id;
  await c.query(`INSERT INTO roles (code, name) VALUES ('admin', 'admin') ON CONFLICT DO NOTHING`);
  await c.query(`INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = 'admin' AND p.code LIKE 'ai.propose.%' ON CONFLICT DO NOTHING`);
  await c.query(`INSERT INTO settings (key, value, type, "group", label, updated_at) VALUES ('ai.proposals.enabled', 'true', 'boolean', 'ai', 'x', now()) ON CONFLICT (key) DO NOTHING`);
  // evidências que o rollback NÃO pode apagar
  await c.query(`INSERT INTO audit_logs (actor_type, action, entity_type) VALUES ('user', 'ai.proposal.prepared', 'ai_proposal')`);
  await c.query(`INSERT INTO ai_usage_reservations (user_id, feature, request_ref) VALUES ($1, 'chat_plan', 'x')`, [userId]);
  await c.query(`INSERT INTO ai_chat_requests (user_id, request_key, status, question, perms_fingerprint, expires_at) VALUES ($1, gen_random_uuid(), 'answered', 'pergunta guardada', 'x', now() + interval '7 days')`, [userId]);
  await insertProposal(c, "cancelled", "now() - interval '30 minutes'");
}, 240_000);
afterAll(async () => {
  await c?.end().catch(() => undefined);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}" WITH (FORCE)`); await a.end();
});

describe("rollback de 20261025120000_ai_proposals", () => {
  it("RECUSA com o interruptor de propostas ainda LIGADO — nada muda", async () => {
    const before = await snapshot();
    expect(await runDown()).toMatch(/desligue a preparação/);
    expect(await snapshot()).toEqual(before);
  });

  it("RECUSA com proposta aguardando dentro da validade — nada muda", async () => {
    await switchTo(false);
    await insertProposal(c, "awaiting_confirmation", "now() + interval '10 minutes'");
    const before = await snapshot();
    expect(await runDown()).toMatch(/proposta aguardando dentro da validade/);
    expect(await snapshot()).toEqual(before);
    await c.query(`DELETE FROM ai_proposals WHERE status = 'awaiting_confirmation'`);
  });

  it("CORRIDA: preparo em andamento × rollback ⇒ o rollback espera e RECUSA; a proposta recém-criada continua existindo", async () => {
    await switchTo(false);
    const writer = new pg.Client({ connectionString: tmpUrl }); await writer.connect();
    const ops = new pg.Client({ connectionString: tmpUrl }); await ops.connect();
    try {
      await writer.query("BEGIN");                                             // preparo que começou ANTES do desligamento
      await insertProposal(writer, "awaiting_confirmation", "now() + interval '15 minutes'");
      const down = runDown(ops);                                               // operador roda o rollback agora
      await new Promise((ok) => setTimeout(ok, 1_500));                       // o rollback precisa estar ESPERANDO
      await writer.query("COMMIT");
      expect(await down).toMatch(/proposta aguardando dentro da validade/);
      expect((await one<{ n: number }>(c, `SELECT count(*)::int AS n FROM ai_proposals WHERE status = 'awaiting_confirmation'`)).n).toBe(1);
    } finally { await writer.end(); await ops.end(); }
    await c.query(`DELETE FROM ai_proposals WHERE status = 'awaiting_confirmation'`);
  });

  it("condições documentadas atendidas ⇒ reverte; auditoria, consumo e histórico preservados; reaplicar funciona", async () => {
    await switchTo(false);
    const before = await snapshot();
    expect(await runDown()).toBeNull();
    const after = await snapshot();
    expect(after).toMatchObject({ table: null, perms: 0, grants: 0, setting: 0, migration: 0 });
    expect([after.audit, after.ledger, after.chat]).toEqual([before.audit, before.ledger, before.chat]);
    deploy();                                                                   // reaplica (inclusive a execução, 20261027120000)
    expect(await downExecution()).toBeNull();                                   // estado do Bloco 1 para as próximas provas
    const again = await snapshot();
    expect(again).toMatchObject({ table: "ai_proposals", perms: 3, setting: 1, migration: before.migration });
    expect([again.audit, again.ledger, again.chat]).toEqual([before.audit, before.ledger, before.chat]);
  });
});

// Rollback ISOLADO de 20261026120000_ai_proposals_revoked (roda depois da reaplicação acima: tabela e as duas migrations de volta)
describe("rollback de 20261026120000_ai_proposals_revoked", () => {
  const DOWN_REVOKED = readFileSync(path.resolve("docs/rollback/20261026120000_ai_proposals_revoked.down.sql"), "utf8");
  const state = async () => ({
    check: (await one<{ d: string }>(c, `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'ai_proposals_close_reason_chk'`)).d,
    migration: (await one<{ n: number }>(c, `SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261026120000_ai_proposals_revoked'`)).n,
    rows: JSON.stringify((await c.query(`SELECT id, status, close_reason FROM ai_proposals ORDER BY id`)).rows),
  });
  const runRevokedDown = async () => { try { await c.query(DOWN_REVOKED); return null; } catch (e) { await c.query("ROLLBACK").catch(() => undefined); return (e as Error).message; } };

  it("RECUSA com proposta encerrada como `revoked` — nada muda (CHECK, registro e linhas intactos)", async () => {
    await c.query(`INSERT INTO ai_proposals (user_id, request_key, tool, tool_version, status, targets, params, preview, observed, blockers, warnings, fingerprint, perms_fingerprint, created_at, expires_at, closed_at, close_reason)
      VALUES ($1, gen_random_uuid(), 'entrada_estoque', 1, 'cancelled', '[]', '{}', '{}', '{}', '[]', '[]', repeat('b', 64), 'x', now() - interval '1 hour', now() - interval '30 minutes', now(), 'revoked')`, [userId]);
    const before = await state();
    expect(before.check).toMatch(/revoked/);
    expect(await runRevokedDown()).toMatch(/revoked/);
    expect(await state()).toEqual(before);
  });

  it("sem dados incompatíveis ⇒ reverte só o motivo `revoked` (CHECK antigo, registro removido); reaplicar funciona", async () => {
    await c.query(`DELETE FROM ai_proposals WHERE close_reason = 'revoked'`);
    expect(await runRevokedDown()).toBeNull();
    const after = await state();
    expect(after.check).not.toMatch(/revoked/);
    expect(after.migration).toBe(0);
    await expect(c.query(`INSERT INTO ai_proposals (user_id, request_key, tool, tool_version, status, targets, params, preview, observed, blockers, warnings, fingerprint, perms_fingerprint, created_at, expires_at, closed_at, close_reason)
      VALUES ($1, gen_random_uuid(), 'entrada_estoque', 1, 'cancelled', '[]', '{}', '{}', '{}', '[]', '[]', repeat('c', 64), 'x', now() - interval '1 hour', now() - interval '30 minutes', now(), 'revoked')`, [userId])).rejects.toThrow();   // CHECK antigo de volta
    deploy();
    const again = await state();
    expect(again.check).toMatch(/revoked/); expect(again.migration).toBe(1);
  });
});
