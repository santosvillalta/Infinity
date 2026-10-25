/**
 * CHECKOUT PRO — COBRANÇAS das sessões. Uma sessão (preferência) gera zero, uma ou várias cobranças no Mercado Pago.
 *
 * Fonte de verdade: SEMPRE a consulta autenticada POR ID (`GET /v1/payments/{id}`). Corpo de webhook, parâmetros do retorno do
 * navegador (inclusive `status`) e resultados de busca só apontam candidatos — nunca decidem status, valor nem vínculo.
 *
 * Validação antes de qualquer efeito (nunca por valor/data):
 *   identidade — `external_reference` EXATA da sessão, ou merchant order da MESMA preferência (os dois, se presentes, concordam);
 *   conta recebedora (`collector_id`) = conta esperada da sessão; ambiente observado (`live_mode`/`is_test`) × valor homologado
 *   (K6); moeda BRL; valor = valor da sessão (K7); meio = cartão de crédito ou débito, saldo do Mercado Pago ou Pix (K8, CP-07).
 * Passou → UMA linha em `payments` por id externo (índice único + lock do pedido: webhook, retorno e job concorrentes convergem
 * na mesma linha) ligada à sessão, e a situação segue pela máquina existente (`applyPaymentStatus`: liquidação única, exceção
 * para aprovação adicional/pedido cancelado, estoque, estorno com prova). Não passou → `checkout_charge_observations` com
 * `held_*`: pendência visível, SEM efeito financeiro e sem estorno automático.
 *
 * Situação do gateway → domínio (conservador): disputa (`in_mediation`, `charged_back`) NÃO muda o status (K4) — marca
 * disputa aberta e bloqueia expedição; status desconhecido não faz nada; regressão de estado conhecido é recusada
 * (`applyPaymentStatus`, guarda de cobrança da sessão).
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { canAccessOrder, type OrderAccess } from "@/modules/orders/order-access";
import { checkoutProConfig, type ExpectedEnvironment } from "@config/checkout-pro";
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { GatewayCallError } from "./ports/payment-gateway";
import type { ProviderCharge, ProviderMerchantOrder } from "./ports/checkout-pro-gateway";
import {
  checkoutProGatewayFor, configuredEnvironment, evaluateObservedEnvironment, openCheckoutSession, markElapsedCheckoutSessions, markSessionEnvironmentMismatch, nextDiscoveryAt,
  observedValues, reconcileCheckoutSession, reconcilePendingCheckoutSessions,
} from "./checkout-sessions.service";
import { applyPaymentStatus } from "./payments.service";
import { reconcileRefundsForPayment } from "./refunds.service";

export type ChargeSource = "webhook" | "return" | "job" | "merchant_order" | "customer" | "manual" | "cancel";
export type ChargeVerdict = "linked" | "held_identity" | "held_account" | "held_environment" | "held_currency" | "held_amount" | "held_method" | "held_conflict";

// ------------------------------------------------------------------ tradução (pura)
export type ProviderStatusTranslation = { kind: "status"; status: PaymentStatus } | { kind: "dispute" } | { kind: "unknown" };
/**
 * Texto do gateway → domínio. Só o que tem semântica estável; disputa e desconhecido NUNCA viram status (e nunca regridem um
 * estado conhecido). `charged_back` × `status_detail`/`coverage_applied` não é contrato comprovado (K4): fica como disputa.
 */
export function translateProviderStatus(status: string | null): ProviderStatusTranslation {
  switch (status) {
    case "pending": return { kind: "status", status: "pending" };
    case "authorized": case "in_process": return { kind: "status", status: "in_analysis" };
    case "approved": return { kind: "status", status: "approved" };
    case "rejected": return { kind: "status", status: "rejected" };
    case "cancelled": return { kind: "status", status: "cancelled" };
    case "refunded": return { kind: "status", status: "refunded" };
    case "in_mediation": case "charged_back": return { kind: "dispute" };
    default: return { kind: "unknown" };
  }
}

export type SessionForCharge = { id: string; orderId: string; externalReference: string; preferenceId: string | null; amountCents: number; expectedAccountId: string; expectedEnvironment: string; state: string };
export type ChargeValidation = { correlated: false } | { correlated: true; verdict: ChargeVerdict; detail: string; method: PaymentMethod | null };

/** Meio da cobrança → método do domínio, só para os aceitos (`checkoutProConfig.acceptedCharges`: crédito, débito, saldo, Pix). */
export function acceptedMethod(c: Pick<ProviderCharge, "paymentTypeId" | "paymentMethodId">): PaymentMethod | null {
  for (const a of checkoutProConfig.acceptedCharges) {
    if (c.paymentTypeId !== a.paymentTypeId) continue;
    if ("paymentMethodId" in a && c.paymentMethodId !== a.paymentMethodId) continue;
    return a.method;
  }
  return null;
}

