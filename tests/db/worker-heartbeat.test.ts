/**
 * RG-10 da revisão geral (R-185; docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §10), escrito ANTES do código: worker parado em silêncio
 * prende o estoque e para a busca de pagamentos e os alertas. O laço grava um batimento; o /api/health (olhado pelo UptimeRobot) e a
 * prontidão acusam batimento velho; ao voltar, o worker grava o sinal do alerta de operação (R-23).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "./setup";

const KEY = "ops.worker_heartbeat";
const minAgo = (m: number) => new Date(Date.now() - m * 60_000);
const setBeat = (at: Date) => db.setting.upsert({ where: { key: KEY }, update: { value: { at: at.toISOString() } },
  create: { key: KEY, value: { at: at.toISOString() }, type: "json", group: "ops", label: "Batimento do worker (interno)" } });
const clear = async () => { await db.setting.deleteMany({ where: { key: KEY } }); await db.auditLog.deleteMany({ where: { action: "ops.worker_stalled" } }); };

beforeEach(clear);
afterAll(async () => { await clear(); await db.$disconnect(); });

describe("/api/health × batimento do worker", () => {
  const health = async () => { const { GET } = await import("@/app/api/health/route"); const r = await GET(); return { status: r.status, body: await r.json() as Record<string, unknown> }; };
  it("sem batimento nenhum (CI, E2E, instalação nova) → 200 e worker 'unknown', como antes", async () => {
    const h = await health();
    expect(h.status).toBe(200);
    expect(h.body).toMatchObject({ ok: true, db: "ok", worker: "unknown" });
  });
  it("batimento recente → 200 e worker 'ok'", async () => {
    await setBeat(minAgo(1));
    expect(await health()).toMatchObject({ status: 200, body: { ok: true, worker: "ok" } });
  });
  it("batimento velho (passou do prazo de 10 min) → 503 e worker 'stale' — o UptimeRobot avisa o dono", async () => {
    await setBeat(minAgo(11));
    const h = await health();
    expect(h.status).toBe(503);
    expect(h.body).toMatchObject({ ok: false, db: "ok", worker: "stale" });
    expect(JSON.stringify(h.body)).not.toMatch(/DATABASE_URL|postgres|secret|token/i);
  });
});

describe("prontidão WORKER_HEARTBEAT", () => {
  const check = async (env: Record<string, string> = {}) => {
    const { runReadiness } = await import("@/modules/ops/readiness");
    return (await runReadiness({ DATABASE_URL: "postgresql://x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000", ...env } as never)).checks.find((c) => c.id === "WORKER_HEARTBEAT");
  };
  it("em dia → READY; velho → BLOCKED em produção (AVISO fora); nenhum → AVISO só em produção", async () => {
    await setBeat(minAgo(2));
    expect((await check())?.status).toBe("READY");
    await setBeat(minAgo(30));
    expect((await check())?.status).toBe("WARNING");
    expect((await check({ NODE_ENV: "production" }))?.status).toBe("BLOCKED");
    await clear();
    expect((await check())?.status).toBe("READY");
    expect((await check({ NODE_ENV: "production" }))?.status).toBe("WARNING");
  }, 60_000);   // a prontidão inteira roda a cada chamada
  it("o prazo vem de WORKER_HEARTBEAT_MAX_MINUTES (valor fora de 3..120 → padrão 10)", async () => {
    await setBeat(minAgo(15));
    expect((await check({ WORKER_HEARTBEAT_MAX_MINUTES: "20" }))?.status).toBe("READY");
    expect((await check({ WORKER_HEARTBEAT_MAX_MINUTES: "1" }))?.status).toBe("WARNING");   // inválido → 10 → velho
  }, 60_000);
});

describe("laço do worker", () => {
  it("grava o batimento no máximo 1 vez por minuto e nunca lança", async () => {
    const { heartbeatTicker } = await import("@/modules/ops/worker-heartbeat");
    const beat = heartbeatTicker();
    const t0 = Date.now();
    expect(await beat(new Date(t0))).toBe(true);
    expect(await beat(new Date(t0 + 30_000))).toBe(false);
    expect(await beat(new Date(t0 + 61_000))).toBe(true);
    const row = await db.setting.findUnique({ where: { key: KEY } });
    expect((row?.value as { at: string }).at).toBe(new Date(t0 + 61_000).toISOString());
  });
  it("ao subir: batimento velho → sinal ops.worker_stalled (alerta R-23); recente ou nenhum → nada", async () => {
    const { reportWorkerGapOnStart } = await import("@/modules/ops/worker-heartbeat");
    expect(await reportWorkerGapOnStart()).toBe(false);          // nenhum batimento: 1ª subida
    await setBeat(minAgo(2));
    expect(await reportWorkerGapOnStart()).toBe(false);
    await setBeat(minAgo(45));
    expect(await reportWorkerGapOnStart()).toBe(true);
    const rows = await db.auditLog.findMany({ where: { action: "ops.worker_stalled" } });
    expect(rows).toHaveLength(1);
    const { alertKindOf } = await import("@/modules/security-alerts/alert-rules");
    expect(alertKindOf("ops.worker_stalled", null)).toBe("ops_failure");
  });
});
