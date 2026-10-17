/**
 * R-38 — UPGRADE do legado e ROLLBACK fail-closed de 20261010120000_r38_financial_identity, num banco DESCARTÁVEL criado só
 * para este teste (nome termina em `_test`; removido no fim). Dados no formato ANTIGO (sem as colunas novas), inseridos
 * depois de reverter a migration, e então a migration é aplicada como em produção (`prisma migrate deploy`).
 * Regras provadas: nunca "todo failed vira unknown"; nunca confirmação externa inventada; proveniência preservada; ambíguo
 * volta a reservar quando cabe e, quando não cabe, fica em revisão; rollback recusa sem alteração parcial, inclusive com
 * escritor concorrente; IDs de recuperação preservados; sequência 10 → 09 → 08 → 07.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import path from "node:path";

type Row = Record<string, unknown>;
type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };

const base = new URL(process.env.DATABASE_URL!);
const tmpName = `${base.pathname.slice(1)}_r38rb${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const down = (name: string) => readFileSync(path.resolve(`docs/rollback/${name}.down.sql`), "utf8");
const DOWN_15 = down("20261015120000_r38_provider_status_confirmation");
const DOWN_14 = down("20261014120000_r38_refund_effects_guard");
const DOWN_13 = down("20261013120000_r38_refund_effects_obligation");
const DOWN_12 = down("20261012120000_r38_evidence_consistency");
const DOWN_11 = down("20261011120000_r38_review_guards");
const DOWN_10 = down("20261010120000_r38_financial_identity");
const DOWN_09 = down("20261009120000_payment_exception_guards");
const DOWN_08 = down("20261008120000_payment_exceptions");
const DOWN_07 = down("20261007120000_payment_creation_reconciliation");
// pacote financeiro (PACOTE_FINANCEIRO.md §12): as views da 20261028190000 leem a evidência do R-38 — o rollback delas vem antes do da 12
const DOWN_FIN = down("20261028190000_finance_net_revenue");
let c: PgClient;

const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
const one = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
/**
 * Espera as OUTRAS sessões saírem do banco temporário: o `end()` do cliente volta antes de o servidor apagar a sessão do
 * `pg_stat_activity` (no CI isso já deixou uma sessão encerrada na conta). Falha explícita se não drenar em 5 s — nunca
 * segue com uma sessão a mais.
 */