/** Validação completa da cobrança contra a SESSÃO (pura). Ordem: identidade → conta → ambiente → moeda → valor → meio. */
export function validateCharge(s: SessionForCharge, c: ProviderCharge, mos: ProviderMerchantOrder[] = [], observed = observedValues()): ChargeValidation {
  const refOk = c.externalReference === s.externalReference;
  const moById = c.merchantOrderId ? mos.find((m) => m.id === c.merchantOrderId) ?? null : null;
  const mo = moById && !!s.preferenceId && moById.preferenceId === s.preferenceId ? moById : null;
  if (!refOk && !mo) return { correlated: false };
  const held = (verdict: ChargeVerdict, detail: string): ChargeValidation => ({ correlated: true, verdict, detail, method: acceptedMethod(c) });
  if (!refOk) return held("held_identity", c.externalReference == null ? "reference_missing_mo_only" : "reference_mismatch");
  // a merchant order da cobrança é de OUTRA preferência: referência e preferência discordam → não decide
  if (moById && s.preferenceId && moById.preferenceId != null && moById.preferenceId !== s.preferenceId) return held("held_identity", "merchant_order_other_preference");
  if (moById && moById.externalReference != null && moById.externalReference !== s.externalReference) return held("held_identity", "merchant_order_reference_mismatch");
  if (c.collectorId !== s.expectedAccountId) return held("held_account", c.collectorId == null ? "collector_missing" : "collector_mismatch");
  if (moById && moById.collectorId != null && moById.collectorId !== s.expectedAccountId) return held("held_account", "merchant_order_collector_mismatch");
  const envCheck = evaluateObservedEnvironment(s.expectedEnvironment as ExpectedEnvironment, { liveMode: c.liveMode, ...(moById ? { isTest: moById.isTest } : {}) }, observed);
  if (!envCheck.allowed) return held("held_environment", envCheck.detail);
  if (c.currencyId !== checkoutProConfig.currency) return held("held_currency", c.currencyId ?? "currency_missing");
  if (c.amountCents == null || c.amountCents !== s.amountCents) return held("held_amount", `expected_${s.amountCents}_got_${c.amountCents ?? "none"}`);
  const method = acceptedMethod(c);
  if (!method) return held("held_method", `${c.paymentTypeId ?? "?"}:${c.paymentMethodId ?? "?"}`);
  return { correlated: true, verdict: "linked", detail: envCheck.check === "match" ? "ok" : `ok_homologation_${envCheck.detail}`, method };
}

// ------------------------------------------------------------------ registro de UMA cobrança
export type RegisterResult = { outcome: "linked" | "held" | "not_correlated" | "stale"; verdict?: ChargeVerdict; detail?: string; paymentId?: string | null; created?: boolean; applied?: boolean };
const sessionSelect = { id: true, orderId: true, externalReference: true, preferenceId: true, amountCents: true, expectedAccountId: true, expectedEnvironment: true, state: true, gateway: true } as const;

/** Ponto de pausa determinístico (só testes): depois de gravar a observação e ANTES de aplicar o status. */
let chargeBarrier: ((stage: "registered") => Promise<void>) | null = null;
export function setChargeBarrierForTests(fn: typeof chargeBarrier) {
  if (fn && isProductionRuntime()) throw new Error("setChargeBarrierForTests é só para testes");
  chargeBarrier = fn;
}

/**
 * Disputa da observação nova a partir da anterior (pura). Abre/escalona com evidência de disputa; ENCERRA só com evidência
 * VÁLIDA E ATUAL — mediação (`in_mediation`) resolvida com status conhecido (`approved`/`refunded`) e `date_last_updated`
 * posterior ao da última evidência de disputa — e SÓ sobre cobrança VALIDADA: a observação anterior e a nova precisam estar
 * `linked` (`validated`). Resposta divergente (`held_*`) ou retenção persistente mantêm a disputa (e o bloqueio de estorno novo).
 * Contestação (`charged_back`) não encerra sozinha (K4); status desconhecido, ausência de data do provedor ou data não posterior
 * mantêm a disputa. Mesma regra repetida no trigger do banco (20261018 + 20261019).
 */
export function nextDispute(prev: { disputeOpen: boolean; disputeKind: string | null; disputeOpenedAt: Date | null; disputeProviderUpdatedAt: Date | null; verdict: string } | null,
  tr: ProviderStatusTranslation, providerStatus: string | null, providerUpdatedAt: Date | null, now: Date, validated: boolean) {
  if (tr.kind === "dispute") {
    const kind = prev?.disputeOpen && prev.disputeKind === "charged_back" ? "charged_back" : providerStatus === "charged_back" ? "charged_back" : "in_mediation";
    return { disputeOpen: true, disputeKind: kind, disputeOpenedAt: prev?.disputeOpen ? prev.disputeOpenedAt : now,
      disputeProviderUpdatedAt: providerUpdatedAt ?? prev?.disputeProviderUpdatedAt ?? null, closed: false, closeUnproven: false };
  }
  if (!prev?.disputeOpen) return { disputeOpen: false, disputeKind: prev?.disputeKind ?? null, disputeOpenedAt: prev?.disputeOpenedAt ?? null, disputeProviderUpdatedAt: prev?.disputeProviderUpdatedAt ?? null, closed: false, closeUnproven: false };
  const closable = validated && prev.verdict === "linked" && prev.disputeKind === "in_mediation" && tr.kind === "status" && (tr.status === "approved" || tr.status === "refunded")
    && !!providerUpdatedAt && !!prev.disputeProviderUpdatedAt && providerUpdatedAt.getTime() > prev.disputeProviderUpdatedAt.getTime();
  return { disputeOpen: !closable, disputeKind: prev.disputeKind, disputeOpenedAt: prev.disputeOpenedAt, disputeProviderUpdatedAt: prev.disputeProviderUpdatedAt, closed: closable, closeUnproven: !closable };
}

