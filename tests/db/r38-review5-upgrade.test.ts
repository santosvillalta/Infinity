/**
 * R-38 — 5ª revisão, DADO HISTÓRICO + UPGRADE REAL. Banco DESCARTÁVEL (nome termina em `_test`; removido no fim). O estado é
 * construído NO SCHEMA ANTERIOR (rollback real de 20261014 e 20261013, depois SQL no formato que o código antigo deixava) e a
 * migração é aplicada como em produção (`prisma migrate deploy`); só então os SERVIÇOS reais (job `reconcile-refunds`) rodam.
 * Testar só depois da instalação não provaria o backfill.
 *   H1  — pago 100, estorno legado concluído 50 SEM id, a MESMA operação observada como aprovada 50, o agregado antigo marcou o
 *         pagamento como estornado, queda antes do pedido ⇒ RETIDO (sem prova): pedido, cancelamento e estoque intactos;
 *   H1P — controle positivo: estorno total COMPROVADO (id da resposta ao POST) com a mesma queda ⇒ converge normalmente;
 *   H2  — estorno total só no gateway, pagamento e PEDIDO estornados, estoque não devolvido (queda antes do movimento) ⇒ só o
 *         job o devolve, uma vez;
 *   H2OK — mesmo estado com o estoque já devolvido ⇒ nada muda;  H2S — mercadoria EXPEDIDA ⇒ nada volta ao vendável.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

type Row = Record<string, unknown>;
type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };
const base = new URL(process.env.DATABASE_URL!);
const tmpName = `${base.pathname.slice(1)}_r38up${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
process.env.DATABASE_URL = tmpUrl;                                    // os serviços (importados DEPOIS) usam o banco descartável
const down = (name: string) => { const f = path.resolve(`docs/rollback/${name}.down.sql`); return existsSync(f) ? readFileSync(f, "utf8") : null; };
const DOWN_15 = down("20261015120000_r38_provider_status_confirmation");
const DOWN_14 = down("20261014120000_r38_refund_effects_guard");
const DOWN_13 = down("20261013120000_r38_refund_effects_obligation")!;
const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });

let c: PgClient;
type Mods = {
  db: typeof import("@/lib/db").db;
  S: typeof import("./helpers/stage25");
  R: typeof import("@/modules/payments/refunds.service");
  O: typeof import("@/modules/orders/orders.service");
};
let M: Mods;
type Case = { orderId: string; paymentId: string; amount: number; sales: number; requestId?: string };
const H: Record<"H1" | "H1P" | "H2" | "H2OK" | "H2S", Case> = {} as never;
const later = (min: number) => new Date(Date.now() + min * 60_000);
const q = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
const movements = async (orderId: string, type: "sale" | "cancellation") => (await q<{ n: number }>(`SELECT count(*)::int AS n FROM inventory_movements m
  JOIN stock_reservations r ON r.id = m.reference_id AND m.reference_type = 'stock_reservation' WHERE r.order_id = $1 AND m.type = $2::"MovementType"`, [orderId, type])).n;
const ob = (paymentId: string) => q<{ due: boolean; hold: string | null }>(`SELECT refund_effects_due_at IS NOT NULL AS due, refund_effects_hold AS hold FROM payments WHERE id = $1`, [paymentId]);
const status = async (orderId: string) => (await q<{ s: string }>(`SELECT status::text AS s FROM orders WHERE id = $1`, [orderId])).s;
const audits = async (action: string, entityId: string) => (await q<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = $1 AND entity_id = $2`, [action, entityId])).n;

/** O que o código ANTERIOR à 20261013 deixava ao estornar um pagamento por inteiro pelo caminho de estorno. */
async function oldAggregateRefunded(paymentId: string) {
  await c.query(`UPDATE payments SET status = 'refunded', updated_at = now() WHERE id = $1`, [paymentId]);
  await c.query(`INSERT INTO payment_transactions (payment_id, kind, status_before, status_after) VALUES ($1, 'refund', 'approved', 'refunded')`, [paymentId]);
}
async function oldOrderRefunded(orderId: string, paymentId: string) {
  await c.query(`UPDATE orders SET status = 'refunded', updated_at = now() WHERE id = $1`, [orderId]);
  await c.query(`INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, before, after) VALUES ('system', 'order.status.refunded', 'order', $1, '{"status":"paid"}'::jsonb, $2::jsonb)`,
    [orderId, JSON.stringify({ status: "refunded", paymentStatus: "refunded", paymentId, source: "refund" })]);
}
const observe = (paymentId: string, id: string, cents: number) => c.query(`INSERT INTO provider_refund_observations (payment_id, provider_refund_id, amount_cents, status, source) VALUES ($1, $2, $3, 'approved', 'webhook')`, [paymentId, id, cents]);

beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  M = { db: (await import("@/lib/db")).db, S: await import("./helpers/stage25"), R: await import("@/modules/payments/refunds.service"), O: await import("@/modules/orders/orders.service") };
  const [{ name }] = await M.db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  expect(name).toBe(tmpName);                                                                     // trava: só o banco descartável
  await M.S.setupStore();
  const email = "historico.r38@exemplo.com"; const cid = await M.S.customer(email);
  const mk = async (state: "paid" | "shipped") => {
    const o = await M.S.orderFor(cid, email, state);
    const ord = await M.db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { settledPaymentId: true } });
    const p = await M.db.payment.findUniqueOrThrow({ where: { id: ord.settledPaymentId! } });
    return { orderId: o.orderId, paymentId: p.id, amount: p.amountCents, sales: 0 };
  };
  for (const k of ["H1", "H1P", "H2", "H2OK"] as const) H[k] = await mk("paid");
  H.H2S = await mk("shipped");
  for (const k of ["H1", "H1P"] as const) H[k].requestId = (await M.db.afterSalesRequest.create({ data: { orderId: H[k].orderId, customerId: cid, type: "cancel", status: "approved", reason: "changed_mind" } })).id;
  const { cancelOrderStock } = await import("@/modules/inventory/inventory.service");
  await cancelOrderStock(H.H2OK.orderId);                                                          // H2OK: estoque JÁ devolvido antes da queda
  await M.db.$disconnect();

  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  for (const k of Object.keys(H) as (keyof typeof H)[]) H[k].sales = await movements(H[k].orderId, "sale");
  for (let i = 0; i < 200; i++) {                                                                  // o pool do Prisma encerrado some do pg_stat_activity
    const { n } = await q<{ n: number }>(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)`);
    if (n === 0) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  // ---- SCHEMA ANTERIOR (rollback real): estado histórico no formato antigo
  const run = async (sql: string | null) => { if (!sql) return; try { await c.query(sql); } catch (e) { await c.query("ROLLBACK"); throw e; } };
  await run(DOWN_15); await run(DOWN_14); await run(DOWN_13);
  expect((await q<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'refund_effects_due_at'`)).n).toBe(0);
  // H1: legado 50 sem id + a mesma operação observada 50; agregado ANTIGO = estornado; queda antes do pedido
  const half = Math.floor(H.H1.amount / 2);
  await c.query(`INSERT INTO payment_refunds (payment_id, order_id, amount_cents, status, mode, reason, idempotency_key, after_sales_request_id, completed_at, effects_applied_at, updated_at)
    VALUES ($1, $2, $3, 'succeeded', 'gateway', 'cancellation', 'hist-h1', $4, now(), now(), now())`, [H.H1.paymentId, H.H1.orderId, half, H.H1.requestId]);
  await observe(H.H1.paymentId, "H1-X", half);
  await oldAggregateRefunded(H.H1.paymentId);
  // H1P: estorno total COMPROVADO (id da resposta ao POST, auditado) + a mesma queda
  await c.query(`INSERT INTO payment_refunds (payment_id, order_id, amount_cents, status, mode, reason, idempotency_key, after_sales_request_id, provider_refund_id, provider_refund_id_source, completed_at, effects_applied_at, updated_at)
    VALUES ($1, $2, $3, 'succeeded', 'gateway', 'cancellation', 'hist-h1p', $4, 'H1P-1', 'post_response', now(), now(), now())`, [H.H1P.paymentId, H.H1P.orderId, H.H1P.amount, H.H1P.requestId]);
  await oldAggregateRefunded(H.H1P.paymentId);
  // H2/H2OK/H2S: estorno TOTAL só no gateway; pagamento E pedido já estornados (efeito do pedido aplicado, o do estoque não)
  for (const k of ["H2", "H2OK", "H2S"] as const) {
    await observe(H[k].paymentId, `${k}-1`, H[k].amount);
    await oldAggregateRefunded(H[k].paymentId);
    await oldOrderRefunded(H[k].orderId, H[k].paymentId);
  }
  await c.query(`INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, after) VALUES ('system', 'order.refunded.stock_not_restored', 'order', $1, '{}'::jsonb)`, [H.H2S.orderId]);
  // ---- UPGRADE como em produção
  await c.end();
  expect(deploy()).toMatch(/successfully applied/i);
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
}, 300_000);
afterAll(async () => {
  await c?.end(); await M?.db.$disconnect();
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.end();
});

