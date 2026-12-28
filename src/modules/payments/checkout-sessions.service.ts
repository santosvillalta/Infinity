/**
 * CHECKOUT PRO — sessões de checkout hospedado (preferências). Cobranças da sessão: `checkout-charges.service.ts`.
 * DESLIGADO por padrão (`CHECKOUT_PRO_ENABLED`): abrir sessão exige a flag + ambiente/conta esperados + gateway disponível.
 * Observar sessões e cobranças JÁ existentes não depende da flag (dinheiro possivelmente recebido nunca deixa de ser seguido).
 *
 * Invariantes (docs/04-pagamentos/CHECKOUT_PRO.md):
 *  - no máximo UMA sessão que bloqueia por pedido, e nunca junto com uma cobrança direta viva (serviço sob FOR UPDATE do pedido
 *    + índice parcial + triggers de exclusão mútua);
 *  - a sessão é gravada ANTES do POST; o POST é ÚNICO (sem reenvio — a idempotência de `POST /checkout/preferences` não é
 *    contrato comprovado); só a prova de que a requisição não saiu vira `failed`; qualquer outra falha vira `unknown` e só a
 *    DESCOBERTA pela referência exclusiva resolve — ausência na busca nunca encerra;
 *  - ambiente/conta ESPERADOS vêm da configuração; `collector_id`/`site_id`/`live_mode`/`is_test` OBSERVADOS só conferem.
 *    Divergência com preferência criada = `env_mismatch`: link nunca entregue, sessão continua bloqueando (não é falha);
 *  - prazo vencido = `term_elapsed`, que continua bloqueando: não prova que a preferência deixou de aceitar pagamento (K2);
 *  - não existe substituição de sessão nem encerramento comprovado sem K2 e sem política aprovada.
 */
import { randomUUID } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { allocateOrderStock } from "@/modules/inventory/inventory.service";
import { auditGuestHoldRefusal, guestReacquireExceeded, type GuestHoldOver } from "@/modules/checkout/guest-hold";
import { assertOrderPayable } from "@/modules/orders/order-tombstone";
import { env, type Env } from "@config/env";
import {
  BLOCKING_SESSION_STATES, CHARGE_IN_PROGRESS_TEXT, EXTERNAL_CONTRACTS, type ChargeInProgress, HOMOLOGATION_PROBE_CONTRACTS, checkoutProConfig,
  type CheckoutProMethod, type CheckoutSessionState, type ExpectedEnvironment, type ExternalContractId,
} from "@config/checkout-pro";
import { MercadoPagoCheckoutPro, isAllowedCheckoutUrl } from "@/integrations/payments/mercadopago/mercadopago-checkout-pro";
import { FixtureCheckoutPro } from "@/integrations/payments/fixture/fixture-checkout-pro";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { GatewayCallError } from "./ports/payment-gateway";
import type { CheckoutProGateway, PreferenceResult, ProviderAccount } from "./ports/checkout-pro-gateway";
import { LIVE_ATTEMPT, StockUnavailableForPaymentError } from "./payments.service";

// ------------------------------------------------------------------ erros
export class CheckoutProDisabledError extends ValidationError {
  constructor(readonly reason: string) { super("O pagamento pelo Mercado Pago não está disponível agora. Fale conosco para concluir o pedido.", "checkout_pro"); this.name = "CheckoutProDisabledError"; }
}
export class ExternalContractNotProvenError extends ConflictError {
  constructor(readonly contract: ExternalContractId) { super(`Contrato externo ${contract} ainda não comprovado: ${EXTERNAL_CONTRACTS[contract].blocks}.`, "contract"); this.name = "ExternalContractNotProvenError"; }
}
/** R-89: recusa de nova sessão com cobrança em andamento — nunca convida a pagar de novo. */
const CHARGE_IN_PROGRESS_MESSAGE = `${CHARGE_IN_PROGRESS_TEXT.live.title} Se você já pagou, não pague de novo: a situação aparece nesta página.`;
export class LivePaymentAttemptError extends ConflictError {
  constructor() { super(CHARGE_IN_PROGRESS_MESSAGE, "payment"); this.name = "LivePaymentAttemptError"; }
}
/**
 * A reserva ainda no prazo termina em menos de `minTermSeconds`: abrir agora daria um link que vence antes de o cliente pagar
 * (e a sessão vencida só o atendimento resolve — K2). Depois do horário, o próximo clique separa os itens de novo por 30 min.
 */
