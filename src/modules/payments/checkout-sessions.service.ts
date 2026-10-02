/**
 * CHECKOUT PRO — sessões de checkout hospedado (1ª entrega: modelo, criação, descoberta e prazo; nada ligado à loja).
 * DESLIGADO por padrão e sem adapter real (K1): `openCheckoutSession` recusa enquanto `CHECKOUT_PRO_ENABLED` não estiver ligado
 * com ambiente/conta esperados configurados E um gateway de Checkout Pro conectado — hoje, só o simulado dos testes.
 *
 * Invariantes (docs/CHECKOUT_PRO.md):
 *  - no máximo UMA sessão que bloqueia por pedido, e nunca junto com uma cobrança direta viva (serviço sob FOR UPDATE do pedido
 *    + índice parcial + triggers de exclusão mútua);
 *  - a sessão é gravada ANTES do POST; o POST é ÚNICO (sem reenvio); só a prova de que a requisição não saiu vira `failed`;
 *    qualquer outra falha vira `unknown` e só a DESCOBERTA pela referência exclusiva resolve — ausência na busca nunca encerra;
 *  - ambiente ESPERADO vem da configuração; `collector_id`/`live_mode` OBSERVADOS só conferem. Divergência ou valor não
 *    homologado (K6) com preferência criada = `env_mismatch`: link nunca entregue, sessão continua bloqueando (não é falha);
 *  - prazo vencido = `term_elapsed`, que continua bloqueando: não prova que a preferência deixou de aceitar pagamento (K2);
 *  - não existe substituição de sessão nem encerramento comprovado sem K2 e sem política aprovada.
 */
import { randomUUID } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { allocateOrderStock } from "@/modules/inventory/inventory.service";
import { env, type Env } from "@config/env";
import {
  BLOCKING_SESSION_STATES, EXTERNAL_CONTRACTS, checkoutProConfig,
  type CheckoutProMethod, type CheckoutSessionState, type ExpectedEnvironment, type ExternalContractId,
} from "@config/checkout-pro";
import { GatewayCallError } from "./ports/payment-gateway";
import type { CheckoutProGateway, PreferenceResult, ProviderAccount } from "./ports/checkout-pro-gateway";
import { LIVE_ATTEMPT, StockUnavailableForPaymentError } from "./payments.service";

// ------------------------------------------------------------------ erros
export class CheckoutProDisabledError extends ValidationError {
  constructor(readonly reason: string) { super("O pagamento pelo Mercado Pago (Checkout Pro) não está disponível.", "checkout_pro"); this.name = "CheckoutProDisabledError"; }
}
export class ExternalContractNotProvenError extends ConflictError {
  constructor(readonly contract: ExternalContractId) { super(`Contrato externo ${contract} ainda não comprovado: ${EXTERNAL_CONTRACTS[contract].blocks}.`, "contract"); this.name = "ExternalContractNotProvenError"; }
}
export class LivePaymentAttemptError extends ConflictError {
  constructor() { super("Este pedido já tem uma cobrança em andamento.", "payment"); this.name = "LivePaymentAttemptError"; }
}

/** Contrato externo exigido por uma funcionalidade. `proven` só muda por código revisado (config/checkout-pro.ts). */
export function requireContract(id: ExternalContractId, contracts: Record<ExternalContractId, { proven: boolean }> = EXTERNAL_CONTRACTS) {
  if (!contracts[id].proven) throw new ExternalContractNotProvenError(id);
}

// ------------------------------------------------------------------ configuração e gateway
export type ExpectedSetup = { environment: ExpectedEnvironment; accountId: string; siteId: string };
type Observed = typeof checkoutProConfig.observedByEnvironment;
type Overrides = { gateway: CheckoutProGateway | null; env: Partial<Pick<Env, "CHECKOUT_PRO_ENABLED" | "MP_EXPECTED_ENVIRONMENT" | "MP_EXPECTED_ACCOUNT_ID">> | null; observed: Observed | null };
const overrides: Overrides = { gateway: null, env: null, observed: null };
/** Testes: gateway SIMULADO, configuração e valores observados homologados (K6 simulado). Em execução normal não há adapter
 *  real (K1) — o Checkout Pro fica indisponível. */
