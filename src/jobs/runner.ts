/**
 * EXECUTOR DE JOBS — Etapa 22. Um único processo (`pnpm jobs:run` / serviço `worker` no compose).
 * - Cada job já é idempotente (Etapas 8, 14, 16).
 * - Trava por `pg_try_advisory_lock`: duas cópias do worker (deploy sobreposto, reinício) nunca rodam o
 *   mesmo job ao mesmo tempo — a segunda simplesmente pula a rodada.
 * - Logs em JSON de uma linha (stdout), sem dados pessoais nem segredos.
 * - SIGTERM/SIGINT: termina a rodada atual e sai (reinício seguro).
 */
import { db } from "@/lib/db";
import { run as expireReservations } from "./expire-reservations";
import { run as pollPayments } from "./poll-payments";
import { run as expireQuotes } from "./expire-quotes";
import { run as reconcileRefunds } from "./reconcile-refunds";
import { run as checkoutPro } from "./checkout-pro";
import { run as paymentReminders } from "./payment-reminders";
import { run as reviewInvites } from "./review-invites";
import { run as securityAlerts } from "./security-alerts";
import { run as privacyRetention, PRIVACY_RETENTION_LOCK } from "./privacy-retention";
import { run as privacyDeletions } from "./privacy-deletions";
import { purgeOldEvents } from "@/modules/analytics/collect";
import { purgeSharedCartCards } from "@/modules/shared-cart/card-store";
import { observeAttention } from "@/modules/attention/attention.service";
import { syncPendingTracking } from "@/modules/shipping/tracking.service";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import { purgeAccessCodeFailures } from "@/modules/customers/customer-auth.service";
import { recordOpsSignal } from "@/modules/ops/ops-signals";
import { heartbeatTicker, reportWorkerGapOnStart } from "@/modules/ops/worker-heartbeat";
import { isEntrypoint } from "./entrypoint";

export type JobDef = { name: string; lockKey: number; everySeconds: number; run: () => Promise<unknown> };

export const JOBS: JobDef[] = [
  { name: "expire-reservations", lockKey: 22_001, everySeconds: 60, run: expireReservations },
  { name: "poll-payments", lockKey: 22_002, everySeconds: 300, run: pollPayments },
  { name: "expire-quotes", lockKey: 22_003, everySeconds: 3600, run: expireQuotes },
  { name: "purge-analytics", lockKey: 22_004, everySeconds: 86_400, run: () => purgeOldEvents() },
  { name: "observe-attention", lockKey: 22_005, everySeconds: 86_400, run: () => observeAttention() },
  // Etapa 25: rastreio de envios vivos (original e reverso). Claim + cooldown por envio; sem provider que rastreie, não chama nada.
  { name: "sync-tracking", lockKey: 22_006, everySeconds: 3600, run: () => syncPendingTracking() },
  // Etapa 26: reenvio de avisos por e-mail que falharam/ficaram pendentes (claim atômico; nunca duplica mensagem nem aviso)
  { name: "retry-notifications", lockKey: 22_007, everySeconds: 300, run: () => retryDeliveries() },
  // 26C.3: estornos com resultado desconhecido/processando antigo — só CONSULTA o gateway (backoff por estorno; lote limitado)
  { name: "reconcile-refunds", lockKey: 22_008, everySeconds: 120, run: reconcileRefunds },
  // Checkout Pro: prazo das sessões, preferências desconhecidas e descoberta de cobranças (só consulta; sem sessões = nada)
  { name: "checkout-pro", lockKey: 22_009, everySeconds: 120, run: checkoutPro },
  // R-88: tentativas erradas de código com mais de 2 dias (a janela do teto é de 24 h; só o HMAC do e-mail); R-99: senha de
  // cadastro vencida
  { name: "purge-access-code-failures", lockKey: 22_010, everySeconds: 86_400, run: () => purgeAccessCodeFailures() },
  // lembrete de pagamento (decisão do dono, 12/10): um e-mail por pedido, ~10 min antes de a reserva vencer; só lê e grava auditoria
  { name: "payment-reminders", lockKey: 22_011, everySeconds: 60, run: paymentReminders },
  // R-23: alertas de segurança ao dono (login errado, aparelho novo, estorno, dinheiro, papéis, dados da Empresa). SÓ LÊ a auditoria
  // e enfileira avisos; sem e-mail do dono, não faz nada (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md)
  { name: "security-alerts", lockKey: 22_020, everySeconds: 60, run: securityAlerts },
  // LGPD, PR-L3 (R-08 §15.4): exclusões pedidas pela conta, depois dos 7 dias (o serviço do PR-L2 reconfere tudo na hora); e o prazo do
  // "não fui eu" das trocas de e-mail. No máximo 10 exclusões por rodada
  { name: "privacy-deletions", lockKey: 22_031, everySeconds: 3600, run: privacyDeletions },
  // LGPD, PR-L4: guarda e limpeza por prazo (D-3, D-5, D-6, D-12, G-16) — PRIVACY_RETENTION: padrão ENSAIO (só conta); `on` limpa. Teto de 90 s
  // (o loop é sequencial: os jobs de dinheiro não esperam por minutos); nunca dinheiro em dúvida; só contagens no log
  { name: "privacy-retention", lockKey: PRIVACY_RETENTION_LOCK, everySeconds: 21_600, run: privacyRetention },
  // PR 3 (avaliações, D-7): convite único por pedido, 7 dias depois da entrega; avaliações desligadas = nada. Lote limitado; nunca duplica (event_key)
  { name: "review-invites", lockKey: 22_040, everySeconds: 3600, run: reviewInvites },
  // R-232: apaga as imagens prontas de links vencidos ou desligados (os links e a lista ficam)
  { name: "shared-cart-cards", lockKey: 22_041, everySeconds: 3600, run: () => purgeSharedCartCards() },
];

