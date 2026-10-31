/**
 * Batimento do worker (RG-10 da revisão geral, R-185; docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §10). O laço do `src/jobs/runner.ts`
 * grava a hora na linha interna `settings` `ops.worker_heartbeat` ANTES de cada job (no máximo 1 vez por minuto) — um job travado também
 * para o batimento. O `/api/health` (olhado pelo UptimeRobot) e a prontidão acusam batimento velho; ao subir, o worker grava o sinal do
 * alerta de operação (R-23) se ficou parado. Nenhuma tela lista esta chave; sem migration.
 */
import { db } from "@/lib/db";

export const HEARTBEAT_KEY = "ops.worker_heartbeat";
const WRITE_EVERY_MS = 60_000;
type Env = Record<string, string | undefined>;
export type HeartbeatState = "ok" | "stale" | "unknown";

/**
 * Prazo (minutos) sem batimento até acusar: `WORKER_HEARTBEAT_MAX_MINUTES`, de 3 a 120; fora disso, 20. Revisão do #186, MÉDIA-1: o padrão
 * fica ACIMA do teto da transação de um job (10 min, `runner.ts`) — um job lento e legítimo não vira "worker parado".
 */
export const HEARTBEAT_DEFAULT_MINUTES = 20;
export function heartbeatMaxMinutes(env: Env = process.env) {
  const n = Number.parseInt((env.WORKER_HEARTBEAT_MAX_MINUTES ?? "").trim(), 10);
  return Number.isInteger(n) && n >= 3 && n <= 120 ? n : HEARTBEAT_DEFAULT_MINUTES;
}

/** Último batimento gravado (null = nunca: instalação nova, CI, E2E, demonstração — onde o worker não roda). */
export async function lastHeartbeat(): Promise<Date | null> {
  const row = await db.setting.findUnique({ where: { key: HEARTBEAT_KEY }, select: { value: true } });
  const t = Date.parse(String((row?.value as { at?: unknown } | null)?.at ?? ""));
  return Number.isNaN(t) ? null : new Date(t);
}

export function heartbeatState(last: Date | null, now = new Date(), env: Env = process.env): HeartbeatState {
  if (!last) return "unknown";
  return now.getTime() - last.getTime() > heartbeatMaxMinutes(env) * 60_000 ? "stale" : "ok";
}

async function writeHeartbeat(now: Date) {
  const value = { at: now.toISOString() };
  await db.setting.upsert({ where: { key: HEARTBEAT_KEY }, update: { value },
    create: { key: HEARTBEAT_KEY, value, type: "json", group: "ops", label: "Batimento do worker (interno)" } });
}

/**
 * Para o laço do worker: TENTA gravar no máximo 1 vez por minuto (revisão do #186, BAIXA-2: também quando falha — com o banco fora, não
 * insiste a cada job); `true` = gravou agora. Nunca lança (o batimento não derruba os jobs).
 */
export function heartbeatTicker(write: (now: Date) => Promise<unknown> = writeHeartbeat) {
  let lastAttempt = Number.NEGATIVE_INFINITY;
  return async (now = new Date()) => {
    if (now.getTime() - lastAttempt < WRITE_EVERY_MS) return false;
    lastAttempt = now.getTime();
    try { await write(now); return true; } catch { return false; }
  };
}

/** Ao subir o worker: se o último batimento passou do prazo, grava o sinal `ops.worker_stalled` (e-mail do R-23). `true` = gravou. */
export async function reportWorkerGapOnStart(now = new Date(), env: Env = process.env) {
  try {
    if (heartbeatState(await lastHeartbeat(), now, env) !== "stale") return false;
    const { recordOpsSignal } = await import("./ops-signals");
    return await recordOpsSignal("worker_stalled", { key: "worker" });
  } catch { return false; }
}