/**
 * Registra a cobrança consultada POR ID para a sessão. Sob lock do PEDIDO (ordem orders → payments → observações): concorrência
 * entre webhook, retorno e job = uma linha de pagamento por id externo. Id já ligado a OUTRA sessão/cobrança direta = conflito
 * (`held_conflict`), nunca sobrescrito.
 *
 * ATUALIDADE (revisão do PR #9): `queriedAt` = quando ESTA consulta começou (antes do GET). Uma consulta que começou antes da
 * última gravada, ou cujo `date_last_updated` é anterior ao gravado, é ANTIGA: nada é gravado nem aplicado. A chamada externa
 * nunca segura lock; a ordem é decidida sob o lock do pedido, na gravação. Depois do commit, a situação vai para
 * `applyPaymentStatus` com a VERSÃO gravada: se outra observação (mais nova) foi gravada no meio — retenção, disputa, outro
 * status —, a aplicação é descartada. Queda entre gravar e aplicar: a próxima consulta grava versão nova e aplica.
 */
export async function registerCharge(sessionId: string, c: ProviderCharge, source: ChargeSource, ctx: { merchantOrders?: ProviderMerchantOrder[]; queriedAt: Date }): Promise<RegisterResult> {
  const s = await db.checkoutSession.findUnique({ where: { id: sessionId }, select: sessionSelect });
  if (!s) throw new NotFoundError("Sessão de pagamento");
  // a merchant order da cobrança entra SEMPRE na validação (consultada por id se ainda não veio): referência e preferência
  // precisam concordar. Falha na consulta = inconclusivo (lança; a próxima rodada tenta de novo) — nunca liga sem conferir
  const mos = [...(ctx.merchantOrders ?? [])];
  if (c.merchantOrderId && !mos.some((m) => m.id === c.merchantOrderId)) mos.push(await checkoutProGatewayFor(s.expectedEnvironment as ExpectedEnvironment).getMerchantOrder(c.merchantOrderId));
  const v = validateCharge(s, c, mos);
  if (!v.correlated) return { outcome: "not_correlated" };
  const tr = translateProviderStatus(c.status);
  const queriedAt = ctx.queriedAt;
  const r = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${s.orderId}::uuid FOR UPDATE`;
    const prev = await tx.checkoutChargeObservation.findUnique({ where: { externalId: c.externalId } });
    // consulta ANTIGA (começou antes da gravada, ou o provedor diz que é anterior): não sobrescreve nada nem aplica nada
    if (prev && ((prev.queriedAt && queriedAt.getTime() < prev.queriedAt.getTime())
      || (prev.providerUpdatedAt && c.providerUpdatedAt && c.providerUpdatedAt.getTime() < prev.providerUpdatedAt.getTime()))) {
      await audit({ actorType: "system", action: "checkout_charge.stale_observation_ignored", entityType: "checkout_session", entityId: s.id,
        after: { externalId: c.externalId, source, queriedAt: queriedAt.toISOString(), storedQueriedAt: prev.queriedAt?.toISOString() ?? null, providerStatus: c.status } }, tx);
      return { stale: true as const };
    }
    let verdict = v.verdict; let detail = v.detail;
    const existing = await tx.payment.findUnique({ where: { externalId: c.externalId }, select: { id: true, checkoutSessionId: true } });
    let paymentId: string | null = null;
    if (existing && existing.checkoutSessionId !== s.id) { verdict = "held_conflict"; detail = existing.checkoutSessionId ? "linked_to_other_session" : "direct_payment_same_id"; }
    else if (existing) paymentId = existing.id;
    if (prev && prev.sessionId && prev.sessionId !== s.id) { verdict = "held_conflict"; detail = "observed_for_other_session"; }
    // retenção sobre cobrança JÁ ligada a pagamento é persistente: evidência nova "boa" não desfaz sozinha (revisão humana)
    if (prev?.paymentId && prev.verdict !== "linked" && verdict === "linked") { verdict = prev.verdict as ChargeVerdict; detail = prev.verdictDetail ?? "held_sticky"; }
    // CP-07: retenção por MEIO também é persistente — a cobrança chegou quando o meio não era aceito (ex.: saldo antes de
    // 26/10/2026, pedido nº 2): a regra nova não liga nem paga o pedido sozinha; fica para revisão humana (estorno no painel).
    // O detalhe passa a dizer que é a trava (não "meio não aceito"), com trilha na primeira vez (revisão do #149, M-1).
    if (prev?.verdict === "held_method" && verdict === "linked") {
      const STICKY = "held_sticky_method:";
      const first = !prev.verdictDetail?.startsWith(STICKY);
      verdict = "held_method"; detail = first ? `${STICKY}${prev.verdictDetail ?? "?"}`.slice(0, 200) : prev.verdictDetail!;
      if (first) await audit({ actorType: "system", action: "checkout_charge.held_sticky", entityType: "checkout_session", entityId: s.id,
        after: { externalId: c.externalId, verdict, wouldBe: "linked", method: v.method, previousDetail: prev.verdictDetail, source } }, tx);
    }
    let created = false;
    if (verdict === "linked" && !paymentId) {
      const id = randomUUID();
      await tx.payment.create({ data: { id, orderId: s.orderId, gateway: s.gateway, method: v.method!, status: "pending", amountCents: s.amountCents,
        installments: c.installments ?? 1, externalId: c.externalId, checkoutSessionId: s.id, creationStatus: "created",
        cardBrand: v.method === "credit_card" || v.method === "debit_card" ? c.paymentMethodId?.slice(0, 40) ?? null : null } });
      paymentId = id; created = true;
      await audit({ actorType: "system", action: "payment.created", entityType: "payment", entityId: id,
        after: { orderId: s.orderId, externalId: c.externalId, source: `checkout_pro_${source}`, checkoutSessionId: s.id, method: v.method, amountCents: s.amountCents } }, tx);
      if (s.state === "failed") await audit({ actorType: "system", action: "checkout_session.failed_but_charged", entityType: "checkout_session", entityId: s.id, after: { externalId: c.externalId } }, tx);
    }
    const keepLink = verdict !== "held_conflict" ? (paymentId ?? prev?.paymentId ?? null) : (prev?.sessionId === s.id ? prev.paymentId : null);
    const now = new Date();
    const d = nextDispute(prev, tr, c.status, c.providerUpdatedAt, now, verdict === "linked");
    const data = {
      verdict, verdictDetail: detail.slice(0, 200), providerStatus: c.status?.slice(0, 40) ?? null, statusDetail: c.statusDetail?.slice(0, 80) ?? null,
      externalReference: c.externalReference?.slice(0, 64) ?? null, merchantOrderId: c.merchantOrderId, collectorId: c.collectorId?.slice(0, 40) ?? null,
      currencyId: c.currencyId?.slice(0, 8) ?? null, amountCents: c.amountCents, liveMode: c.liveMode,
      isTest: mos.find((m) => m.id === c.merchantOrderId)?.isTest ?? prev?.isTest ?? null,
      paymentTypeId: c.paymentTypeId?.slice(0, 40) ?? null, paymentMethodId: c.paymentMethodId?.slice(0, 40) ?? null,
      installments: c.installments != null && c.installments >= 1 && c.installments <= 99 ? c.installments : null,
      disputeOpen: d.disputeOpen, disputeKind: d.disputeKind, disputeOpenedAt: d.disputeOpenedAt, disputeProviderUpdatedAt: d.disputeProviderUpdatedAt,
      queriedAt, providerUpdatedAt: c.providerUpdatedAt ?? prev?.providerUpdatedAt ?? null, lastSource: source, lastObservedAt: now,
    };
    const row = prev
      ? await tx.checkoutChargeObservation.update({ where: { externalId: c.externalId }, data: { ...data, observations: { increment: 1 },
          ...(prev.sessionId ? {} : { sessionId: verdict === "held_conflict" ? null : s.id, orderId: verdict === "held_conflict" ? null : s.orderId }),
          ...(prev.paymentId ? {} : { paymentId: keepLink }) }, select: { version: true } })
      : await tx.checkoutChargeObservation.create({ data: { ...data, externalId: c.externalId, firstSource: source,
          sessionId: verdict === "held_conflict" ? null : s.id, orderId: verdict === "held_conflict" ? null : s.orderId, paymentId: keepLink }, select: { version: true } });
    if (!prev || prev.verdict !== verdict || prev.disputeOpen !== data.disputeOpen)
      await audit({ actorType: "system", action: verdict !== "linked" ? "checkout_charge.held" : data.disputeOpen ? "checkout_charge.dispute_open" : d.closed ? "checkout_charge.dispute_closed" : "checkout_charge.linked",
        entityType: "checkout_session", entityId: s.id, after: { externalId: c.externalId, verdict, detail, providerStatus: c.status, statusDetail: c.statusDetail, source, disputeKind: d.disputeKind } }, tx);
    else if (d.closeUnproven && tr.kind !== "dispute")
      await audit({ actorType: "system", action: "checkout_charge.dispute_close_unproven", entityType: "checkout_session", entityId: s.id,
        after: { externalId: c.externalId, providerStatus: c.status, providerUpdatedAt: c.providerUpdatedAt?.toISOString() ?? null, disputeKind: d.disputeKind } }, tx);
    return { stale: false as const, verdict, detail, paymentId: verdict === "linked" ? paymentId : null, created, version: row.version };
  });
  if (r.stale) return { outcome: "stale" };
  await chargeBarrier?.("registered");
  let applied = false;
  if (r.verdict === "linked" && r.paymentId) {
    if (tr.kind === "status") {
      const out = await applyPaymentStatus(r.paymentId, tr.status, { source: source === "webhook" || source === "merchant_order" ? "webhook" : "poll", feeCents: c.feeCents, netCents: c.netCents, raw: c.raw,
        confirmation: { externalId: c.externalId, status: tr.status, amountCents: c.amountCents, via: source === "webhook" || source === "merchant_order" ? "webhook_query" : "poll_query" },
        checkoutObservation: { externalId: c.externalId, version: r.version } });
      applied = !out.superseded;
    }
    // o aviso/consulta é evidência nova para estornos sem resultado final (só consulta; nunca cria estorno)
    await reconcileRefundsForPayment(r.paymentId).catch(() => undefined);
  } else if (r.verdict === "held_environment" || r.verdict === "held_account") {
    // live_mode/conta observados divergentes numa cobrança = a preferência também está no ambiente errado: sem link
    await markSessionEnvironmentMismatch(s.id, `${r.verdict}:${r.detail}`, `charge_${source}`).catch(() => undefined);
  }
  return { outcome: r.verdict === "linked" ? "linked" : "held", verdict: r.verdict, detail: r.detail, paymentId: r.paymentId, created: r.created, applied };
}

// ------------------------------------------------------------------ descoberta das cobranças de uma sessão
export type DiscoveryResult = { status: "done" | "skipped"; code: string; candidates: number; linked: number; held: number; stale: number; errors: number; complete: boolean };
/**
 * Descoberta (só CONSULTA): candidatos = cobranças com a referência EXATA (busca de pagamentos, todas as páginas até o teto)
 * + pagamentos das merchant orders da MESMA preferência + dicas (retorno/webhook). Cada candidato é consultado POR ID e
 * registrado com validação. Lista incompleta ou consulta falha = inconclusiva (nada se conclui da ausência). Claim atômico com
 * intervalo mínimo; o job segue a agenda por idade (`nextDiscoveryAt`); dicas são consultadas mesmo sem claim.
 */
export async function discoverSessionCharges(sessionId: string, o: { trigger: "job" | "customer" | "manual" | "webhook" | "return" | "cancel"; now?: Date; hintChargeIds?: string[]; merchantOrders?: ProviderMerchantOrder[] }): Promise<DiscoveryResult> {
  const now = o.now ?? new Date();
  const cooldown = new Date(now.getTime() - checkoutProConfig.discovery.cooldownSeconds * 1000);
  const claimed = await db.$queryRaw<{ id: string }[]>`
    UPDATE checkout_sessions SET last_discovered_at = ${now}, discovery_attempts = discovery_attempts + 1
     WHERE id = ${sessionId}::uuid AND state <> 'failed' AND (last_discovered_at IS NULL OR last_discovered_at < ${cooldown})
       AND (${o.trigger}::text <> 'job' OR (next_discovery_at IS NOT NULL AND next_discovery_at <= ${now}))
    RETURNING id`;
  const s = await db.checkoutSession.findUnique({ where: { id: sessionId }, select: { ...sessionSelect, createdAt: true } });
  if (!s) throw new NotFoundError("Sessão de pagamento");
  const hints = (o.hintChargeIds ?? []).filter((x) => /^\d{1,20}$/.test(x));
  // gatilho de PESSOA (cliente, retorno, painel) dentro do intervalo mínimo: as cobranças JÁ conhecidas da sessão que ainda não
  // são finais são reconsultadas por id (o "Verificar agora" logo após o retorno precisa refletir a aprovação). A busca ampla
  // continua com o intervalo; o volume continua limitado pelo limite por pedido das ações do cliente
  if (!claimed.length && o.trigger !== "job") {
    const open = await db.payment.findMany({ where: { checkoutSessionId: sessionId, status: { in: ["pending", "in_analysis"] } }, select: { externalId: true } });
    for (const p of open) if (p.externalId && !hints.includes(p.externalId)) hints.push(p.externalId);
  }
  const result: DiscoveryResult = { status: "done", code: "ok", candidates: 0, linked: 0, held: 0, stale: 0, errors: 0, complete: true };
  if (!claimed.length && !hints.length) return { ...result, status: "skipped", code: "not_due" };
  let gw;
  try { gw = checkoutProGatewayFor(s.expectedEnvironment as ExpectedEnvironment); }
  catch { return { ...result, status: "skipped", code: "gateway_unavailable" }; }

  const candidates = new Set<string>(hints);
  const mos: ProviderMerchantOrder[] = [...(o.merchantOrders ?? [])];
  const codes: string[] = [];
  if (claimed.length) {
    try { const r = await gw.searchChargeIdsByReference(s.externalReference); r.items.forEach((x) => candidates.add(x)); if (!r.complete) codes.push("payments_incomplete"); }
    catch (e) { codes.push(e instanceof GatewayCallError ? `payments_${e.code}` : "payments_query_failed"); }
    if (s.preferenceId) {
      try { const r = await gw.searchMerchantOrdersByPreference(s.preferenceId); for (const m of r.items) { mos.push(m); m.paymentIds.forEach((x) => candidates.add(x)); } if (!r.complete) codes.push("merchant_orders_incomplete"); }
      catch (e) { codes.push(e instanceof GatewayCallError ? `merchant_orders_${e.code}` : "merchant_orders_query_failed"); }
    }
  }
  // cobranças já conhecidas da sessão também são reconsultadas (estorno/disputa posteriores)
  if (claimed.length) for (const p of await db.checkoutChargeObservation.findMany({ where: { sessionId: s.id }, select: { externalId: true } })) candidates.add(p.externalId);
  result.candidates = candidates.size;
  for (const id of candidates) {
    try {
      const queriedAt = new Date();                                                // ANTES do GET (atualidade)
      const c = await gw.getCharge(id);
      const r = await registerCharge(s.id, c, o.trigger === "webhook" ? "webhook" : o.trigger === "return" ? "return" : o.trigger === "cancel" ? "cancel" : o.trigger === "job" ? "job" : o.trigger === "manual" ? "manual" : "customer", { merchantOrders: mos, queriedAt });
      if (r.outcome === "linked") result.linked += 1; else if (r.outcome === "held") result.held += 1;
      else if (r.outcome === "stale") result.stale += 1;
      else if (hints.includes(id)) await audit({ actorType: "system", action: "checkout_charge.hint_not_correlated", entityType: "checkout_session", entityId: s.id, after: { externalId: id, trigger: o.trigger } });
    } catch (e) { result.errors += 1; codes.push(e instanceof GatewayCallError ? `charge_${e.code}` : "charge_failed"); }
  }
  result.complete = !codes.length;
  result.code = codes.length ? [...new Set(codes)].join(",").slice(0, 60) : `ok:${result.linked}/${result.held}`;
  if (claimed.length) await db.checkoutSession.update({ where: { id: s.id }, data: { lastDiscoveryCode: result.code, nextDiscoveryAt: s.state === "failed" ? null : nextDiscoveryAt(s.createdAt, now) } });
  return result;
}

// ------------------------------------------------------------------ gatilhos externos (webhook, retorno, cliente, painel)
/** Limite por PEDIDO das ações do cliente (abrir, verificar, retorno): nenhuma vira consulta externa irrestrita. */
const customerLimiter = createRateLimiter(checkoutProConfig.customerRateLimit);
export class CheckoutProRateLimitedError extends ConflictError {
  constructor() { super("Muitas verificações seguidas. Aguarde um minuto — seu pagamento continua sendo confirmado automaticamente.", "rate"); this.name = "CheckoutProRateLimitedError"; }
}
/** `true` = dentro do limite (conta esta ação). */
export function customerActionAllowed(orderId: string) { return customerLimiter.hit(`checkout-pro:${orderId}`).allowed; }

/** Cliente: "Pagar com Mercado Pago" — acesso ao pedido (navegador que criou/comprovou, ou conta dona) + limite. */
export async function openCheckoutSessionAs(access: OrderAccess, orderId: string) {
  if (!(await canAccessOrder(orderId, access))) throw new NotFoundError("Pedido");
  if (!customerActionAllowed(orderId)) throw new CheckoutProRateLimitedError();
  return openCheckoutSession(orderId);
}

/**
 * Webhook `payment` (assinado) de cobrança do Checkout Pro: consulta POR ID, acha a sessão pela referência exata ou pela
 * merchant order da preferência e registra. Referência `INFS-` sem sessão local = pendência visível (sem efeito).
 */
export async function observeChargeById(externalId: string, source: ChargeSource, environment: ExpectedEnvironment | null = null) {
  const local = await db.payment.findUnique({ where: { externalId }, select: { checkoutSession: { select: { id: true, expectedEnvironment: true } } } });
  const envFor = (local?.checkoutSession?.expectedEnvironment as ExpectedEnvironment | undefined) ?? environment ?? configuredEnvironment();
  if (!envFor) return { handled: false as const, reason: "not_configured" };
  // sem gateway de Checkout Pro utilizável (ex.: produção sem K1) o webhook segue o fluxo da cobrança direta, intacto
  let gw;
  try { gw = checkoutProGatewayFor(envFor); } catch { return { handled: false as const, reason: "not_configured" }; }
  const queriedAt = new Date();                                                    // ANTES do GET (atualidade)
  const c = await gw.getCharge(externalId);
  let session = c.externalReference ? await db.checkoutSession.findUnique({ where: { externalReference: c.externalReference }, select: { id: true } }) : null;
  let mos: ProviderMerchantOrder[] = [];
  if (!session && c.merchantOrderId) {
    const mo = await gw.getMerchantOrder(c.merchantOrderId);
    mos = [mo];
    if (mo.preferenceId) session = await db.checkoutSession.findUnique({ where: { preferenceId: mo.preferenceId }, select: { id: true } });
  }
  if (!session && local?.checkoutSession) session = { id: local.checkoutSession.id };
  if (!session) {
    if (!c.externalReference?.startsWith("INFS-")) return { handled: false as const, reason: "not_checkout_pro" };
    await recordOrphanCharge(c, source, queriedAt);
    return { handled: true as const, reason: "session_not_found" };
  }
  const r = await registerCharge(session.id, c, source, { merchantOrders: mos, queriedAt });
  return { handled: true as const, reason: r.outcome, paymentId: r.paymentId ?? null };
}

/** Cobrança com referência de sessão que não existe aqui: dinheiro possivelmente recebido sem dono → visível, sem efeito. */
async function recordOrphanCharge(c: ProviderCharge, source: ChargeSource, queriedAt: Date) {
  // atualidade: uma consulta antiga não sobrescreve a mais nova (o WHERE do ON CONFLICT descarta)
  const rows = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO checkout_charge_observations (external_id, verdict, verdict_detail, provider_status, status_detail, external_reference, merchant_order_id, collector_id, currency_id, amount_cents, live_mode, payment_type_id, payment_method_id, first_source, last_source, queried_at, provider_updated_at)
    VALUES (${c.externalId}, 'held_identity', 'session_not_found', ${c.status?.slice(0, 40) ?? null}, ${c.statusDetail?.slice(0, 80) ?? null}, ${c.externalReference?.slice(0, 64) ?? null}, ${c.merchantOrderId},
            ${c.collectorId?.slice(0, 40) ?? null}, ${c.currencyId?.slice(0, 8) ?? null}, ${c.amountCents}, ${c.liveMode}, ${c.paymentTypeId?.slice(0, 40) ?? null}, ${c.paymentMethodId?.slice(0, 40) ?? null}, ${source}, ${source}, ${queriedAt}, ${c.providerUpdatedAt})
    ON CONFLICT (external_id) DO UPDATE SET provider_status = EXCLUDED.provider_status, status_detail = EXCLUDED.status_detail, last_source = EXCLUDED.last_source,
      queried_at = EXCLUDED.queried_at, provider_updated_at = COALESCE(EXCLUDED.provider_updated_at, checkout_charge_observations.provider_updated_at),
      last_observed_at = now(), observations = checkout_charge_observations.observations + 1
      WHERE checkout_charge_observations.session_id IS NULL
        AND (checkout_charge_observations.queried_at IS NULL OR EXCLUDED.queried_at >= checkout_charge_observations.queried_at)
        AND (checkout_charge_observations.provider_updated_at IS NULL OR EXCLUDED.provider_updated_at IS NULL OR EXCLUDED.provider_updated_at >= checkout_charge_observations.provider_updated_at)
    RETURNING id`;
  await audit({ actorType: "system", action: "checkout_charge.orphan", entityType: "checkout_charge_observation", entityId: rows[0]?.id ?? null, after: { externalId: c.externalId, externalReference: c.externalReference, source } });
}