async function waitDrained(client: PgClient, filter = "") {
  for (let i = 0; i < 250; i++) {
    const [{ n }] = (await client.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()${filter}`)).rows as { n: number }[];
    if (n === 0) return;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error("as outras sessões do banco temporário não saíram em 5 s");
}
async function runDown(sql: string, client: PgClient = c) {
  try { await client.query(sql); return null; }
  catch (e) { await client.query("ROLLBACK"); return (e as Error).message; }
}
const applied15 = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261015120000_r38_provider_status_confirmation' AND rolled_back_at IS NULL`)).n === 1;
const applied14 = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261014120000_r38_refund_effects_guard' AND rolled_back_at IS NULL`)).n === 1;
const applied13 = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261013120000_r38_refund_effects_obligation' AND rolled_back_at IS NULL`)).n === 1;
const applied12 = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261012120000_r38_evidence_consistency' AND rolled_back_at IS NULL`)).n === 1;
const applied11 = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261011120000_r38_review_guards' AND rolled_back_at IS NULL`)).n === 1;
const applied10 = async () => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261010120000_r38_financial_identity' AND rolled_back_at IS NULL`)).n === 1;
const snapshot = async () => ({
  applied: await applied10(),
  cols: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE (table_name, column_name) IN (('orders','settled_payment_id'),('payment_refunds','effects_applied_at'),('payment_refunds','review_reason'),('payment_refunds','legacy_status'))`)).n,
  refunds: await c.query(`SELECT * FROM payment_refunds ORDER BY id`).then((r) => JSON.stringify(r.rows)),
  orders: await c.query(`SELECT * FROM orders ORDER BY id`).then((r) => JSON.stringify(r.rows)),
  exceptions: await c.query(`SELECT * FROM payment_exceptions ORDER BY id`).then((r) => JSON.stringify(r.rows)),
});
const newOrder = async (status = "paid") => (await one<{ id: string }>(`INSERT INTO orders (channel_id, customer_id, customer_snapshot, shipping_address, subtotal_cents, total_cents, status, updated_at)
  SELECT ch.id, cu.id, '{}'::jsonb, '{}'::jsonb, 10000, 10000, $1::"OrderStatus", now() FROM sales_channels ch, customers cu LIMIT 1 RETURNING id`, [status])).id;
let ext = 9_100_000_000;
/** `creation`: `failed` = cobrança tardia de tentativa encerrada (não é "viva"; o índice de tentativa viva permite a 2ª). */
const payment = async (orderId: string, status: string, creation = "created") => (await one<{ id: string }>(`INSERT INTO payments (order_id, gateway, method, status, amount_cents, external_id, creation_status, updated_at)
  VALUES ($1, 'mercadopago', 'pix', $2::"PaymentStatus", 10000, $3, $4, now()) RETURNING id`, [orderId, status, String(++ext), creation])).id;
let t0 = Date.parse("2026-09-20T12:00:00Z");
/** Linha do ledger no formato ANTIGO; `postAudit` = o id do estorno veio da resposta ao POST (auditoria `refund.<estado>`). */
async function refund(pay: string, order: string, status: string, cents: number, o: { failure?: string; provider?: string; code?: string; postAudit?: boolean; mode?: string } = {}) {
  const id = randomUUID();
  await c.query(`INSERT INTO payment_refunds (id, payment_id, order_id, amount_cents, status, mode, reason, idempotency_key, failure_code, provider_refund_id, last_reconcile_code, created_at, updated_at, completed_at)
    VALUES ($1,$2,$3,$4,$5,$6,'adjustment',$7,$8,$9,$10,$11,$11, CASE WHEN $5 = 'succeeded' THEN $11::timestamptz END)`,
    [id, pay, order, cents, status, o.mode ?? "gateway", `k-${id}`, o.failure ?? null, o.provider ?? null, o.code ?? null, new Date((t0 += 60_000))]);
  if (o.postAudit) await c.query(`INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, after) VALUES ('user', $1, 'order', $2, $3::jsonb)`,
    [`refund.${status}`, order, JSON.stringify({ refundId: id, providerRefundId: o.provider })]);
  return id;
}
const r = (id: string) => one<Row>(`SELECT status, failure_code, last_reconcile_code, review_reason, legacy_status, provider_refund_id, legacy_provider_refund_id, effects_applied_at FROM payment_refunds WHERE id = $1`, [id]);

const L: Record<string, string> = {};
beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  expect(await runDown(DOWN_15)).toBeNull();
  expect(await runDown(DOWN_14)).toBeNull();
  expect(await runDown(DOWN_13)).toBeNull();
  expect(await runDown(DOWN_FIN)).toBeNull();                         // pacote financeiro antes da 12 (§12)
  expect(await runDown(DOWN_12)).toBeNull();                          // estado anterior à R-38-identidade (formato antigo)
  expect(await runDown(DOWN_11)).toBeNull();
  expect(await runDown(DOWN_10)).toBeNull();
  await c.query(`INSERT INTO sales_channels (code, name) VALUES ('site', 'Site (teste)')`);
  await c.query(`INSERT INTO customers (email, name, updated_at) VALUES ('rb38@exemplo.com', 'Rollback R-38', now())`);

  // pedido 1: pago por UM pagamento, com histórico de estornos de todos os tipos (pago 100; ativos antigos: 10 + 10 + 30)
  L.o1 = await newOrder("paid"); L.p1 = await payment(L.o1, "partially_refunded");
  L.ambHttp = await refund(L.p1, L.o1, "failed", 3_000, { failure: "http_400" });                               // ambíguo
  L.provenNotSent = await refund(L.p1, L.o1, "failed", 2_000, { failure: "not_sent_refused" });                // provado
  L.provenById = await refund(L.p1, L.o1, "failed", 2_000, { failure: "provider_rejected", provider: "701", postAudit: true });   // provado pelo id do POST
  L.ambByValue = await refund(L.p1, L.o1, "failed", 2_000, { failure: "provider_rejected", provider: "702", code: "found_rejected" }); // recusa ALHEIA atribuída por valor
  L.okNoId = await refund(L.p1, L.o1, "succeeded", 1_000);                                                    // contrato antigo, sem id
  L.okByValue = await refund(L.p1, L.o1, "succeeded", 1_000, { provider: "703", code: "found_approved" });     // associado por valor
  L.okLater = await refund(L.p1, L.o1, "succeeded", 3_000, { provider: "704", postAudit: true });              // reutilizou o teto liberado
  L.ambAbsent = await refund(L.p1, L.o1, "failed", 2_000, { failure: "not_found_at_provider", code: "not_found_at_provider" }); // ausência
  L.manualCancelled = await refund(L.p1, L.o1, "failed", 500, { failure: "cancelled_by_operator", mode: "manual" });
  // pedido 2: `succeeded` total com EFEITOS incompletos (pagamento ainda aprovado)
  L.o2 = await newOrder("paid"); L.p2 = await payment(L.o2, "approved");
  L.okNoEffects = await refund(L.p2, L.o2, "succeeded", 10_000, { provider: "705", postAudit: true });
  // pedido 3: dois aprovados (identidade ambígua) · pedido 4: aguardando pagamento
  L.o3 = await newOrder("paid"); L.p3a = await payment(L.o3, "approved"); L.p3b = await payment(L.o3, "approved", "failed");
  L.o4 = await newOrder("awaiting_payment"); await payment(L.o4, "pending");
  // pedido 5 (2ª revisão, item 3): estorno TOTAL concluído, pagamento já `refunded`, mas o PEDIDO ainda pago — a 20261010 marcava
  // a obrigação como cumprida só olhando o pagamento
  L.o5 = await newOrder("paid"); L.p5 = await payment(L.o5, "refunded");
  await c.query(`INSERT INTO payment_transactions (payment_id, kind, status_before, status_after) VALUES ($1, 'webhook', 'pending', 'approved'), ($1, 'refund', 'approved', 'refunded')`, [L.p5]);
  L.okPaymentOnly = await refund(L.p5, L.o5, "succeeded", 10_000, { provider: "707", postAudit: true });
  // pedido 6 (2ª revisão, item 4): `processing` associado POR VALOR a uma operação externa independente (id 706)
  L.o6 = await newOrder("paid"); L.p6 = await payment(L.o6, "approved");
  L.procByValue = await refund(L.p6, L.o6, "processing", 4_000, { provider: "706", code: "found_in_process" });
  // pedido 7 (3ª revisão, item 2): associação antiga por valor cujo marcador `found_in_process` foi SOBRESCRITO por uma
  // consulta posterior (`query_http_503`) — a 20261010/11 não a reconheciam; a 20261012 decide pela proveniência durável
  L.o7 = await newOrder("paid"); L.p7 = await payment(L.o7, "approved");
  L.procOverwritten = await refund(L.p7, L.o7, "processing", 3_000, { provider: "808", code: "query_http_503" });
  expect(deploy()).toMatch(/successfully applied/i);                  // UPGRADE como em produção
}, 240_000);
afterAll(async () => {
  await c?.end();
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`);
  for (const r of [`r38app_${process.pid}`, `r38op_${process.pid}`]) await a.query(`DROP ROLE IF EXISTS ${r}`);
  await a.end();
});

