/**
 * R-37 — ROLLBACK FAIL-CLOSED das migrations 20261007 (tentativas de cobrança) e 20261008 (exceções de pagamento), provado
 * num banco DESCARTÁVEL criado só para este teste (nome termina em `_test`; removido no fim). Regra: se QUALQUER pagamento
 * depender da semântica nova, o script ABORTA e o banco fica EXATAMENTE como estava; sem dependência, reverte e reaplica.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// `pg` já é dependência do projeto (driver do Prisma), sem tipos na raiz: tipagem mínima local — uma declaração global de
// "pg" sobrescreveria os tipos que o @prisma/adapter-pg usa. Cliente simples (protocolo simples = script SQL inteiro).
type Row = Record<string, unknown>;
type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };

const base = new URL(process.env.DATABASE_URL!);
const tmpName = `${base.pathname.slice(1)}_r37rb${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const DOWN_EXC = readFileSync(path.resolve("docs/rollback/20261008120000_payment_exceptions.down.sql"), "utf8");
const DOWN_GUARDS = readFileSync(path.resolve("docs/rollback/20261009120000_payment_exception_guards.down.sql"), "utf8");
const DOWN_R37 = readFileSync(path.resolve("docs/rollback/20261007120000_payment_creation_reconciliation.down.sql"), "utf8");
// R-38: sequência obrigatória 12 → 11 → 10 → 09 → 08 → 07 (provada em r38-legacy-rollback.test.ts); aqui 12, 11 e 10 saem antes, banco vazio
const DOWN_R38 = readFileSync(path.resolve("docs/rollback/20261010120000_r38_financial_identity.down.sql"), "utf8");
const DOWN_R38B = readFileSync(path.resolve("docs/rollback/20261011120000_r38_review_guards.down.sql"), "utf8");
const DOWN_R38C = readFileSync(path.resolve("docs/rollback/20261012120000_r38_evidence_consistency.down.sql"), "utf8");
const DOWN_R38D = readFileSync(path.resolve("docs/rollback/20261013120000_r38_refund_effects_obligation.down.sql"), "utf8");
const DOWN_R38E = readFileSync(path.resolve("docs/rollback/20261014120000_r38_refund_effects_guard.down.sql"), "utf8");
const DOWN_R38F = readFileSync(path.resolve("docs/rollback/20261015120000_r38_provider_status_confirmation.down.sql"), "utf8");
// pacote financeiro (docs/03-funcionalidades/PACOTE_FINANCEIRO.md §12): as views da 20261028190000 leem a evidência do R-38 — o
// rollback delas vem ANTES do da 20261012 (que recusa enquanto ela estiver aplicada)
const DOWN_FIN = readFileSync(path.resolve("docs/rollback/20261028190000_finance_net_revenue.down.sql"), "utf8");
let c: PgClient;

const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });
const one = async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows[0] as T;
/** Fotografia do que o rollback NÃO pode mudar quando recusa. */
const snapshot = async () => ({
  migrations: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM _prisma_migrations`)).n,
  creationCol: (await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'creation_status'`)).n,
  exceptionsTable: (await one<{ t: string | null }>(`SELECT to_regclass('public.payment_exceptions')::text AS t`)).t,
  payments: await c.query(`SELECT * FROM payments ORDER BY id`).then((r) => JSON.stringify(r.rows)),
  orders: await c.query(`SELECT id, status FROM orders ORDER BY id`).then((r) => JSON.stringify(r.rows)),
});
/** Executa o script como um operador faria; se recusar, encerra a transação abortada (nada foi aplicado). */
async function runDown(sql: string) {
  try { await c.query(sql); return null; }
  catch (e) { await c.query("ROLLBACK"); return (e as Error).message; }
}
let orderId = "";
const newOrder = async (status = "awaiting_payment") => (await one<{ id: string }>(`INSERT INTO orders (channel_id, customer_id, customer_snapshot, shipping_address, subtotal_cents, total_cents, status, updated_at)
  SELECT ch.id, cu.id, '{}'::jsonb, '{}'::jsonb, 10000, 10000, $1::"OrderStatus", now() FROM sales_channels ch, customers cu LIMIT 1 RETURNING id`, [status])).id;