export class ReservationEndingError extends ConflictError {
  constructor(readonly endsAt: Date) {
    super(`A separação dos itens deste pedido termina às ${endsAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}. Depois desse horário, clique em pagar de novo: separamos os itens por mais 30 minutos, se ainda houver estoque. Nada foi cobrado.`, "stock");
    this.name = "ReservationEndingError";
  }
}

type Contracts = Record<ExternalContractId, { proven: boolean }>;
/** Contrato externo exigido por uma funcionalidade. `proven` só muda por código revisado (config/checkout-pro.ts). */
export function requireContract(id: ExternalContractId, contracts: Contracts = EXTERNAL_CONTRACTS) {
  if (!contracts[id].proven) throw new ExternalContractNotProvenError(id);
}
/**
 * O contrato permite a funcionalidade NESTE ambiente esperado? Comprovado → sim. Em `homologation` (contas de teste, banco
 * isolado) os contratos que a homologação existe para comprovar (K1, K6) liberam a execução que PRODUZ a evidência.
 */
export function contractAllows(id: ExternalContractId, environment: ExpectedEnvironment, contracts: Contracts = EXTERNAL_CONTRACTS) {
  return contracts[id].proven || (environment === "homologation" && HOMOLOGATION_PROBE_CONTRACTS.includes(id));
}

// ------------------------------------------------------------------ configuração e gateway
export type ExpectedSetup = { environment: ExpectedEnvironment; accountId: string; siteId: string };
type Observed = typeof checkoutProConfig.observedByEnvironment;
type EnvOverride = Partial<Pick<Env, "CHECKOUT_PRO_ENABLED" | "MP_EXPECTED_ENVIRONMENT" | "MP_EXPECTED_ACCOUNT_ID" | "NEXT_PUBLIC_SITE_URL" | "CHECKOUT_PRO_GATEWAY_MODE">>;
type Overrides = { gateway: CheckoutProGateway | null; env: EnvOverride | null; observed: Observed | null; contracts: Contracts | null };
const overrides: Overrides = { gateway: null, env: null, observed: null, contracts: null };
/** Testes: gateway SIMULADO, configuração, valores observados homologados (K6 simulado) e contratos simulados. */
export function setCheckoutProForTests(o: Partial<Overrides>) {
  if (Object.values(o).some((v) => v != null) && isProductionRuntime()) throw new Error("setCheckoutProForTests é só para testes");
  Object.assign(overrides, o);
}
const currentEnv = () => ({ ...env, ...(overrides.env ?? {}) });
/** Ambiente esperado configurado (ou nulo): para consultar recurso cujo vínculo ainda não se conhece. */
export const configuredEnvironment = (): ExpectedEnvironment | null => currentEnv().MP_EXPECTED_ENVIRONMENT ?? null;
export const observedValues = (): Observed => overrides.observed ?? checkoutProConfig.observedByEnvironment;
export const contracts = (): Contracts => overrides.contracts ?? EXTERNAL_CONTRACTS;

/** Ligado só com flag + ambiente + conta esperados. Nada aqui consulta o gateway: a configuração vem antes da operação. */
export function checkoutProSetup(e: Pick<Env, "CHECKOUT_PRO_ENABLED" | "MP_EXPECTED_ENVIRONMENT" | "MP_EXPECTED_ACCOUNT_ID"> = currentEnv()):
  { enabled: true; expected: ExpectedSetup } | { enabled: false; reason: string } {
  if (!e.CHECKOUT_PRO_ENABLED) return { enabled: false, reason: "disabled" };
  if (!e.MP_EXPECTED_ENVIRONMENT) return { enabled: false, reason: "expected_environment_missing" };
  if (!e.MP_EXPECTED_ACCOUNT_ID) return { enabled: false, reason: "expected_account_missing" };
  return { enabled: true, expected: { environment: e.MP_EXPECTED_ENVIRONMENT, accountId: e.MP_EXPECTED_ACCOUNT_ID, siteId: checkoutProConfig.expectedSiteId } };
}

/**
 * Pré-condições para ABRIR/OFERECER sessão além da flag. `production`: K1 (busca/referência) e K6 (valores observados)
 * comprovados e valores de K6 definidos. `homologation` (contas de teste): em runtime de produção, só no servidor que se
 * declara de homologação (`APP_ENV=homologation`) — senão um servidor de produção com a configuração trocada venderia sem
 * K1/K6 provados (R-84). Em homologação a operação roda para produzir a evidência desses contratos. Observar sessões e
 * cobranças existentes não passa por aqui.
 */