describe("5 — upgrade do legado: conservador, com proveniência", () => {
  it("failed AMBÍGUO (status HTTP, recusa atribuída por valor) volta a reservar como unknown + revisão; status e códigos antigos preservados", async () => {
    for (const id of [L.ambHttp, L.ambByValue]) {
      expect(await r(id)).toMatchObject({ status: "unknown", legacy_status: "failed", review_reason: "legacy_ambiguous_failed", last_reconcile_code: "legacy_reclassified" });
    }
    expect(await r(L.ambHttp)).toMatchObject({ failure_code: "http_400" });
    // 2ª revisão (item 4): o id 702 foi atribuído POR VALOR — preservado como evidência, nunca como identidade
    expect(await r(L.ambByValue)).toMatchObject({ failure_code: "provider_rejected", provider_refund_id: null, legacy_provider_refund_id: "702" });
    const ev = await one<{ before: Row; after: Row }>(`SELECT before, after FROM audit_logs WHERE action = 'refund.legacy_reclassified' AND after->>'refundId' = $1`, [L.ambHttp]);
    expect(ev.before).toMatchObject({ status: "failed", failureCode: "http_400" });
    expect(ev.after).toMatchObject({ status: "unknown", reviewReason: "legacy_ambiguous_failed" });
  });
  it("failed COMPROVADO (nem saiu · recusa do próprio estorno pelo id do POST · cancelamento manual) fica como está", async () => {
    for (const id of [L.provenNotSent, L.provenById, L.manualCancelled]) expect(await r(id)).toMatchObject({ status: "failed", legacy_status: null, review_reason: null });
  });
  it("ambíguo que NÃO cabe mais no teto (o valor liberado foi reutilizado): continua failed, em revisão prioritária — nada forçado", async () => {
    expect(await r(L.ambAbsent)).toMatchObject({ status: "failed", legacy_status: "failed", review_reason: "legacy_ambiguous_failed_overcommitted" });
    const [{ s }] = (await c.query(`SELECT COALESCE(SUM(amount_cents),0)::int AS s FROM payment_refunds WHERE payment_id = $1 AND status IN ('processing','succeeded','manual_pending','unknown')`, [L.p1])).rows as { s: number }[];
    expect(s).toBeLessThanOrEqual(10_000);                            // o teto do banco nunca é violado pela migration
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'refund.legacy_review_required' AND after->>'refundId' = $1`, [L.ambAbsent])).n).toBe(1);
  });
  it("succeeded sem id do gateway e associação antiga por valor: status mantido (já reservam) + revisão; nenhuma confirmação inventada", async () => {
    expect(await r(L.okNoId)).toMatchObject({ status: "succeeded", review_reason: "legacy_succeeded_without_provider_id", provider_refund_id: null });
    expect(await r(L.okByValue)).toMatchObject({ status: "succeeded", review_reason: "legacy_value_association", provider_refund_id: null, legacy_provider_refund_id: "703" });
    expect(await r(L.procByValue)).toMatchObject({ status: "processing", review_reason: "legacy_value_association", provider_refund_id: null, legacy_provider_refund_id: "706" });
    expect(await r(L.provenById)).toMatchObject({ provider_refund_id: "701", legacy_provider_refund_id: null });     // id do POST continua identidade
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'refund.legacy_identity_demoted' AND after->>'refundId' = ANY($1)`, [[L.ambByValue, L.okByValue, L.procByValue]])).n).toBe(3);
    expect(await r(L.okLater)).toMatchObject({ status: "succeeded", review_reason: null });
  });
  it("succeeded com efeitos INCOMPLETOS vira obrigação pendente (o job completa); coerentes ficam cumpridos", async () => {
    expect((await r(L.okNoEffects)).effects_applied_at).toBeNull();
    // 2ª revisão (item 3): pagamento coerente, mas PEDIDO ainda pago ⇒ a 20261011 reabre o que a 20261010 marcou como cumprido
    expect((await r(L.okPaymentOnly)).effects_applied_at).toBeNull();
    expect((await one<{ a: Row }>(`SELECT after AS a FROM audit_logs WHERE action = 'refund.effects_reopened' AND after->>'refundId' = $1`, [L.okPaymentOnly])).a).toMatchObject({ reason: "order_status" });
    for (const id of [L.okNoId, L.okByValue, L.okLater]) expect((await r(id)).effects_applied_at).not.toBeNull();
  });
  it("identidade do pagamento que liquidou: só quando inequívoca", async () => {
    const s = async (o: string) => (await one<{ s: string | null }>(`SELECT settled_payment_id AS s FROM orders WHERE id = $1`, [o])).s;
    expect(await s(L.o1)).toBe(L.p1);
    expect(await s(L.o2)).toBe(L.p2);
    expect(await s(L.o3)).toBeNull();                                  // dois aprovados: nada escolhido por data
    expect(await s(L.o4)).toBeNull();
  });
  it("exceções passam a ser únicas por cobrança externa (duas adicionais distintas cabem; a mesma não duplica)", async () => {
    await c.query(`INSERT INTO payment_exceptions (order_id, payment_id, kind, detail) VALUES ($1,$2,'unmatched_provider_payment','{"externalId":"801"}'), ($1,$2,'unmatched_provider_payment','{"externalId":"802"}')`, [L.o3, L.p3a]);
    await expect(c.query(`INSERT INTO payment_exceptions (order_id, payment_id, kind, detail) VALUES ($1,$2,'unmatched_provider_payment','{"externalId":"801"}')`, [L.o3, L.p3a])).rejects.toThrow(/payment_exceptions_payment_kind_charge_uq/);
  });
});