export function setCheckoutProForTests(o: Partial<Overrides>) { Object.assign(overrides, o); }

/** Ligado só com flag + ambiente + conta esperados. Nada aqui consulta o gateway: a configuração vem antes da operação. */
export function checkoutProSetup(e: Pick<Env, "CHECKOUT_PRO_ENABLED" | "MP_EXPECTED_ENVIRONMENT" | "MP_EXPECTED_ACCOUNT_ID"> = { ...env, ...(overrides.env ?? {}) }):
  { enabled: true; expected: ExpectedSetup } | { enabled: false; reason: string } {
  if (!e.CHECKOUT_PRO_ENABLED) return { enabled: false, reason: "disabled" };
  if (!e.MP_EXPECTED_ENVIRONMENT) return { enabled: false, reason: "expected_environment_missing" };
  if (!e.MP_EXPECTED_ACCOUNT_ID) return { enabled: false, reason: "expected_account_missing" };
  return { enabled: true, expected: { environment: e.MP_EXPECTED_ENVIRONMENT, accountId: e.MP_EXPECTED_ACCOUNT_ID, siteId: checkoutProConfig.expectedSiteId } };
}

function checkoutProGateway(): CheckoutProGateway {
  if (overrides.gateway) return overrides.gateway;
  // adapter real só depois de K1 comprovado (busca/herança do external_reference)
  requireContract("K1");
  throw new CheckoutProDisabledError("adapter_not_connected");
}

// ------------------------------------------------------------------ conferência (pura)
export type EnvCheck = { check: "match" | "mismatch" | "unverified"; detail: string };
const combine = (mismatch: string[], unverified: string[]): EnvCheck =>
  mismatch.length ? { check: "mismatch", detail: [...mismatch, ...unverified].join(",") }
  : unverified.length ? { check: "unverified", detail: unverified.join(",") } : { check: "match", detail: "ok" };

/** Conta das credenciais (`/users/me`) × conta/site ESPERADOS. Valor ausente = não verificável (nunca "igual"). */
export function evaluateAccount(expected: ExpectedSetup, account: ProviderAccount): EnvCheck {
  const mismatch: string[] = []; const unverified: string[] = [];
  if (account.accountId !== expected.accountId) mismatch.push("account_mismatch");
  if (account.siteId == null) unverified.push("site_missing"); else if (account.siteId !== expected.siteId) mismatch.push("site_mismatch");
  return combine(mismatch, unverified);
}

/**
 * Preferência criada × configuração. `collector_id` precisa ser a conta esperada; `live_mode` observado precisa ser o valor
 * HOMOLOGADO para o ambiente esperado (K6). O ambiente esperado NÃO implica um valor de `live_mode`: sem valor homologado o
 * resultado é `unverified` (link não entregue), nunca `match`.
 */
export function evaluatePreference(expected: ExpectedSetup, pref: Pick<PreferenceResult, "collectorId" | "liveMode">,
  observed = checkoutProConfig.observedByEnvironment): EnvCheck {
  const mismatch: string[] = []; const unverified: string[] = [];
  if (pref.collectorId == null) unverified.push("collector_missing"); else if (pref.collectorId !== expected.accountId) mismatch.push("collector_mismatch");
  const want = observed[expected.environment].liveMode;
  if (pref.liveMode == null) unverified.push("live_mode_missing");
  else if (want == null) unverified.push("live_mode_not_homologated");
  else if (pref.liveMode !== want) mismatch.push("live_mode_mismatch");
  return combine(mismatch, unverified);
}