const payment = (cols: Record<string, unknown>, order = orderId) => {
  const all = { order_id: order, gateway: "mercadopago", method: "pix", amount_cents: 10000, updated_at: new Date(), ...cols };
  const keys = Object.keys(all);
  return c.query(`INSERT INTO payments (${keys.map((k) => `"${k}"`).join(",")}) VALUES (${keys.map((k, i) => (k === "method" ? `$${i + 1}::"PaymentMethod"` : k === "status" ? `$${i + 1}::"PaymentStatus"` : `$${i + 1}`)).join(",")}) RETURNING id`, Object.values(all)).then((r) => r.rows[0].id as string);
};

beforeAll(async () => {
  expect(tmpName.endsWith("_test")).toBe(true);                     // mesma trava dos comandos destrutivos
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.query(`CREATE DATABASE "${tmpName}"`); await a.end();
  deploy();
  c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  await c.query(`INSERT INTO sales_channels (code, name) VALUES ('site', 'Site (teste)')`);
  await c.query(`INSERT INTO customers (email, name, updated_at) VALUES ('rb@exemplo.com', 'Rollback', now())`);
  orderId = await newOrder();
  expect(await runDown(DOWN_R38F)).toBeNull();
  expect(await runDown(DOWN_R38E)).toBeNull();
  expect(await runDown(DOWN_R38D)).toBeNull();
  // PACOTE_FINANCEIRO §12: com a 20261028190000 aplicada, o rollback da 20261012 RECUSA com mensagem clara e nada muda (sem
  // CASCADE: nenhuma view é apagada em silêncio); a função que as views leem continua lá
  const antes = await snapshot();
  expect(await runDown(DOWN_R38C)).toMatch(/reverta antes a migration 20261028190000_finance_net_revenue/);
  expect(await snapshot()).toEqual(antes);
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'payment_refunded_out'`)).n).toBe(1);
  expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'v_sale_lines' AND column_name = 'refund_settled'`)).n).toBe(1);
  expect(await runDown(DOWN_FIN)).toBeNull();                         // o operador desfaz o pacote financeiro primeiro (só views)
  expect(await runDown(DOWN_R38C)).toBeNull();
  expect(await runDown(DOWN_R38B)).toBeNull();
  expect(await runDown(DOWN_R38)).toBeNull();
}, 240_000);
afterAll(async () => {
  await c?.end();
  const a = new pg.Client({ connectionString: adminUrl }); await a.connect();
  await a.query(`DROP DATABASE IF EXISTS "${tmpName}"`); await a.end();
});