describe("2 (3ª revisão) — proveniência durável do id do estorno", () => {
  it("upgrade direto de banco antigo: id associado por valor com marcador SOBRESCRITO (`query_http_503`) é rebaixado a evidência; id do POST segue identidade com origem gravada", async () => {
    expect(await one<Row>(`SELECT provider_refund_id, legacy_provider_refund_id, provider_refund_id_source, review_reason, status FROM payment_refunds WHERE id = $1`, [L.procOverwritten]))
      .toMatchObject({ provider_refund_id: null, legacy_provider_refund_id: "808", provider_refund_id_source: null, review_reason: "legacy_value_association", status: "processing" });
    expect(await one<Row>(`SELECT provider_refund_id, provider_refund_id_source FROM payment_refunds WHERE id = $1`, [L.provenById])).toMatchObject({ provider_refund_id: "701", provider_refund_id_source: "post_response" });
    const ev = await one<{ before: Row; after: Row }>(`SELECT before, after FROM audit_logs WHERE action = 'refund.legacy_identity_demoted' AND after->>'refundId' = $1`, [L.procOverwritten]);
    expect(ev.before).toMatchObject({ providerRefundId: "808", lastReconcileCode: "query_http_503" });
    expect(ev.after).toMatchObject({ evidence: "808", migration: "20261012120000_r38_evidence_consistency" });
    await expect(c.query(`UPDATE payment_refunds SET provider_refund_id = '999' WHERE id = $1`, [L.procOverwritten])).rejects.toThrow(/payment_refunds_provider_id_proven/);
  });
});