export function productionBlockers(expected: ExpectedEnvironment, c: Contracts = contracts(), obs: Observed = observedValues(),
  runtime: Record<string, string | undefined> = process.env) {
  if (expected === "homologation")
    return isProductionRuntime(runtime) && runtime.APP_ENV !== "homologation" ? ["homologation_outside_homologation_server"] : [];
  if (expected !== "production") return [] as string[];
  const out: string[] = [];
  for (const k of ["K1", "K6"] as const) if (!contractAllows(k, expected, c)) out.push(k);
  if (obs.production.liveMode == null || obs.production.isTest == null) out.push("K6_values");
  return out;
}

/**
 * Gateway para operar no ambiente esperado `environment` (o da sessão, para sessões existentes). Testes: o simulado. Real: só
 * com credencial E com K1 permitido no ambiente (homologação ou comprovado) — sem isso não há Checkout Pro (nem observação).
 */
export function checkoutProGatewayFor(environment: ExpectedEnvironment): CheckoutProGateway {
  if (overrides.gateway) return overrides.gateway;
  // gateway de TESTE (E2E/prévia): nunca em produção — mesma regra dos demais adapters de fixture
  if (currentEnv().CHECKOUT_PRO_GATEWAY_MODE === "fixture") {
    if (isProductionRuntime()) throw new CheckoutProDisabledError("fixture_refused_in_production");
    return new FixtureCheckoutPro();
  }
  if (!contractAllows("K1", environment, contracts())) throw new ExternalContractNotProvenError("K1");
  const g = new MercadoPagoCheckoutPro();
  if (!g.isConfigured()) throw new CheckoutProDisabledError("gateway_not_configured");
  return g;
}

/**
 * URL absoluta no site CONFIGURADO (`NEXT_PUBLIC_SITE_URL`) — nunca a URL vista pelo servidor: atrás de proxy/túnel ela é a
 * interna (A-1 da homologação local: `https://localhost:3000`). Nenhum cabeçalho de proxy é usado.
 */