describe("upgrade real (20261013 + 20261014 + 20261015) sobre dado histórico", () => {
  it("backfill: obrigação reaberta para H1, H1P (pedido pago) e H2 (pedido estornado com estoque pendente — além do status do pedido); controles intocados; H1 classificado como sem saída confirmada", async () => {
    for (const k of ["H1", "H1P", "H2"] as const) expect(await ob(H[k].paymentId)).toMatchObject({ due: true });
    for (const k of ["H2OK", "H2S"] as const) expect(await ob(H[k].paymentId)).toMatchObject({ due: false });
    expect(await audits("payment.refunded_out_unconfirmed", H.H1.paymentId)).toBe(1);
    for (const k of ["H1P", "H2", "H2OK", "H2S"] as const) expect(await audits("payment.refunded_out_unconfirmed", H[k].paymentId)).toBe(0);
    expect((await q<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'payment.refund_effects_reopened' AND entity_id = $1 AND after->>'migration' = '20261014120000_r38_refund_effects_guard'`, [H.H2.paymentId])).n).toBe(1);
  });

  it("job (2 rodadas): H1 RETIDO sem prova — pedido pago, cancelamento aprovado, estoque intacto, pagamento não regride, reserva/bloqueio/prontidão; H1P converge; H2 devolve o estoque 1×; H2OK e H2S intactos; nenhum POST", async () => {
    await M.R.reconcilePendingRefunds(later(2));
    await M.R.reconcilePendingRefunds(later(3));
    // H1 — quarentena
    expect(await status(H.H1.orderId)).toBe("paid");
    expect((await q<{ s: string }>(`SELECT status::text AS s FROM after_sales_requests WHERE id = $1`, [H.H1.requestId])).s).toBe("approved");
    expect(await movements(H.H1.orderId, "cancellation")).toBe(0);
    expect((await q<{ s: string }>(`SELECT status::text AS s FROM payments WHERE id = $1`, [H.H1.paymentId])).s).toBe("refunded");
    expect(await ob(H.H1.paymentId)).toEqual({ due: true, hold: "unproven_refund" });
    expect(await audits("payment.refund_effects_held", H.H1.paymentId)).toBe(1);
    expect((await M.R.paymentExposure(M.db, H.H1.paymentId)).exposure).toBe(2 * Math.floor(H.H1.amount / 2));
    const att = await M.R.refundAttentionCounts(later(4));
    expect(att).toMatchObject({ refundedUnconfirmed: 1, paymentEffectsHeld: { unproven_refund: 1 } });
    await expect(M.O.changeOrderStatus(M.S.admin, H.H1.orderId, "preparing")).rejects.toThrow(M.O.REFUND_FULFILLMENT_BLOCK);
    // H1P — controle positivo
    expect(await status(H.H1P.orderId)).toBe("refunded");
    expect((await q<{ s: string }>(`SELECT status::text AS s FROM after_sales_requests WHERE id = $1`, [H.H1P.requestId])).s).toBe("completed");
    expect(await movements(H.H1P.orderId, "cancellation")).toBe(H.H1P.sales);
    expect(await ob(H.H1P.paymentId)).toEqual({ due: false, hold: null });
    // H2 — recuperação do estoque depois do pedido, uma vez; identidade e auditoria preservadas
    expect(await movements(H.H2.orderId, "cancellation")).toBe(H.H2.sales);
    expect(await status(H.H2.orderId)).toBe("refunded");
    expect(await ob(H.H2.paymentId)).toEqual({ due: false, hold: null });
    expect(await audits("order.status.refunded", H.H2.orderId)).toBe(1);
    expect((await q<{ s: string }>(`SELECT settled_payment_id::text AS s FROM orders WHERE id = $1`, [H.H2.orderId])).s).toBe(H.H2.paymentId);
    // controles
    expect(await movements(H.H2OK.orderId, "cancellation")).toBe(H.H2OK.sales);
    expect(await movements(H.H2S.orderId, "cancellation")).toBe(0);
    expect(await audits("order.refunded.stock_not_restored", H.H2S.orderId)).toBe(1);
    expect(M.S.gatewayCalls.refund).toEqual([]);
  });
});