describe("4ª revisão — upgrade da 20261013 sobre dado histórico", () => {
  it("pagamento ESTORNADO com pedido ainda pago (queda antiga): obrigação durável reaberta e auditada; pedidos coerentes não são tocados", async () => {
    expect(await applied13()).toBe(true);
    const due = async (p: string) => (await one<{ d: Date | null }>(`SELECT refund_effects_due_at AS d FROM payments WHERE id = $1`, [p])).d;
    expect(await due(L.p5)).not.toBeNull();
    for (const p of [L.p1, L.p2, L.p3a, L.p6, L.p7]) expect(await due(p)).toBeNull();
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'payment.refund_effects_reopened' AND entity_id = $1 AND after->>'migration' = '20261013120000_r38_refund_effects_obligation'`, [L.p5])).n).toBe(1);
    // p5: estornado pelo agregado com estorno de id COMPROVADO cobrindo o total ⇒ saída confirmada = pago (não entra em revisão)
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'payment.refunded_out_unconfirmed'`)).n).toBe(0);
    // saída confirmada do legado p1: id comprovado (R$ 30) + MAIOR entre sem id comprovado (2×R$ 10) e observados (nenhum)
    expect((await one<{ o: number }>(`SELECT payment_refunded_out($1) AS o`, [L.p1])).o).toBe(5_000);
  });
});