// ------------------------------------------------------------------ leitura pública
type SessionRow = Prisma.CheckoutSessionGetPayload<object>;
export type CheckoutSessionView = { sessionId: string; state: CheckoutSessionState; reused: boolean; checkoutUrl: string | null; termEndsAt: Date };
/** Link só é entregue com sessão `open`, conferida e dentro do prazo. Fora disso: estado sem link ("pagamento em verificação"). */
export function deliverableUrl(s: Pick<SessionRow, "state" | "envCheck" | "checkoutUrl" | "termEndsAt">, now = new Date()) {
  return s.state === "open" && s.envCheck === "match" && s.checkoutUrl && now < s.termEndsAt ? s.checkoutUrl : null;
}
const view = (s: SessionRow, reused: boolean, now = new Date()): CheckoutSessionView =>
  ({ sessionId: s.id, state: s.state as CheckoutSessionState, reused, checkoutUrl: deliverableUrl(s, now), termEndsAt: s.termEndsAt });

const BLOCKING: string[] = [...BLOCKING_SESSION_STATES];
export function blockingSessionWhere(orderId: string): Prisma.CheckoutSessionWhereInput { return { orderId, state: { in: BLOCKING } }; }

export function nextSessionReconcileAt(now: Date, attempts: number) {
  const c = checkoutProConfig.reconcile;
  const minutes = attempts >= c.maxAutoAttempts ? c.reviewBackoffMinutes : Math.min(c.baseBackoffMinutes * 2 ** attempts, c.maxBackoffMinutes);
  return new Date(now.getTime() + minutes * 60_000);
}

// ------------------------------------------------------------------ abertura
/**
 * Abre (ou reaproveita) a sessão de Checkout Pro do pedido.
 *  1. sob FOR UPDATE do pedido: sessão que bloqueia → devolve ESSA (sem POST; `unknown` só dispara a descoberta); cobrança
 *     direta viva → recusa; estoque revalidado (reserva ativa ou realocada; sem extensão); grava `creating` com chave e
 *     referência exclusivas e prazo de 30 min;
 *  2. confere a conta das credenciais com a ESPERADA antes de qualquer POST (divergente/indisponível → `failed`: nada saiu);
 *  3. UM POST: criada → conferência → `open` (link) ou `env_mismatch`; falha comprovadamente não enviada → `failed`;
 *     qualquer outra → `unknown` (pode existir preferência).
 */
