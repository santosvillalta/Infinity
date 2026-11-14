/**
 * WORKER DO MERCADO LIVRE (`pnpm jobs:ml` / serviço `worker-ml` do compose, perfil `ml` — desligado por padrão).
 * MERCADO_LIVRE_INTEGRACAO.md §5.2 (A-1 da revisão): processo PRÓPRIO, para que um ML lento ou fora do ar NUNCA atrase os jobs de
 * dinheiro da loja (`expire-reservations`, `payment-reminders`, `checkout-pro`…), que ficam no `runner.ts`. Mesmo formato de job,
 * mesma trava (`pg_try_advisory_xact_lock`: dois worker-ml num deploy sobreposto nunca rodam o mesmo job), mesmos logs.
 * Cada job é um TICK curto (teto de tempo dentro dele); espera é dado (`next_attempt_at`), nunca `sleep` longo.
 * Sem conta conectada, cada tick só devolve `{ skipped }` — nada é chamado. Nada aqui escreve no ML.
 */
import { db } from "@/lib/db";
import { env } from "@config/env";
import { runWithLock, reportJobResult, log, type JobDef } from "./runner";
import { isEntrypoint } from "./entrypoint";
import { mirrorListingsTick, pollOrdersTick } from "@/modules/marketplace/ml-mirror.service";
import { processMercadoLivreInboxTick, pullMissedFeedsTick, purgeMercadoLivreInbox } from "@/modules/marketplace/ml-notifications.service";
import { mercadoLivreRateGate, mercadoLivreTokenStore, mlFixtureMode, ML_PROVIDER } from "@/modules/marketplace/ml-connection.service";
import { MercadoLivreChannel } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";

/** teto de cada tick (§5.2: "até 20 s por tick no worker-ml") */
export const ML_TICK_MAX_MS = 20_000;

/** Mantém a conexão viva (renova faltando < 30 min, sob a trava única — R-158). Sem conexão: nada. */
async function tokenRefresh() {
  if (mlFixtureMode()) return { skipped: "fixture" };
  const row = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { configEncrypted: true } });
  if (!row?.configEncrypted || !env.ML_CLIENT_ID || !env.ML_CLIENT_SECRET) return { skipped: "not_connected" };
  await new MercadoLivreChannel(mercadoLivreTokenStore(), env.ML_CLIENT_ID, env.ML_CLIENT_SECRET, fetch, mercadoLivreRateGate()).refreshIfNeeded();
  return { ok: true };
}

export const ML_JOBS: JobDef[] = [
  // PR C: avisos gravados pela rota (só um "toque"): busca o recurso na API e grava no espelho (prioridade sobre poll e varredura — §5.2)
  { name: "ml-inbox", lockKey: 37_004, everySeconds: 15, run: () => processMercadoLivreInboxTick({ maxMs: ML_TICK_MAX_MS }) },
  { name: "ml-token-refresh", lockKey: 37_001, everySeconds: 300, run: tokenRefresh },
  // pedidos por data de ATUALIZAÇÃO + releitura dos abertos (a busca esconde os cancelados — §4.4); cobre os avisos perdidos (R-174)
  { name: "ml-orders-poll", lockKey: 37_002, everySeconds: 600, run: () => pollOrdersTick({ maxMs: ML_TICK_MAX_MS }) },
  // uma fatia da varredura de anúncios por tick (cursor no banco)
  { name: "ml-listings-scan", lockKey: 37_003, everySeconds: 300, run: () => mirrorListingsTick({ maxMs: ML_TICK_MAX_MS }) },
  // avisos que o ML não conseguiu entregar (ele guarda só 2 dias — §4.3)
  { name: "ml-missed-feeds", lockKey: 37_005, everySeconds: 3600, run: () => pullMissedFeedsTick() },
  // r228 M-4 (e): retenção das linhas já resolvidas do ML
  { name: "ml-inbox-purge", lockKey: 37_006, everySeconds: 86_400, run: () => purgeMercadoLivreInbox() },
];

async function loop() {
  let stopping = false;
  const stop = (sig: string) => { log("ml.shutdown.requested", { signal: sig }); stopping = true; };
  process.on("SIGTERM", () => stop("SIGTERM")); process.on("SIGINT", () => stop("SIGINT"));
  const lastRun = new Map<string, number>();
  log("ml.started", { jobs: ML_JOBS.map((j) => ({ name: j.name, everySeconds: j.everySeconds })) });
  while (!stopping) {
    for (const job of ML_JOBS) {
      if (stopping) break;
      if (Date.now() - (lastRun.get(job.name) ?? 0) < job.everySeconds * 1000) continue;
      lastRun.set(job.name, Date.now());
      const r = await runWithLock(job).catch((e) => ({ status: "error" as const, error: String(e).slice(0, 200), ms: 0 }));
      await reportJobResult(job, r);
    }
    for (let i = 0; i < 5 && !stopping; i++) await new Promise((res) => setTimeout(res, 1000));
  }
  await db.$disconnect();
  log("ml.stopped");
}

async function once() {
  for (const job of ML_JOBS) await reportJobResult(job, await runWithLock(job));
  await db.$disconnect();
}

// só quando iniciado por ESTE arquivo (nome exato): importar não sobe o worker
if (isEntrypoint(process.argv[1], "ml-runner")) {
  (process.argv.includes("--once") ? once() : loop()).catch(async (e) => { log("ml.fatal", { error: String(e).slice(0, 200) }); await db.$disconnect(); process.exit(1); });
}