export function siteUrl(path: `/${string}`) {
  return new URL(path, currentEnv().NEXT_PUBLIC_SITE_URL);
}
/** URL de retorno do navegador (`back_urls`): página da Infinity que só dispara consulta. */
export function checkoutReturnUrl(orderId: string) {
  return siteUrl(`/pedido/${orderId}/retorno-mp`).toString();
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
 * Preferência criada × configuração: `collector_id` = conta esperada e `site_id` = site esperado. O recurso da preferência não
 * traz `live_mode` (só a BUSCA traz — SDK oficial 3.6.1); quando vier, é conferido por `evaluateObservedEnvironment`.
 */
export function evaluatePreference(expected: ExpectedSetup, pref: Pick<PreferenceResult, "collectorId" | "siteId" | "liveMode">, observed: Observed = observedValues()): EnvCheck {
  const mismatch: string[] = []; const unverified: string[] = [];
  if (pref.collectorId == null) unverified.push("collector_missing"); else if (pref.collectorId !== expected.accountId) mismatch.push("collector_mismatch");
  if (pref.siteId == null) unverified.push("site_missing"); else if (pref.siteId !== expected.siteId) mismatch.push("site_mismatch");
  const base = combine(mismatch, unverified);
  if (pref.liveMode == null || base.check === "mismatch") return base;
  const obs = evaluateObservedEnvironment(expected.environment, { liveMode: pref.liveMode }, observed);
  return obs.allowed ? base : combine([...mismatch, ...(obs.check === "mismatch" ? [obs.detail] : [])], [...unverified, ...(obs.check === "unverified" ? [obs.detail] : [])]);
}

/**
 * Valores OBSERVADOS (`live_mode` de preferência/pagamento, `is_test` de merchant order) × valor HOMOLOGADO para o ambiente
 * esperado (K6). O ambiente esperado NÃO implica valor: sem valor homologado o resultado é `unverified` — permitido só em
 * `homologation` (é lá que o valor é observado e registrado para revisão; nunca adotado automaticamente).
 */
export function evaluateObservedEnvironment(environment: ExpectedEnvironment, seen: { liveMode?: boolean | null; isTest?: boolean | null }, observed: Observed = observedValues()) {
  const want = observed[environment];
  const mismatch: string[] = []; const unverified: string[] = [];
  for (const [field, value, expected] of [["live_mode", seen.liveMode, want.liveMode], ["is_test", seen.isTest, want.isTest]] as const) {
    if (value === undefined) continue;                                         // campo não se aplica a este recurso
    if (value === null) unverified.push(`${field}_missing`);
    else if (expected == null) unverified.push(`${field}_not_homologated`);
    else if (value !== expected) mismatch.push(`${field}_mismatch`);
  }
  const r = combine(mismatch, unverified);
  return { ...r, allowed: r.check === "match" || (r.check === "unverified" && environment === "homologation") };
}

// ------------------------------------------------------------------ leitura
type SessionRow = Prisma.CheckoutSessionGetPayload<object>;
export type CheckoutSessionView = { sessionId: string; state: CheckoutSessionState; reused: boolean; checkoutUrl: string | null; termEndsAt: Date };
/** Situações do provedor em que a cobrança retida NÃO está em andamento (nada saiu nem vai sair). */
const CHARGE_NOT_IN_PROGRESS = ["rejected", "cancelled"];
/**
 * A regra ÚNICA da cobrança RETIDA (R-89), usada por `chargeInProgress` (um pedido) e `orderIdsWithHeldCharge` (vários, na conta do
 * cliente): conferência não vinculou (`verdict != linked`) E a situação no Mercado Pago não é recusada/cancelada (nula conta: lado seguro).
 * `orders` diz DE QUE pedido(s) é a observação. Alterar a regra aqui vale para as duas leituras.
 */
const heldChargeWhere = (orders: Prisma.CheckoutChargeObservationWhereInput): Prisma.CheckoutChargeObservationWhereInput =>
  ({ verdict: { not: "linked" }, AND: [orders, { OR: [{ providerStatus: null }, { providerStatus: { notIn: CHARGE_NOT_IN_PROGRESS } }] }] });
/**
 * R-89: cobrança deste pedido EM ANDAMENTO — pagamento vivo (`LIVE_ATTEMPT`: em criação/desconhecido ou pendente/em análise/
 * aprovado, inclusive o Pix gerado e o cartão em análise da sessão) ou cobrança vista no Mercado Pago e RETIDA pela conferência
 * que não esteja recusada/cancelada (situação desconhecida conta: lado seguro). Enquanto houver, o link do Mercado Pago não é
 * entregue e nenhuma sessão nova é aberta — a página nunca convida a pagar de novo. Só lê o banco local.
 */
export async function chargeInProgress(orderId: string, client: Prisma.TransactionClient | typeof db = db): Promise<ChargeInProgress | null> {
  // a RETIDA vem primeiro (conferência do delta do PR #49, N-1): com as duas, o dinheiro pode já ter saído e só a equipe resolve
  const held = await client.checkoutChargeObservation.findFirst({ where: heldChargeWhere({ OR: [{ orderId }, { session: { orderId } }] }), select: { id: true } });
  if (held) return "held";
  return (await client.payment.findFirst({ where: { orderId, ...LIVE_ATTEMPT }, select: { id: true } })) ? "live" : null;
}

/**
 * Dos pedidos dados, quais têm cobrança RETIDA pela conferência (a mesma regra do `held` acima, em UMA consulta — a lista da
 * conta não faz uma ida ao banco por pedido). Só lê o banco local.
 */
export async function orderIdsWithHeldCharge(orderIds: string[], client: Prisma.TransactionClient | typeof db = db): Promise<Set<string>> {
  if (!orderIds.length) return new Set();
  const rows = await client.checkoutChargeObservation.findMany({ where: heldChargeWhere({ OR: [{ orderId: { in: orderIds } }, { session: { orderId: { in: orderIds } } }] }),
    select: { orderId: true, session: { select: { orderId: true } } } });
  const wanted = new Set(orderIds), out = new Set<string>();
  for (const r of rows) for (const id of [r.orderId, r.session?.orderId]) if (id && wanted.has(id)) out.add(id);
  return out;
}

/** Link só é entregue com sessão `open`, conferida, dentro do prazo e com host aceito. Fora disso: estado sem link. */
export function deliverableUrl(s: Pick<SessionRow, "state" | "envCheck" | "checkoutUrl" | "termEndsAt">, now = new Date()) {
  return s.state === "open" && s.envCheck === "match" && s.checkoutUrl && now < s.termEndsAt && isAllowedCheckoutUrl(s.checkoutUrl) ? s.checkoutUrl : null;
}
/** `blocked` (R-89): cobrança em andamento → a sessão volta sem link. */
const view = (s: SessionRow, reused: boolean, now = new Date(), blocked: ChargeInProgress | null = null): CheckoutSessionView =>
  ({ sessionId: s.id, state: s.state as CheckoutSessionState, reused, checkoutUrl: blocked ? null : deliverableUrl(s, now), termEndsAt: s.termEndsAt });

const BLOCKING: string[] = [...BLOCKING_SESSION_STATES];
export function blockingSessionWhere(orderId: string): Prisma.CheckoutSessionWhereInput { return { orderId, state: { in: BLOCKING } }; }

export function nextSessionReconcileAt(now: Date, attempts: number) {
  const c = checkoutProConfig.reconcile;
  const minutes = attempts >= c.maxAutoAttempts ? c.reviewBackoffMinutes : Math.min(c.baseBackoffMinutes * 2 ** attempts, c.maxBackoffMinutes);
  return new Date(now.getTime() + minutes * 60_000);
}
/** Próxima descoberta periódica pela IDADE da sessão; `null` = fora da janela segura de busca (pendência manual). */
export function nextDiscoveryAt(createdAt: Date, now: Date) {
  const age = (now.getTime() - createdAt.getTime()) / 60_000;
  const step = checkoutProConfig.discovery.steps.find((s) => age < s.untilMinutes);
  return step ? new Date(now.getTime() + step.everyMinutes * 60_000) : null;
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
  const blockers = productionBlockers(setup.expected.environment);
  if (blockers.length) throw new CheckoutProDisabledError(`production_blocked:${blockers.join(",")}`);
  const gateway = checkoutProGatewayFor(setup.expected.environment);
  const now = o.now ?? new Date();
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, status: true, totalCents: true, customerSnapshot: true, shippingSelected: true } });
  if (!order) throw new NotFoundError("Pedido");
  if (order.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
  if (order.totalCents <= 0) throw new ConflictError("Este pedido não tem valor a pagar online. Fale conosco.", "payment");
  // R-73: frete "a combinar" (pedido de orçamento antigo, ou checkout com `allow_unquoted_shipping` ligado) — o total não
  // tem o frete e o pedido não tem edição de frete: pagar só a mercadoria, nunca
  if ((order.shippingSelected as { priceStatus?: unknown } | null)?.priceStatus === "not_quoted")
    throw new ConflictError("O frete deste pedido ainda não foi definido, então o pagamento online não está disponível. Fale conosco pelo WhatsApp para combinar o frete e concluir a compra.", "shipping");
  const methods: CheckoutProMethod[] = [...checkoutProConfig.methods];

  let recusadas: GuestHoldOver[] = [];   // R-230: o rastro da recusa é gravado depois da transação, sem pedir outra conexão com ela aberta
  const claimed = await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
    // LGPD, PR-L2 (A-M2 da revisão do #99): sob a trava do pedido — titular removido nunca recebe sessão de pagamento
    await assertOrderPayable(order.id, tx);
    const existing = await tx.checkoutSession.findFirst({ where: blockingSessionWhere(order.id) });
    if (existing) return { existing, session: null };
    if (locked.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
    // R-89: pagamento vivo OU cobrança retida em andamento (inclusive de sessão já encerrada) → nada de sessão nova
    if (await chargeInProgress(order.id, tx)) throw new LivePaymentAttemptError();
    const stock = await allocateOrderStock(tx, order.id, "reserve", { releaseExpiredAt: now });
    if (stock.shortfall.length) throw new StockUnavailableForPaymentError();
    // R-180: reserva vencida realocada de pedido sem conta passa pelo mesmo teto do checkout (a transação desfaz a realocação)
    const overHold = await guestReacquireExceeded(tx, order.id, stock.reacquired);
    if (overHold.length) { recusadas = overHold; throw new StockUnavailableForPaymentError(); }
    // revisão do PR #9 (achado 1): vigência da preferência = reserva de estoque (decisão do dono), SEM extensão — o link
    // nunca vale além da reserva ATIVA mais curta do pedido (reserva realocada agora vale os 30 min inteiros)
    const held = await tx.stockReservation.findFirst({ where: { orderId: order.id, status: "active" }, orderBy: { expiresAt: "asc" }, select: { expiresAt: true } });
    const fullTerm = new Date(now.getTime() + checkoutProConfig.termMinutes * 60_000);
    const termEndsAt = held && held.expiresAt < fullTerm ? held.expiresAt : fullTerm;
    if (termEndsAt.getTime() - now.getTime() < checkoutProConfig.minTermSeconds * 1000) throw new ReservationEndingError(termEndsAt);
    if (stock.reacquired.length) await audit({ actorType: "system", action: "order.stock.reacquired_for_payment", entityType: "order", entityId: order.id, after: { items: stock.reacquired, via: "checkout_pro" } }, tx);
    const id = randomUUID();
    const session = await tx.checkoutSession.create({ data: {
      id, orderId: order.id, gateway: gateway.id, state: "creating", amountCents: order.totalCents, methods,
      idempotencyKey: `cps-${id}`, externalReference: `INFS-${order.number}-${id}`,
      expectedEnvironment: setup.expected.environment, expectedAccountId: setup.expected.accountId,
      termEndsAt,
    } });
    await audit({ actorType: "customer", action: "checkout_session.create.requested", entityType: "checkout_session", entityId: id,
      after: { orderId: order.id, amountCents: order.totalCents, methods, externalReference: session.externalReference, expectedEnvironment: setup.expected.environment } }, tx);
    return { existing: null, session };
  }).finally(async () => { if (recusadas.length) await auditGuestHoldRefusal(recusadas, "payment_start"); });
  if (claimed.existing) {
    if (claimed.existing.state === "unknown") await reconcileCheckoutSession(claimed.existing.id, { trigger: "customer", now }).catch(() => undefined);
    return view(await db.checkoutSession.findUniqueOrThrow({ where: { id: claimed.existing.id } }), true, now, await chargeInProgress(order.id));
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
      title: `Pedido ${order.number}`, payerEmail: snap.email ?? null, methods, opensAt: now, termEndsAt: s.termEndsAt,
      // Pix gerado DENTRO do prazo ainda paga até 30 min depois dele (cauda aceita pelo dono — aprovação tardia, K2)
      pixExpiresAt: new Date(s.termEndsAt.getTime() + (checkoutProConfig.pixExpirationMinutes - checkoutProConfig.termMinutes) * 60_000), returnUrl: checkoutReturnUrl(order.id) });
  } catch (e) { error = e; }

  if (pref) await attachPreference(s.id, pref, "create", now);
  else if (error instanceof GatewayCallError && error.outcome === "not_executed") await failNotSent(s.id, error.code);
  else {
    const code = error instanceof GatewayCallError ? error.code : "unexpected_error";
    const moved = await db.checkoutSession.updateMany({ where: { id: s.id, state: "creating" },
      data: { state: "unknown", failureCode: code, nextReconcileAt: nextSessionReconcileAt(now, 0), nextDiscoveryAt: nextDiscoveryAt(s.createdAt, now) } });
    // o que o MP disse ao recusar (resumo LIMPO do adapter) — só diagnóstico; o estado continua unknown (resposta não prova nada)
    const providerError = error instanceof GatewayCallError ? error.detail : null;
    if (moved.count) await audit({ actorType: "system", action: "checkout_session.create.unknown", entityType: "checkout_session", entityId: s.id, after: { orderId: order.id, code, ...(providerError ? { providerError } : {}) } });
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
 *   match (+ link em host aceito) → `open`; mismatch/unverified → `env_mismatch` (sem link; continua bloqueando).
 */
async function attachPreference(id: string, pref: PreferenceResult, source: "create" | "reconcile", now: Date) {
  return db.$transaction(async (tx) => {
    const [s] = await tx.$queryRaw<{ state: string; external_reference: string; expected_environment: ExpectedEnvironment; expected_account_id: string; order_id: string; created_at: Date }[]>`
      SELECT state, external_reference, expected_environment, expected_account_id, order_id, created_at FROM checkout_sessions WHERE id = ${id}::uuid FOR UPDATE`;
    if (!s || !["creating", "unknown"].includes(s.state)) return { attached: false, reason: "not_pending" as const };
    const other = await tx.checkoutSession.findFirst({ where: { preferenceId: pref.preferenceId, id: { not: id } }, select: { id: true } });
    if (other) {
      await audit({ actorType: "system", action: "checkout_session.preference_conflict", entityType: "checkout_session", entityId: id, after: { preferenceId: pref.preferenceId, otherSessionId: other.id, source } }, tx);
      return { attached: false, reason: "preference_conflict" as const };
    }
    const expected: ExpectedSetup = { environment: s.expected_environment, accountId: s.expected_account_id, siteId: checkoutProConfig.expectedSiteId };
    let check = evaluatePreference(expected, pref);
    if (pref.externalReference !== s.external_reference) check = { check: "mismatch", detail: `reference_mismatch,${check.detail}` };
    if (check.check === "match" && !isAllowedCheckoutUrl(pref.checkoutUrl)) check = { check: "unverified", detail: pref.checkoutUrl ? "checkout_url_not_allowed" : "checkout_url_missing" };
    const ok = check.check === "match";
    await tx.checkoutSession.update({ where: { id }, data: {
      state: ok ? "open" : "env_mismatch", preferenceId: pref.preferenceId, checkoutUrl: ok ? pref.checkoutUrl : null,
      observedCollectorId: pref.collectorId?.slice(0, 40) ?? null, observedLiveMode: pref.liveMode,
      envCheck: check.check, envCheckDetail: check.detail.slice(0, 120), nextReconcileAt: null, lastReconcileCode: source === "reconcile" ? "found" : null,
      nextDiscoveryAt: nextDiscoveryAt(s.created_at, now),
    } });
    await audit({ actorType: "system", action: ok ? "checkout_session.opened" : "checkout_session.env_mismatch", entityType: "checkout_session", entityId: id,
      after: { orderId: s.order_id, preferenceId: pref.preferenceId, envCheck: check.check, detail: check.detail, observedLiveMode: pref.liveMode, source, at: now.toISOString() } }, tx);
    return { attached: true, reason: check.check };
  });
}

/**
 * Observação POSTERIOR de ambiente divergente (busca de preferência com `live_mode`, cobrança/merchant order): a sessão
 * aberta deixa de entregar link (`env_mismatch`). Nunca libera nada — continua bloqueando e é pendência visível.
 */
export async function markSessionEnvironmentMismatch(id: string, detail: string, source: string) {
  const rows = await db.$queryRaw<{ id: string; order_id: string }[]>`
    UPDATE checkout_sessions SET state = 'env_mismatch', checkout_url = NULL, env_check = 'mismatch', env_check_detail = ${detail.slice(0, 120)}
     WHERE id = ${id}::uuid AND state IN ('open','term_elapsed') AND preference_id IS NOT NULL RETURNING id, order_id`;
  if (rows.length) await audit({ actorType: "system", action: "checkout_session.env_mismatch", entityType: "checkout_session", entityId: id, after: { orderId: rows[0].order_id, detail, source } });
  return rows.length > 0;
}

// ------------------------------------------------------------------ descoberta da PREFERÊNCIA (sessão com resultado desconhecido)
export type SessionReconcileResult = { status: "attached" | "unknown" | "skipped"; code: string };
/**
 * Consulta o gateway pela referência EXCLUSIVA da sessão (nunca cria preferência). `creating` antigo é tratado como
 * `unknown`. 1 preferência com a referência → anexa; >1 → não escolhe (continua `unknown`, auditado); nenhuma → continua
 * `unknown` (busca sem garantia de consistência — K1); consulta falhou → nada muda. Claim atômico com intervalo mínimo.
 * As COBRANÇAS da sessão `unknown` são procuradas pela mesma referência na descoberta de cobranças (independe da preferência).
 */
export async function reconcileCheckoutSession(id: string, o: { trigger: "job" | "customer" | "manual"; now?: Date }): Promise<SessionReconcileResult> {
  const now = o.now ?? new Date();
  const c = checkoutProConfig.reconcile;
  const cooldown = new Date(now.getTime() - c.cooldownSeconds * 1000);
  const stale = new Date(now.getTime() - c.staleCreatingMinutes * 60_000);
  // revisão do PR #9 (achado 2): sessão que sai de `creating` (o processo caiu durante o POST) também entra na descoberta
  // periódica de COBRANÇAS — dinheiro possivelmente recebido nunca deixa de ser seguido, mesmo sem achar a preferência (K1)
  const firstDiscovery = new Date(now.getTime() + checkoutProConfig.discovery.steps[0].everyMinutes * 60_000);
  const claimed = await db.$queryRaw<{ reconcile_attempts: number; external_reference: string; expected_environment: ExpectedEnvironment }[]>`
    UPDATE checkout_sessions SET state = 'unknown', failure_code = COALESCE(failure_code, 'stale_creating'),
        last_reconciled_at = ${now}, reconcile_attempts = reconcile_attempts + 1,
        next_discovery_at = CASE WHEN state = 'creating' THEN COALESCE(next_discovery_at, ${firstDiscovery}) ELSE next_discovery_at END
     WHERE id = ${id}::uuid AND (state = 'unknown' OR (state = 'creating' AND created_at < ${stale}))
       AND (last_reconciled_at IS NULL OR last_reconciled_at < ${cooldown})
       AND (${o.trigger}::text <> 'job' OR state = 'creating' OR next_reconcile_at IS NULL OR next_reconcile_at <= ${now})
    RETURNING reconcile_attempts, external_reference, expected_environment`;
  if (!claimed.length) return { status: "skipped", code: "not_due" };
  const { reconcile_attempts: attempts, external_reference: ref, expected_environment: environment } = claimed[0];
  const keep = async (code: string) => {
    await db.checkoutSession.updateMany({ where: { id, state: "unknown" }, data: { lastReconcileCode: code, nextReconcileAt: nextSessionReconcileAt(now, attempts) } });
    if (code === "multiple_found" || o.trigger === "manual")
      await audit({ actorType: "system", action: "checkout_session.reconcile.inconclusive", entityType: "checkout_session", entityId: id, after: { code, trigger: o.trigger } });
    return { status: "unknown" as const, code };
  };
  let found: PreferenceResult[];
  try { found = (await checkoutProGatewayFor(environment).findPreferencesByReference(ref)).filter((p) => p.externalReference === ref); }
  catch (e) { return keep(e instanceof GatewayCallError ? `query_${e.code}` : e instanceof ExternalContractNotProvenError ? "contract_k1" : "query_failed"); }
  if (found.length > 1) return keep("multiple_found");
  if (!found.length) return keep("not_found_yet");
  const a = await attachPreference(id, found[0], "reconcile", now);
  if (!a.attached) return keep(a.reason);
  return { status: "attached", code: a.reason };
}

/** Job: descoberta das PREFERÊNCIAS de sessões desconhecidas, lote limitado. */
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
 * Cancelamento do pedido: pede o FIM DA VIGÊNCIA da preferência (melhor esforço). Isso NÃO encerra a sessão — o efeito sobre
 * pagamentos ainda possíveis é K2; pagamento posterior vira exceção `paid_on_cancelled_order` pela liquidação existente.
 */
export async function requestSessionExpiration(id: string, now = new Date()) {
  const s = await db.checkoutSession.findUnique({ where: { id }, select: { preferenceId: true, expectedEnvironment: true, state: true, orderId: true } });
  if (!s?.preferenceId || !BLOCKING.includes(s.state)) return { requested: false, code: "no_preference" };
  let code = "requested";
  try { await checkoutProGatewayFor(s.expectedEnvironment as ExpectedEnvironment).expirePreference(s.preferenceId, now); }
  catch (e) { code = e instanceof GatewayCallError ? `${e.outcome}_${e.code}` : "request_failed"; }
  await db.checkoutSession.update({ where: { id }, data: { expireRequestedAt: now, expireRequestCode: code.slice(0, 60) } });
  await audit({ actorType: "system", action: "checkout_session.expire_requested", entityType: "checkout_session", entityId: id, after: { orderId: s.orderId, code } });
  return { requested: code === "requested", code };
}

/**
 * Encerramento COMPROVADO. Bloqueado enquanto K2 não estiver comprovado — e, mesmo depois, exige evidência gravada (expiração
 * lida de volta + cobranças conhecidas e descobertas em estado final) e política de substituição aprovada.
 */
export async function closeCheckoutSessionProven(): Promise<never> {
  requireContract("K2", contracts());
  throw new ExternalContractNotProvenError("K2");   // implementação depois de K2 + política de substituição aprovada
}

/** Indicadores (readiness/painel): sessões que exigem atenção humana — só de pedidos ainda aguardando pagamento ou cancelados. */
export async function checkoutSessionAttentionCounts() {
  const rows = await db.$queryRaw<{ state: string; n: number }[]>`
    SELECT s.state, count(*)::int AS n FROM checkout_sessions s JOIN orders o ON o.id = s.order_id
     WHERE (s.state IN ('creating','unknown','env_mismatch') AND o.status IN ('awaiting_payment','cancelled'))
        OR (s.state = 'term_elapsed' AND o.status = 'awaiting_payment') GROUP BY s.state`;
  const n = (s: string) => rows.find((r) => r.state === s)?.n ?? 0;
  return { unknown: n("unknown") + n("creating"), envMismatch: n("env_mismatch"), termElapsed: n("term_elapsed") };
}

/** Estado público da sessão do pedido (cliente). Sem dados internos: estado, link entregável e prazo. */
/**
 * O Checkout Pro é OFERECIDO para pedido novo (fonte única — página do pedido e etapa "Pagamento" do checkout): flag +
 * ambiente/conta esperados e, em produção, sem bloqueios (K1/K6). Só configuração: não consulta banco nem gateway.
 */
export function checkoutProOffered() {
  const setup = checkoutProSetup();
  return setup.enabled && productionBlockers(setup.expected.environment).length === 0;
}
export async function getCheckoutProPublicState(orderId: string, now = new Date()) {
  const s = await db.checkoutSession.findFirst({ where: { orderId, state: { not: "failed" } }, orderBy: { createdAt: "desc" } });
  const lastFailed = s ? null : await db.checkoutSession.findFirst({ where: { orderId, state: "failed" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const inProgress = await chargeInProgress(orderId);   // R-89: com cobrança em andamento, nenhum link
  return {
    enabled: checkoutProOffered(),
    session: s ? { state: s.state as CheckoutSessionState, checkoutUrl: inProgress ? null : deliverableUrl(s, now), termEndsAt: s.termEndsAt } : null,
    lastAttemptFailed: !!lastFailed,
    chargeInProgress: inProgress,
  };
}