/** Webhook `merchant_order` (assinado): consulta a merchant order POR ID e descobre as cobranças da sessão da preferência. */
export async function observeMerchantOrderById(id: string) {
  const envName = configuredEnvironment();
  if (!envName) return { handled: false as const, reason: "not_configured" };
  let gw;
  try { gw = checkoutProGatewayFor(envName); } catch { return { handled: false as const, reason: "not_configured" }; }
  const mo = await gw.getMerchantOrder(id);
  const session = mo.preferenceId ? await db.checkoutSession.findUnique({ where: { preferenceId: mo.preferenceId }, select: { id: true } }) : null;
  if (!session) return { handled: false as const, reason: "session_not_found" };
  const r = await discoverSessionCharges(session.id, { trigger: "webhook", hintChargeIds: mo.paymentIds, merchantOrders: [mo] });
  return { handled: true as const, reason: r.code, complete: r.complete };   // R-92 (b): incompleta não é "processada"
}

/**
 * RETORNO DO NAVEGADOR (`back_urls`): NUNCA confirma pagamento. `status`/`external_reference` da URL são ignorados; `payment_id`
 * e `preference_id` são só DICAS: a preferência precisa ser de uma sessão DESTE pedido e a cobrança é consultada por id e
 * validada como qualquer outra. Acesso ao pedido e limite de frequência ficam na rota.
 */