export async function openCheckoutSession(orderId: string, o: { now?: Date } = {}): Promise<CheckoutSessionView> {
  const setup = checkoutProSetup();
  if (!setup.enabled) throw new CheckoutProDisabledError(setup.reason);
  const gateway = checkoutProGateway();
  const now = o.now ?? new Date();
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, status: true, totalCents: true, customerSnapshot: true } });
  if (!order) throw new NotFoundError("Pedido");
  if (order.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
  const methods: CheckoutProMethod[] = [...checkoutProConfig.methods];

  const claimed = await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
    const existing = await tx.checkoutSession.findFirst({ where: blockingSessionWhere(order.id) });
    if (existing) return { existing, session: null };
    if (locked.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
    if (await tx.payment.findFirst({ where: { orderId: order.id, ...LIVE_ATTEMPT }, select: { id: true } })) throw new LivePaymentAttemptError();
    const stock = await allocateOrderStock(tx, order.id, "reserve");
    if (stock.shortfall.length) throw new StockUnavailableForPaymentError();
    if (stock.reacquired.length) await audit({ actorType: "system", action: "order.stock.reacquired_for_payment", entityType: "order", entityId: order.id, after: { items: stock.reacquired, via: "checkout_pro" } }, tx);
    const id = randomUUID();
    const session = await tx.checkoutSession.create({ data: {
      id, orderId: order.id, gateway: gateway.id, state: "creating", amountCents: order.totalCents, methods,
      idempotencyKey: `cps-${id}`, externalReference: `INFS-${order.number}-${id}`,
      expectedEnvironment: setup.expected.environment, expectedAccountId: setup.expected.accountId,
      termEndsAt: new Date(now.getTime() + checkoutProConfig.termMinutes * 60_000),
    } });
    await audit({ actorType: "customer", action: "checkout_session.create.requested", entityType: "checkout_session", entityId: id,
      after: { orderId: order.id, amountCents: order.totalCents, methods, externalReference: session.externalReference, expectedEnvironment: setup.expected.environment } }, tx);
    return { existing: null, session };
  });
  if (claimed.existing) {
    if (claimed.existing.state === "unknown") await reconcileCheckoutSession(claimed.existing.id, { trigger: "customer", now }).catch(() => undefined);
    return view(await db.checkoutSession.findUniqueOrThrow({ where: { id: claimed.existing.id } }), true, now);
  }
  const s = claimed.session!;

  // conta das credenciais ANTES do POST: divergente ou não verificável → nada é enviado
  let account: EnvCheck;
  try { account = evaluateAccount(setup.expected, await gateway.getAccount()); }
  catch (e) { account = { check: "unverified", detail: e instanceof GatewayCallError ? `account_query_${e.code}` : "account_query_failed" }; }
  if (account.check !== "match") {
    await failNotSent(s.id, account.detail.split(",")[0], { envCheck: account });
    throw new CheckoutProDisabledError(account.check === "mismatch" ? "account_mismatch" : "account_unverified");
  }

  const snap = order.customerSnapshot as { email?: string | null };
  let pref: PreferenceResult | null = null; let error: unknown = null;
  try {
    pref = await gateway.createPreference({ idempotencyKey: s.idempotencyKey, externalReference: s.externalReference, amountCents: s.amountCents,
      title: `Pedido ${order.number}`, payerEmail: snap.email ?? null, methods, termEndsAt: s.termEndsAt,
      pixExpiresAt: new Date(now.getTime() + checkoutProConfig.pixExpirationMinutes * 60_000) });
  } catch (e) { error = e; }

  if (pref) await attachPreference(s.id, pref, "create", now);
  else if (error instanceof GatewayCallError && error.outcome === "not_executed") await failNotSent(s.id, error.code);
  else {
    const code = error instanceof GatewayCallError ? error.code : "unexpected_error";
    const moved = await db.checkoutSession.updateMany({ where: { id: s.id, state: "creating" },
      data: { state: "unknown", failureCode: code, nextReconcileAt: nextSessionReconcileAt(now, 0) } });
    if (moved.count) await audit({ actorType: "system", action: "checkout_session.create.unknown", entityType: "checkout_session", entityId: s.id, after: { orderId: order.id, code } });
  }
  return view(await db.checkoutSession.findUniqueOrThrow({ where: { id: s.id } }), false, now);
}

/** `creating` → `failed` SÓ com prova de que a requisição de criação não saiu. Sessão já `unknown` continua `unknown`. */
async function failNotSent(id: string, code: string, extra: { envCheck?: EnvCheck } = {}) {
  const moved = await db.checkoutSession.updateMany({ where: { id, state: "creating" }, data: { state: "failed", failureCode: code.slice(0, 60),
    ...(extra.envCheck ? { envCheck: extra.envCheck.check, envCheckDetail: extra.envCheck.detail.slice(0, 120) } : {}) } });
  if (moved.count) await audit({ actorType: "system", action: "checkout_session.create.failed", entityType: "checkout_session", entityId: id, after: { code, envCheck: extra.envCheck ?? null } });
  return moved.count > 0;
}

/**
 * Liga a preferência devolvida pelo gateway à sessão (resposta da criação ou descoberta). Sob lock da sessão; só a partir de
 * `creating`/`unknown`. Referência diferente da sessão nunca é aceita como "a mesma". Conferência:
 *   match → `open` (link guardado; entregue só dentro do prazo); mismatch/unverified → `env_mismatch` (sem link).
 */