export function log(event: string, data: Record<string, unknown> = {}) {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), component: "jobs", event, ...data })}\n`);
}

/** Roda um job sob trava de sessão no Postgres. Retorna "skipped" se outra instância está com a trava. */
export async function runWithLock(job: JobDef): Promise<{ status: "ok" | "skipped" | "error"; result?: unknown; error?: string; ms: number }> {
  const started = Date.now();
  return db.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${job.lockKey}) AS locked`;
    if (!locked) return { status: "skipped" as const, ms: Date.now() - started };
    try {
      const result = await job.run();
      return { status: "ok" as const, result, ms: Date.now() - started };
    } catch (e) {
      // mensagem curta e sem stack com dados: suficiente para diagnóstico, sem vazar conteúdo
      return { status: "error" as const, error: (e as Error).name + ": " + String((e as Error).message).slice(0, 200), ms: Date.now() - started };
    }
  }, { timeout: 10 * 60_000, maxWait: 10_000 });
}

type RunResult = { status: "ok" | "skipped" | "error"; result?: unknown; error?: string; ms: number };

/** Log de uma rodada e, com erro, o sinal de operação do alerta por e-mail (R-23 completo, §9) — só o NOME do job, nunca a mensagem. */
export async function reportJobResult(job: Pick<JobDef, "name">, r: RunResult) {
  log(`job.${r.status}`, { job: job.name, ms: r.ms, ...(r.status === "ok" ? { result: r.result } : {}), ...(r.status === "error" ? { error: r.error } : {}) });
  if (r.status === "error") await recordOpsSignal("job_failed", { key: job.name });
}

async function loop() {
  let stopping = false;
  const stop = (sig: string) => { log("shutdown.requested", { signal: sig }); stopping = true; };
  process.on("SIGTERM", () => stop("SIGTERM")); process.on("SIGINT", () => stop("SIGINT"));
  const lastRun = new Map<string, number>();
  log("started", { jobs: JOBS.map((j) => ({ name: j.name, everySeconds: j.everySeconds })) });
  // RG-10 (R-185; ALERTAS_SEGURANCA_EMAIL.md §10): ficou parado além do prazo? → alerta R-23. Batimento ANTES de cada job (no máximo 1/min):
  // um job travado também para o batimento, e o /api/health (UptimeRobot) e a prontidão acusam. Só aqui no laço — nunca no `--once`
  await reportWorkerGapOnStart();
  const beat = heartbeatTicker();
  while (!stopping) {
    for (const job of JOBS) {
      if (stopping) break;
      await beat();
      if (Date.now() - (lastRun.get(job.name) ?? 0) < job.everySeconds * 1000) continue;
      lastRun.set(job.name, Date.now());
      const r = await runWithLock(job).catch((e) => ({ status: "error" as const, error: String(e).slice(0, 200), ms: 0 }));
      await reportJobResult(job, r);
    }
    for (let i = 0; i < 10 && !stopping; i++) await new Promise((res) => setTimeout(res, 1000));
  }
  await db.$disconnect();
  log("stopped");
}

/** `--once`: roda cada job uma vez e sai (útil para cron externo ou verificação pós-deploy). */
async function once() {
  for (const job of JOBS) await reportJobResult(job, await runWithLock(job));
  await db.$disconnect();
}

// só quando iniciado por ESTE arquivo (nome exato): importar o runner — testes, `JOBS` — nunca sobe o worker
if (isEntrypoint(process.argv[1], "runner")) {
  (process.argv.includes("--once") ? once() : loop()).catch(async (e) => { log("fatal", { error: String(e).slice(0, 200) }); await db.$disconnect(); process.exit(1); });
}