describe("10 — compatibilidade de rollout/rollback (troca COORDENADA, nunca só a imagem)", () => {
  it("o código ANTERIOR contra o schema novo falha ao abrir exceção (alvo `ON CONFLICT (payment_id, kind)` não existe mais)", async () => {
    // a mesma instrução que `openPaymentException` executava antes da 20261010 — prova que voltar só a imagem NÃO é seguro
    await expect(c.query(`INSERT INTO payment_exceptions (order_id, payment_id, kind, detail) VALUES ($1, $2, 'unmatched_provider_payment', '{"externalId":"990"}'::jsonb)
      ON CONFLICT (payment_id, kind) DO NOTHING RETURNING id`, [L.o3, L.p3a])).rejects.toThrow(/no unique or exclusion constraint matching the ON CONFLICT specification/);
    // e o código NOVO contra o schema anterior também falharia (alvo de expressão inexistente): a troca é coordenada, com
    // manutenção + drenagem (procedimento em docs/08-historico/HANDOFF_26C.md §R-38 "Rollout e rollback coordenados")
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM payment_exceptions WHERE detail->>'externalId' = '990'`)).n).toBe(0);
  });
});

describe("9 — rollback fail-closed", () => {
  it("recusa com operação externa não resolvida, efeito pendente, revisão, exceções múltiplas ou dois aprovados — banco inalterado", async () => {
    expect(await runDown(DOWN_FIN)).toBeNull();                       // o upgrade reaplicou o pacote financeiro: sai antes da 12 (§12)
    const before = await snapshot();
    // (6ª revisão) a 15 recusa com obrigação pendente; a 14 exige a 15 revertida antes
    expect(await runDown(DOWN_15)).toMatch(/obrigação de efeitos de estorno\/contestação pendente ou retida/);
    expect(await runDown(DOWN_14)).toMatch(/reverta antes a migration 20261015120000_r38_provider_status_confirmation/);
    expect(await snapshot()).toEqual(before);
    await c.query(`INSERT INTO payment_provider_confirmations (payment_id, external_id, status, amount_cents, via) SELECT id, external_id, 'refunded', amount_cents, 'poll_query' FROM payments WHERE id = $1`, [L.p5]);
    await c.query(`UPDATE payments SET refund_effects_due_at = NULL, refund_effects_hold = NULL`);
    expect(await runDown(DOWN_15)).toMatch(/confirmações reais do gateway gravadas/);
    await c.query(`DELETE FROM payment_provider_confirmations`);
    expect(await runDown(DOWN_15)).toBeNull();
    expect(await applied15()).toBe(false);
    await c.query(`UPDATE payments SET refund_effects_due_at = now() WHERE id = $1`, [L.p5]);
    // (5ª revisão) a 14 recusa com obrigação pendente; a 13 exige a 14 revertida antes
    expect(await runDown(DOWN_14)).toMatch(/obrigação de efeitos de estorno\/contestação pendente ou retida/);
    expect(await runDown(DOWN_13)).toMatch(/reverta antes a migration 20261014120000_r38_refund_effects_guard/);
    expect(await snapshot()).toEqual(before);
    await c.query(`UPDATE payments SET refund_effects_due_at = NULL, refund_effects_hold = NULL`);
    expect(await runDown(DOWN_14)).toBeNull();
    expect(await applied14()).toBe(false);
    await c.query(`UPDATE payments SET refund_effects_due_at = now() WHERE id = $1`, [L.p5]);
    // (4ª revisão) a 20261013 reabriu a obrigação do pedido 5 (pagamento estornado, pedido pago): a 13 recusa; a 12 exige a 13
    expect(await runDown(DOWN_13)).toMatch(/efeitos de estorno\/contestação pendentes/);
    expect(await runDown(DOWN_12)).toMatch(/reverta antes a migration 20261013120000_r38_refund_effects_obligation/);
    expect(await snapshot()).toEqual(before);
    await c.query(`UPDATE payments SET refund_effects_due_at = NULL`);
    // estorno sem id comprovado (p1: 2×R$ 10) + estorno observado no gateway que pode ser o mesmo: a regra anterior somaria
    await c.query(`INSERT INTO provider_refund_observations (payment_id, provider_refund_id, amount_cents, status, source) VALUES ($1, 'obs-13', 2000, 'approved', 'test')`, [L.p1]);
    expect(await runDown(DOWN_13)).toMatch(/seria contada em dobro/);
    expect(await applied13()).toBe(true);
    await c.query(`DELETE FROM provider_refund_observations WHERE provider_refund_id = 'obs-13'`);
    expect(await runDown(DOWN_13)).toBeNull();
    expect(await applied13()).toBe(false);
    expect(await snapshot()).toEqual(before);
    expect(await runDown(DOWN_12)).toMatch(/rollback recusado: esta migration rebaixou ids/);
    expect(await runDown(DOWN_11)).toMatch(/reverta antes a migration 20261012120000_r38_evidence_consistency/);
    expect(await snapshot()).toEqual(before);
    await c.query(`DELETE FROM audit_logs WHERE action = 'refund.legacy_identity_demoted' AND after->>'migration' = '20261012120000_r38_evidence_consistency'`);
    expect(await runDown(DOWN_12)).toBeNull();
    expect(await applied12()).toBe(false);
    const mid = await snapshot();                                       // a partir daqui, nada mais pode mudar nas recusas
    expect(await runDown(DOWN_11)).toMatch(/rollback recusado: há ids históricos rebaixados/);
    expect(await runDown(DOWN_10)).toMatch(/reverta antes a migration 20261011120000_r38_review_guards/);   // sequência
    expect(await runDown(DOWN_09)).toMatch(/reverta antes a migration 20261010120000_r38_financial_identity/);
    expect(await snapshot()).toEqual(mid);
    // resolve um bloqueio por vez (banco descartável): cada guarda seguinte continua recusando sem alteração parcial
    await c.query(`UPDATE payment_refunds SET legacy_provider_refund_id = NULL`);
    expect(await runDown(DOWN_11)).toMatch(/efeitos pendentes/);
    await c.query(`UPDATE payment_refunds SET effects_applied_at = now() WHERE status = 'succeeded'`);
    expect(await runDown(DOWN_11)).toBeNull();
    expect(await applied11()).toBe(false);
    expect(await runDown(DOWN_10)).toMatch(/rollback recusado: há estornos sem resultado final/);
    await c.query(`UPDATE payment_refunds SET status = 'failed' WHERE status IN ('unknown','processing')`);
    expect(await runDown(DOWN_10)).toMatch(/revisão operacional/);
    await c.query(`UPDATE payment_refunds SET review_reason = NULL, legacy_status = NULL`);
    expect(await runDown(DOWN_10)).toMatch(/mais de uma exceção/);
    await c.query(`DELETE FROM payment_exceptions`);
    expect(await runDown(DOWN_10)).toMatch(/mais de um pagamento aprovado/);
    await c.query(`UPDATE payments SET status = 'refunded' WHERE id = $1`, [L.p3b]);
    expect(await snapshot()).toMatchObject({ applied: true, cols: 4 });
  });

  it("DRENAGEM: com outra sessão conectada (aplicação/webhook/job possíveis) TODOS os scripts da sequência recusam — nada parcial", async () => {
    const w = new pg.Client({ connectionString: tmpUrl }); await w.connect();
    try {
      const before = await snapshot();
      for (const sql of [DOWN_15, DOWN_14, DOWN_13, DOWN_12, DOWN_11, DOWN_10, DOWN_09, DOWN_08, DOWN_07]) expect(await runDown(sql)).toMatch(/outras sessões conectadas/);
      expect(await snapshot()).toEqual(before);
      // escritor com transação ABERTA: idem (a verificação nunca roda com dado que ainda pode mudar)
      await w.query("BEGIN"); await w.query(`UPDATE payment_refunds SET status = 'unknown' WHERE id = $1`, [L.ambHttp]);
      expect(await runDown(DOWN_10)).toMatch(/outras sessões conectadas/);
      await w.query("ROLLBACK");
      expect(await snapshot()).toEqual(before);
    } finally { await w.end(); }
    await waitDrained(c, ` AND backend_type = 'client backend'`);      // a sessão encerrada some do pg_stat_activity
  });

  it("(3ª revisão, item 5) ROLES distintas: operador com DDL e SEM pg_read_all_stats + conexão da APLICAÇÃO (ociosa e com transação aberta) ⇒ todos recusam antes de qualquer mudança", async () => {
    const owner = decodeURIComponent(base.username);
    const app = `r38app_${process.pid}`; const op = `r38op_${process.pid}`;
    for (const r of [app, op]) await c.query(`DROP ROLE IF EXISTS ${r}`);
    await c.query(`CREATE ROLE ${app} LOGIN PASSWORD 'app-ficticia'`);
    await c.query(`CREATE ROLE ${op} LOGIN PASSWORD 'op-ficticia'`);
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${app}`);
    await c.query(`GRANT "${owner}" TO ${op}`);                           // DDL nas tabelas (dono); NÃO é membro da role da aplicação
    expect((await one<{ s: boolean }>(`SELECT pg_has_role('${op}', 'pg_read_all_stats', 'USAGE') AS s`)).s).toBe(false);
    const before = await snapshot();
    const as = (role: string, pass: string) => new pg.Client({ connectionString: Object.assign(new URL(tmpUrl), { username: role, password: pass }).href });
    await c.end();                                                       // só operador e aplicação no banco
    const a = as(app, "app-ficticia"); const o = as(op, "op-ficticia");
    await a.connect(); await o.connect();
    try {
      // o defeito, isolado: a guarda ANTIGA (só backend_type = 'client backend') não enxerga a sessão da aplicação; a NOVA
      // enxerga. Medido PELO PID da aplicação: não depende de a sessão encerrada de `c` ainda aparecer (o `end()` volta antes
      // de o servidor apagá-la) nem de outro processo no banco.
      const appPid = (await a.query("SELECT pg_backend_pid() AS pid")).rows[0]!.pid as number;
      const vis = (await o.query(`SELECT (backend_type = 'client backend') IS TRUE AS old, (backend_type = 'client backend' OR backend_type IS NULL) AS now
        FROM pg_stat_activity WHERE datname = current_database() AND pid = $1`, [appPid])).rows[0] as { old: boolean; now: boolean };
      expect(vis).toEqual({ old: false, now: true });
      for (const sql of [DOWN_15, DOWN_14, DOWN_13, DOWN_12, DOWN_11, DOWN_10, DOWN_09, DOWN_08, DOWN_07]) expect(await runDown(sql, o)).toMatch(/outras sessões conectadas/);   // ociosa
      await a.query("BEGIN"); await a.query(`UPDATE orders SET updated_at = updated_at WHERE id = (SELECT id FROM orders LIMIT 1)`);
      for (const sql of [DOWN_15, DOWN_14, DOWN_13, DOWN_12, DOWN_10]) expect(await runDown(sql, o)).toMatch(/outras sessões conectadas/);                      // transação aberta
      await a.query("ROLLBACK");
    } finally { await a.end(); }
    try {
      await waitDrained(o);                                              // a sessão encerrada some da visão do operador
      // controle positivo: sem a aplicação, o operador passa a drenagem e para na PRÓXIMA guarda (sequência) — nada aplicado
      expect(await runDown(DOWN_09, o)).toMatch(/reverta antes a migration 20261010/);
    } finally { await o.end(); }
    c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
    expect(await snapshot()).toEqual(before);
    await c.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${app}`);
  });

  it("sem dependência: reverte, PRESERVA as identidades e a reaplicação as restaura exatamente", async () => {
    expect(await runDown(DOWN_10)).toBeNull();
    expect(await snapshot()).toMatchObject({ applied: false, cols: 0 });
    expect((await one<{ s: string }>(`SELECT settled_payment_id AS s FROM r38_rollback_preserved_settlement WHERE order_id = $1`, [L.o1])).s).toBe(L.p1);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM payment_refunds WHERE provider_refund_id IS NOT NULL`)).n).toBeGreaterThan(0);   // ids de recuperação intactos
    expect(deploy()).toMatch(/successfully applied/i);
    expect(await applied11()).toBe(true); expect(await applied12()).toBe(true); expect(await applied13()).toBe(true); expect(await applied14()).toBe(true); expect(await applied15()).toBe(true);
    expect((await one<{ s: string | null }>(`SELECT settled_payment_id AS s FROM orders WHERE id = $1`, [L.o1])).s).toBe(L.p1);
    expect((await one<{ t: string | null }>(`SELECT to_regclass('public.r38_rollback_preserved_settlement')::text AS t`)).t).toBeNull();
  });

  it("sequência 15 → 14 → 13 → (pacote financeiro) → 12 → 11 → 10 → 09 → 08 → 07 com dados representáveis: cada passo reverte; depois tudo reaplica", async () => {
    await c.query(`UPDATE orders SET settled_payment_id = NULL`);
    for (const t of ["provider_refund_observations", "payment_refunds", "payment_exceptions", "payment_transactions", "payments"]) await c.query(`DELETE FROM ${t}`);
    await c.query(`DELETE FROM audit_logs WHERE action = 'refund.legacy_identity_demoted'`);
    expect(await runDown(DOWN_08)).toMatch(/reverta antes a migration 20261009/);
    expect(await runDown(DOWN_14)).toMatch(/reverta antes a migration 20261015/);
    expect(await runDown(DOWN_13)).toMatch(/reverta antes a migration 20261014/);
    expect(await runDown(DOWN_12)).toMatch(/reverta antes a migration 20261013/);
    expect(await runDown(DOWN_15)).toBeNull();
    expect(await runDown(DOWN_14)).toBeNull();
    expect(await runDown(DOWN_13)).toBeNull();
    // PACOTE_FINANCEIRO §12: a 12 recusa enquanto as views da 20261028190000 (que leem a evidência do R-38) estiverem aplicadas
    expect(await runDown(DOWN_12)).toMatch(/reverta antes a migration 20261028190000_finance_net_revenue/);
    expect(await runDown(DOWN_FIN)).toBeNull();
    expect(await runDown(DOWN_12)).toBeNull();
    expect(await runDown(DOWN_11)).toBeNull();
    expect(await runDown(DOWN_10)).toBeNull();
    expect(await runDown(DOWN_09)).toBeNull();
    expect(await runDown(DOWN_08)).toBeNull();
    expect(await runDown(DOWN_07)).toBeNull();
    expect(deploy()).toMatch(/successfully applied/i);
    expect(await applied10()).toBe(true); expect(await applied11()).toBe(true); expect(await applied12()).toBe(true); expect(await applied13()).toBe(true); expect(await applied14()).toBe(true); expect(await applied15()).toBe(true);
  });

  it("(3ª revisão, item 2) linha que JÁ passou pelas 20261010/11 com marcador sobrescrito: a 20261012 a rebaixa na reaplicação; a do POST mantém a identidade", async () => {
    expect(await runDown(DOWN_15)).toBeNull();
    expect(await runDown(DOWN_14)).toBeNull();
    expect(await runDown(DOWN_13)).toBeNull();
    expect(await runDown(DOWN_FIN)).toBeNull();                        // pacote financeiro antes da 12 (§12)
    expect(await runDown(DOWN_12)).toBeNull();                         // banco no estado "10/11 aplicadas" (sem a 12)
    const o = await newOrder("paid"); const p = await payment(o, "approved");
    const done = await refund(p, o, "processing", 2_000, { provider: "909", code: "not_listed_by_id" });   // sem prova de POST
    const post = await refund(p, o, "processing", 1_000, { provider: "910", code: "amount_mismatch", postAudit: true });
    expect(deploy()).toMatch(/successfully applied/i);
    expect(await one<Row>(`SELECT provider_refund_id, legacy_provider_refund_id, review_reason FROM payment_refunds WHERE id = $1`, [done]))
      .toMatchObject({ provider_refund_id: null, legacy_provider_refund_id: "909", review_reason: "legacy_value_association" });
    expect(await one<Row>(`SELECT provider_refund_id, provider_refund_id_source FROM payment_refunds WHERE id = $1`, [post])).toMatchObject({ provider_refund_id: "910", provider_refund_id_source: "post_response" });
  });
});