async function attachPreference(id: string, pref: PreferenceResult, source: "create" | "reconcile", now: Date) {
  return db.$transaction(async (tx) => {
    const [s] = await tx.$queryRaw<{ state: string; external_reference: string; expected_environment: ExpectedEnvironment; expected_account_id: string; order_id: string }[]>`
      SELECT state, external_reference, expected_environment, expected_account_id, order_id FROM checkout_sessions WHERE id = ${id}::uuid FOR UPDATE`;
    if (!s || !["creating", "unknown"].includes(s.state)) return { attached: false, reason: "not_pending" as const };
    const other = await tx.checkoutSession.findFirst({ where: { preferenceId: pref.preferenceId, id: { not: id } }, select: { id: true } });
    if (other) {
      await audit({ actorType: "system", action: "checkout_session.preference_conflict", entityType: "checkout_session", entityId: id, after: { preferenceId: pref.preferenceId, otherSessionId: other.id, source } }, tx);
      return { attached: false, reason: "preference_conflict" as const };
    }
    const expected: ExpectedSetup = { environment: s.expected_environment, accountId: s.expected_account_id, siteId: checkoutProConfig.expectedSiteId };
    let check = evaluatePreference(expected, pref, overrides.observed ?? checkoutProConfig.observedByEnvironment);
    if (pref.externalReference !== s.external_reference) check = { check: "mismatch", detail: `reference_mismatch,${check.detail}` };
    if (check.check === "match" && !pref.checkoutUrl) check = { check: "unverified", detail: "checkout_url_missing" };
    const ok = check.check === "match";
    await tx.checkoutSession.update({ where: { id }, data: {
      state: ok ? "open" : "env_mismatch", preferenceId: pref.preferenceId, checkoutUrl: ok ? pref.checkoutUrl : null,
      observedCollectorId: pref.collectorId?.slice(0, 40) ?? null, observedLiveMode: pref.liveMode,
      envCheck: check.check, envCheckDetail: check.detail.slice(0, 120), nextReconcileAt: null, lastReconcileCode: source === "reconcile" ? "found" : null,
    } });
    await audit({ actorType: "system", action: ok ? "checkout_session.opened" : "checkout_session.env_mismatch", entityType: "checkout_session", entityId: id,
      after: { orderId: s.order_id, preferenceId: pref.preferenceId, envCheck: check.check, detail: check.detail, observedLiveMode: pref.liveMode, source, at: now.toISOString() } }, tx);
    return { attached: true, reason: check.check };
  });
}

// ------------------------------------------------------------------ descoberta (sessão com resultado desconhecido)
export type SessionReconcileResult = { status: "attached" | "unknown" | "skipped"; code: string };
/**
 * Consulta o gateway pela referência EXCLUSIVA da sessão (nunca cria preferência). `creating` antigo é tratado como
 * `unknown`. 1 preferência com a referência → anexa; >1 → não escolhe (continua `unknown`, auditado); nenhuma → continua
 * `unknown` (busca sem garantia de consistência — K1); consulta falhou → nada muda. Claim atômico com intervalo mínimo.
 */