export async function handleCheckoutProReturn(orderId: string, hint: { paymentId?: string | null; preferenceId?: string | null }) {
  const sessions = await db.checkoutSession.findMany({ where: { orderId, state: { not: "failed" } }, orderBy: { createdAt: "desc" }, select: { id: true, preferenceId: true } });
  if (!sessions.length) return { status: "no_session" as const };
  const target = hint.preferenceId ? sessions.find((s) => s.preferenceId === hint.preferenceId) : sessions[0];
  if (!target) {
    await audit({ actorType: "customer", action: "checkout_return.preference_not_correlated", entityType: "order", entityId: orderId, after: { preferenceId: hint.preferenceId?.slice(0, 120) ?? null } });
    return { status: "not_correlated" as const };
  }
  const paymentId = hint.paymentId && /^\d{1,20}$/.test(hint.paymentId) ? hint.paymentId : null;
  const r = await discoverSessionCharges(target.id, { trigger: "return", hintChargeIds: paymentId ? [paymentId] : [] });
  return { status: "checked" as const, code: r.code };
}

/** Cliente: "verificar agora" — só consulta (preferência desconhecida + cobranças), com o intervalo mínimo da sessão. */
export async function verifyCheckoutProAsCustomer(access: OrderAccess, orderId: string) {
  if (!(await canAccessOrder(orderId, access))) throw new NotFoundError("Pedido");
  if (!customerActionAllowed(orderId)) throw new CheckoutProRateLimitedError();
  const s = await db.checkoutSession.findFirst({ where: { orderId, state: { not: "failed" } }, orderBy: { createdAt: "desc" }, select: { id: true, state: true } });
  if (!s) return { status: "no_session" as const };
  if (s.state === "unknown" || s.state === "creating") await reconcileCheckoutSession(s.id, { trigger: "customer" }).catch(() => undefined);
  const r = await discoverSessionCharges(s.id, { trigger: "customer" });
  return { status: r.status, code: r.code };
}

