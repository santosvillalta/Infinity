/**
 * ORÇAMENTO DA IA — Infinity AI R1. Fonte ÚNICA do consumo para TODA chamada ao provedor (consulta + interpretação de
 * insights): ledger `ai_usage_reservations`, gravado ANTES da chamada.
 *  - Conta e grava na MESMA transação, serializada por `pg_advisory_xact_lock`: duas instâncias (ou dois cliques) não
 *    conseguem "contar 199, chamar e passar de 200". Não depende de memória do processo.
 *  - Reserva nunca é devolvida: a chamada pode ter sido processada/cobrada mesmo sem resposta (timeout, cancelamento).
 *  - Linhas ANTIGAS da auditoria da 23D.2 (`ai.interpretation.generated|failed` sem `reservationId`) continuam contando,
 *    para a virada não "zerar" o dia/mês. Linhas novas levam `reservationId` e não contam duas vezes.
 *  - Falha ao verificar (banco fora, lock com timeout) ⇒ BLOQUEIA a chamada (fail-closed).
 */
import { db, Prisma } from "@/lib/db";
import { AI_GUARDRAILS } from "@config/ai";
import { breakerStatus } from "./circuit-breaker";

export type AiFeature = "chat_plan" | "chat_answer" | "insight";
export type AiCallOutcome = "ok" | "provider_error" | "timeout" | "cancelled" | "invalid_output";
export type BudgetDenial = "store_month" | "store_day" | "user_day" | "user_hour";

export class AiBudgetExceeded extends Error {
  constructor(public readonly reason: BudgetDenial) { super(`Limite de IA atingido: ${reason}`); this.name = "AiBudgetExceeded"; }
}
export class AiBudgetUnavailable extends Error {
  constructor() { super("Controle de consumo da IA indisponível"); this.name = "AiBudgetUnavailable"; }
}

/** chave fixa do advisory lock do orçamento (int8 arbitrário, só para este fim) */
const BUDGET_LOCK_KEY = "7366190412001";
const LEGACY_ACTIONS = ["ai.interpretation.generated", "ai.interpretation.failed"];

/** Meia-noite e início do mês no fuso de São Paulo (a mesma convenção do restante do painel). */
export function budgetWindows(now = new Date()) {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  return { dayStart: new Date(`${dia}T00:00:00-03:00`), monthStart: new Date(`${dia.slice(0, 7)}-01T00:00:00-03:00`), hourAgo: new Date(now.getTime() - 3_600_000) };
}

type Tx = Prisma.TransactionClient | typeof db;
async function counts(tx: Tx, userId: string | null, now: Date, hourFeature?: AiFeature) {
  const w = budgetWindows(now);
  const [r] = await tx.$queryRaw<{ day: bigint; month: bigint; mine: bigint; hour: bigint }[]>`
    SELECT
      (SELECT COUNT(*) FROM ai_usage_reservations WHERE created_at >= ${w.dayStart})
      + (SELECT COUNT(*) FROM audit_logs WHERE action = ANY(${LEGACY_ACTIONS}) AND created_at >= ${w.dayStart} AND (after->>'reservationId') IS NULL) AS day,
      (SELECT COUNT(*) FROM ai_usage_reservations WHERE created_at >= ${w.monthStart})
      + (SELECT COUNT(*) FROM audit_logs WHERE action = ANY(${LEGACY_ACTIONS}) AND created_at >= ${w.monthStart} AND (after->>'reservationId') IS NULL) AS month,
      (SELECT COUNT(*) FROM ai_usage_reservations WHERE user_id = ${userId}::uuid AND created_at >= ${w.dayStart})
      + (SELECT COUNT(*) FROM audit_logs WHERE action = ANY(${LEGACY_ACTIONS}) AND actor_id = ${userId}::uuid AND created_at >= ${w.dayStart} AND (after->>'reservationId') IS NULL) AS mine,
      (SELECT COUNT(*) FROM ai_usage_reservations WHERE user_id = ${userId}::uuid AND feature = ${hourFeature ?? "chat_plan"} AND created_at >= ${w.hourAgo}) AS hour`;
  return { day: Number(r?.day ?? 0), month: Number(r?.month ?? 0), mine: Number(r?.mine ?? 0), hour: Number(r?.hour ?? 0) };
}

/**
 * Reserva UMA chamada ao provedor (ou lança). `perHour` limita, no banco, quantas reservas desse `feature` o usuário
 * fez na última hora (ex.: perguntas da consulta). Devolve o id da reserva, para correlação e acerto do resultado.
 */
export const BUDGET_LOCK = BUDGET_LOCK_KEY;
export async function reserveAiCall(p: { userId: string; feature: AiFeature; requestRef: string; perHour?: number; now?: Date }): Promise<string> {
  const now = p.now ?? new Date();
  try {
    return await db.$transaction(async (tx) => {
      // contenção anormal (lock preso) não pode virar espera longa nem bypass: desiste rápido e BLOQUEIA a chamada
      await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BUDGET_LOCK_KEY}::bigint)`;
      const c = await counts(tx, p.userId, now, p.feature);
      if (c.month >= AI_GUARDRAILS.maxCallsPerMonth) throw new AiBudgetExceeded("store_month");
      if (c.day >= AI_GUARDRAILS.maxCallsPerDay) throw new AiBudgetExceeded("store_day");
      if (c.mine >= AI_GUARDRAILS.maxCallsPerUserPerDay) throw new AiBudgetExceeded("user_day");
      if (p.perHour !== undefined && c.hour >= p.perHour) throw new AiBudgetExceeded("user_hour");
      const row = await tx.aiUsageReservation.create({ data: { userId: p.userId, feature: p.feature, requestRef: p.requestRef.slice(0, 200), createdAt: now }, select: { id: true } });
      return row.id;
    }, { maxWait: 5_000, timeout: 10_000 });
  } catch (e) {
    if (e instanceof AiBudgetExceeded) throw e;
    throw new AiBudgetUnavailable();                                   // não deu para verificar → não chama o provedor
  }
}

/** Registra o resultado da chamada reservada (melhor esforço: a reserva já conta, com ou sem acerto). */
export async function settleAiCall(reservationId: string, outcome: AiCallOutcome, usage?: { inputTokens: number; outputTokens: number } | null) {
  await db.aiUsageReservation.update({ where: { id: reservationId }, data: { outcome, settledAt: new Date(),
    inputTokens: usage ? Math.max(0, Math.round(usage.inputTokens)) : null, outputTokens: usage ? Math.max(0, Math.round(usage.outputTokens)) : null } }).catch(() => undefined);
}

/** Uso atual (para a tela e o relatório). Mesma contagem da reserva. */
export async function aiUsageSnapshot(userId: string, now = new Date()) {
  const c = await counts(db, userId, now);
  return { total: c.day, mine: c.mine, month: c.month, questionsLastHour: c.hour,
    limits: { total: AI_GUARDRAILS.maxCallsPerDay, perUser: AI_GUARDRAILS.maxCallsPerUserPerDay, month: AI_GUARDRAILS.maxCallsPerMonth }, breaker: breakerStatus() };
}