describe("rollback FAIL-CLOSED (banco descartável)", () => {
  // revisão do PR #4: 20261009 (guardas no banco) é revertida PRIMEIRO; com ela aplicada, 20261008 recusa
  it("guardas (20261009): recusa com exceção aberta ou pedido pago sem estoque não resolvido por alocação/estorno; 20261008 exige a ordem", async () => {
    const p = await payment({ status: "approved", external_id: "900000020" });
    expect(await runDown(DOWN_EXC)).toMatch(/reverta antes a migration 20261009/);
    await c.query(`INSERT INTO payment_exceptions (order_id, payment_id, kind) VALUES ($1, $2, 'paid_without_stock')`, [orderId, p]);
    const before = await snapshot();
    expect(await runDown(DOWN_GUARDS)).toMatch(/rollback recusado: há pedido pago sem estoque alocado/);
    expect(await snapshot()).toEqual(before);
    // e no banco a exceção não pode ser encerrada por decisão textual
    await expect(c.query(`UPDATE payment_exceptions SET status = 'resolved', resolution = 'manual', resolved_at = now()`)).rejects.toThrow(/resolução verificável/);
    await c.query(`UPDATE payment_exceptions SET status = 'resolved', resolution = 'stock_allocated', resolved_at = now()`);
    expect(await runDown(DOWN_GUARDS)).toBeNull();                                            // só resolvidas de forma verificável
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname IN ('trg_payment_exceptions_verifiable_resolution','trg_orders_keep_cancelled_with_payment')`)).n).toBe(0);
    await c.query(`DELETE FROM payment_exceptions`); await c.query(`DELETE FROM payments`);
  });

  it("exceções: qualquer linha (aberta ou resolvida) recusa o rollback de 20261008 sem alterar nada", async () => {
    const p = await payment({ status: "approved", external_id: "900000001" });
    await c.query(`INSERT INTO payment_exceptions (order_id, payment_id, kind, status, resolution, resolved_at) VALUES ($1, $2, 'paid_on_cancelled_order', 'resolved', 'refunded', now())`, [orderId, p]);
    const before = await snapshot();
    expect(await runDown(DOWN_EXC)).toMatch(/rollback recusado: há exceções/);
    expect(await snapshot()).toEqual(before);
    // e o rollback do R-37 também recusa enquanto a tabela de exceções existir (ordem obrigatória)
    expect(await runDown(DOWN_R37)).toMatch(/reverta antes a migration 20261008/);
    expect(await snapshot()).toEqual(before);
    await c.query(`DELETE FROM payment_exceptions`); await c.query(`DELETE FROM payments`);
  });

  it("sem exceções: 20261008 reverte (tabela e trigger somem) — o do R-37 passa a avaliar os pagamentos", async () => {
    expect(await runDown(DOWN_EXC)).toBeNull();
    expect((await snapshot()).exceptionsTable).toBeNull();
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_orders_block_fulfillment_without_stock'`)).n).toBe(0);
  });

  const incompatible: [string, Record<string, unknown>, string?][] = [
    ["tentativa UNKNOWN", { status: "pending", creation_status: "unknown", attempt_key: "pay-a", external_reference: "INF-1-a" }],
    ["tentativa `requesting` (queda do processo)", { status: "pending", creation_status: "requesting", attempt_key: "pay-b", external_reference: "INF-1-b" }],
    ["tentativa FAILED nova", { status: "pending", creation_status: "failed", attempt_key: "pay-c", external_reference: "INF-1-c", failure_code: "http_400" }],
    ["legado conciliado pela state machine nova", { status: "pending", external_id: "900000002", reconcile_attempts: 1, last_reconcile_code: "found", last_reconciled_at: new Date() }],
    ["pagamento com referência nova", { status: "pending", external_id: "900000003", attempt_key: "pay-d", external_reference: "INF-1-d" }],
    ["aprovado depois da nova state machine", { status: "approved", external_id: "900000004", attempt_key: "pay-e", external_reference: "INF-1-e" }],
    ["recusa que agora NÃO cancela o pedido", { status: "rejected", external_id: "900000005" }],
  ];
  it.each(incompatible)("20261007 RECUSA com %s — banco inalterado", async (_label, cols) => {
    await payment(cols);
    const before = await snapshot();
    expect(await runDown(DOWN_R37)).toMatch(/rollback recusado/);
    expect(await snapshot()).toEqual(before);
    await c.query(`DELETE FROM payments`);
  });

  it("só pagamentos representáveis no schema antigo → reverte, preserva os pagamentos, e reaplica em dia", async () => {
    const legacy = await payment({ status: "pending", external_id: "900000010" });
    const paidOrder = await newOrder("paid");
    await payment({ status: "approved", external_id: "900000011" }, paidOrder);
    expect(await runDown(DOWN_R37)).toBeNull();
    expect((await snapshot()).creationCol).toBe(0);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM payments`)).n).toBe(2);
    expect((await one<{ id: string }>(`SELECT id FROM payments WHERE external_id = '900000010'`)).id).toBe(legacy);
    expect(deploy()).toMatch(/successfully applied|No pending migrations/i);           // reaplica as três
    expect((await snapshot()).creationCol).toBe(1);
    expect((await snapshot()).exceptionsTable).toBe("payment_exceptions");
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname IN ('trg_payment_exceptions_verifiable_resolution','trg_orders_keep_cancelled_with_payment')`)).n).toBe(2);
    expect((await one<{ s: string }>(`SELECT creation_status AS s FROM payments WHERE id = $1`, [legacy])).s).toBe("created");
  });
});