/** Painel: "Verificar no Mercado Pago" de uma sessão — só consulta. */
export async function verifyCheckoutSessionAsAdmin(user: SessionUser, sessionId: string) {
  requirePermission(user, "orders.read");
  const s = await db.checkoutSession.findUnique({ where: { id: sessionId }, select: { id: true, state: true } });
  if (!s) throw new NotFoundError("Sessão de pagamento");
  const pref = s.state === "unknown" || s.state === "creating" ? await reconcileCheckoutSession(s.id, { trigger: "manual" }).catch(() => null) : null;
  const charges = await discoverSessionCharges(s.id, { trigger: "manual" });
  await audit({ actorType: "user", actorId: user.id, action: "checkout_session.verified", entityType: "checkout_session", entityId: s.id, after: { preference: pref?.code ?? null, charges: charges.code } });
  return { preference: pref, charges };
}

// ------------------------------------------------------------------ job
/** Job `checkout-pro`: prazo vencido (relógio), preferências desconhecidas e descoberta periódica de cobranças. Só consulta. */
export async function runCheckoutProMaintenance(now = new Date()) {
  const elapsed = await markElapsedCheckoutSessions(now);
  const preferences = await reconcilePendingCheckoutSessions(now);
  const due = await db.checkoutSession.findMany({ where: { state: { not: "failed" }, nextDiscoveryAt: { lte: now } },
    orderBy: { nextDiscoveryAt: "asc" }, take: checkoutProConfig.discovery.batch, select: { id: true } });
  const discovery = { sessions: 0, linked: 0, held: 0, incomplete: 0, errors: 0 };
  for (const { id } of due) {
    const r = await discoverSessionCharges(id, { trigger: "job", now }).catch(() => null);
    if (!r) { discovery.errors += 1; continue; }
    if (r.status === "skipped") continue;
    discovery.sessions += 1; discovery.linked += r.linked; discovery.held += r.held; if (!r.complete) discovery.incomplete += 1;
  }
  return { elapsed, preferences, discovery };
}