export async function reconcileCheckoutSession(id: string, o: { trigger: "job" | "customer" | "manual"; now?: Date }): Promise<SessionReconcileResult> {
  const now = o.now ?? new Date();
  const c = checkoutProConfig.reconcile;
  const cooldown = new Date(now.getTime() - c.cooldownSeconds * 1000);
  const stale = new Date(now.getTime() - c.staleCreatingMinutes * 60_000);
  const claimed = await db.$queryRaw<{ reconcile_attempts: number; external_reference: string }[]>`
    UPDATE checkout_sessions SET state = 'unknown', failure_code = COALESCE(failure_code, 'stale_creating'),
        last_reconciled_at = ${now}, reconcile_attempts = reconcile_attempts + 1
     WHERE id = ${id}::uuid AND (state = 'unknown' OR (state = 'creating' AND created_at < ${stale}))
       AND (last_reconciled_at IS NULL OR last_reconciled_at < ${cooldown})
       AND (${o.trigger}::text <> 'job' OR state = 'creating' OR next_reconcile_at IS NULL OR next_reconcile_at <= ${now})
    RETURNING reconcile_attempts, external_reference`;
  if (!claimed.length) return { status: "skipped", code: "not_due" };
  const { reconcile_attempts: attempts, external_reference: ref } = claimed[0];
  const keep = async (code: string) => {
    await db.checkoutSession.updateMany({ where: { id, state: "unknown" }, data: { lastReconcileCode: code, nextReconcileAt: nextSessionReconcileAt(now, attempts) } });
    if (code === "multiple_found" || o.trigger === "manual")
      await audit({ actorType: "system", action: "checkout_session.reconcile.inconclusive", entityType: "checkout_session", entityId: id, after: { code, trigger: o.trigger } });
    return { status: "unknown" as const, code };
  };
  let found: PreferenceResult[];
  try { found = (await checkoutProGateway().findPreferencesByReference(ref)).filter((p) => p.externalReference === ref); }
  catch (e) { return keep(e instanceof GatewayCallError ? `query_${e.code}` : "query_failed"); }
  if (found.length > 1) return keep("multiple_found");
  if (!found.length) return keep("not_found_yet");
  const a = await attachPreference(id, found[0], "reconcile", now);
  if (!a.attached) return keep(a.reason);
  return { status: "attached", code: a.reason };
}

/** Job (ainda NÃO registrado no runner — Checkout Pro desligado): descoberta das sessões devidas, lote limitado. */
export async function reconcilePendingCheckoutSessions(now = new Date()) {
  const c = checkoutProConfig.reconcile;
  const stale = new Date(now.getTime() - c.staleCreatingMinutes * 60_000);
  const due = await db.checkoutSession.findMany({ where: { OR: [{ state: "unknown", nextReconcileAt: { lte: now } }, { state: "creating", createdAt: { lt: stale } }] },
    orderBy: [{ nextReconcileAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }], take: c.batch, select: { id: true } });
  const counts = { attached: 0, unknown: 0, skipped: 0, errors: 0 };
  for (const { id } of due) {
    const r = await reconcileCheckoutSession(id, { trigger: "job", now }).catch(() => null);
    if (!r) counts.errors += 1; else counts[r.status] += 1;
  }
  return counts;
}

/** `open` → `term_elapsed` quando o prazo passa. Fato de RELÓGIO: a sessão continua bloqueando (K2). */
export async function markElapsedCheckoutSessions(now = new Date()) {
  const rows = await db.$queryRaw<{ id: string; order_id: string }[]>`
    UPDATE checkout_sessions SET state = 'term_elapsed' WHERE state = 'open' AND term_ends_at <= ${now} RETURNING id, order_id`;
  for (const r of rows) await audit({ actorType: "system", action: "checkout_session.term_elapsed", entityType: "checkout_session", entityId: r.id, after: { orderId: r.order_id } });
  return rows.length;
}

/**
 * Encerramento COMPROVADO. Bloqueado enquanto K2 não estiver comprovado — e, mesmo depois, exige evidência gravada (expiração
 * lida de volta + cobranças conhecidas e descobertas em estado final). Nunca é inferido do relógio.
 */
export async function closeCheckoutSessionProven(): Promise<never> {
  requireContract("K2");
  throw new ExternalContractNotProvenError("K2");   // implementação depois de K2 + política de substituição aprovada
}

/** Indicadores para o painel/readiness (ainda não ligados): sessões que exigem atenção humana. */
export async function checkoutSessionAttentionCounts() {
  const rows = await db.checkoutSession.groupBy({ by: ["state"], where: { state: { in: ["unknown", "env_mismatch", "term_elapsed"] } }, _count: { _all: true } });
  const n = (s: string) => rows.find((r) => r.state === s)?._count._all ?? 0;
  return { unknown: n("unknown"), envMismatch: n("env_mismatch"), termElapsed: n("term_elapsed") };
}