/** Painel do pedido: sessões e cobranças observadas (sem link, sem dado de pagador/cartão). */
export async function getCheckoutProAdminView(user: SessionUser, orderId: string) {
  requirePermission(user, "orders.read");
  const sessions = await db.checkoutSession.findMany({ where: { orderId }, orderBy: { createdAt: "desc" },
    select: { id: true, state: true, preferenceId: true, externalReference: true, amountCents: true, termEndsAt: true, expectedEnvironment: true, envCheck: true, envCheckDetail: true,
      failureCode: true, lastReconcileCode: true, lastDiscoveryCode: true, lastDiscoveredAt: true, nextDiscoveryAt: true, expireRequestedAt: true, expireRequestCode: true, createdAt: true,
      chargeObservations: { orderBy: { firstObservedAt: "asc" }, select: { externalId: true, verdict: true, verdictDetail: true, providerStatus: true, statusDetail: true, amountCents: true,
        paymentTypeId: true, installments: true, disputeOpen: true, paymentId: true, lastObservedAt: true } } } });
  return sessions;
}

/** Pendências de cobrança (readiness/painel): retidas (sem efeito) e disputas abertas. */
export async function checkoutChargeAttentionCounts() {
  const [held, disputes, orphans] = await Promise.all([
    db.checkoutChargeObservation.count({ where: { verdict: { not: "linked" } } }),
    db.checkoutChargeObservation.count({ where: { disputeOpen: true } }),
    db.checkoutChargeObservation.count({ where: { sessionId: null } }),
  ]);
  return { held, disputes, orphans };
}
