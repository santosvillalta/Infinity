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
  // revisão do #186, ALTA-1: o /api/health PURO é a trava do Docker, do infinity-atualizar, do infinity-pagamento e do 05-proxy — continua 200
  // com o banco ok; o 503 do worker velho só sai em /api/health?worker=1 (o endereço do UptimeRobot)
  const health = async (q = "") => { const { GET } = await import("@/app/api/health/route"); const r = await GET(new Request(`http://127.0.0.1:3000/api/health${q}`)); return { status: r.status, body: await r.json() as Record<string, unknown> }; };
  it("sem batimento nenhum (CI, E2E, instalação nova) → 200 e worker 'unknown', como antes", async () => {
    const h = await health();
    expect(h.status).toBe(200);
    expect(h.body).toMatchObject({ ok: true, db: "ok", worker: "unknown" });
  });
  it("batimento recente → 200 e worker 'ok'", async () => {
    await setBeat(minAgo(1));
    expect(await health()).toMatchObject({ status: 200, body: { ok: true, worker: "ok" } });
  });
  it("batimento velho (passou do prazo padrão de 20 min): /api/health puro → 200 com worker 'stale' (os scripts seguem); ?worker=1 → 503 (UptimeRobot)", async () => {
    await setBeat(minAgo(21));
    const plain = await health();
    expect(plain.status).toBe(200);
    expect(plain.body).toMatchObject({ ok: true, db: "ok", worker: "stale" });
    const strict = await health("?worker=1");
    expect(strict.status).toBe(503);
    expect(strict.body).toMatchObject({ ok: false, db: "ok", worker: "stale" });
    expect(JSON.stringify(strict.body)).not.toMatch(/DATABASE_URL|postgres|secret|token/i);
  });
  it("revisão do #186, MÉDIA-1: o prazo padrão (20 min) fica acima do teto da transação de um job (10 min) — 15 min ainda é 'ok'", async () => {
    await setBeat(minAgo(15));
    expect(await health("?worker=1")).toMatchObject({ status: 200, body: { worker: "ok" } });
  });
  it("?worker=1 sem batimento nenhum (1ª subida) → 200 'unknown'; batimento recente → 200 'ok'", async () => {
    expect(await health("?worker=1")).toMatchObject({ status: 200, body: { worker: "unknown" } });
    await setBeat(minAgo(1));
    expect(await health("?worker=1")).toMatchObject({ status: 200, body: { worker: "ok" } });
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
  it("o prazo vem de WORKER_HEARTBEAT_MAX_MINUTES (valor fora de 3..120 → padrão 20)", async () => {
    await setBeat(minAgo(25));
    expect((await check({ WORKER_HEARTBEAT_MAX_MINUTES: "30" }))?.status).toBe("READY");
    expect((await check({ WORKER_HEARTBEAT_MAX_MINUTES: "1" }))?.status).toBe("WARNING");   // inválido → 20 → velho
  }, 60_000);
});

describe("laço do worker", () => {
  it("revisão do #186, BAIXA-2: com a gravação falhando, tenta no máximo 1 vez por minuto (não a cada job)", async () => {
    const { heartbeatTicker } = await import("@/modules/ops/worker-heartbeat");
    let calls = 0;
    const beat = heartbeatTicker(async () => { calls++; throw new Error("banco fora"); });
    const t0 = Date.now();
    expect(await beat(new Date(t0))).toBe(false);
    expect(await beat(new Date(t0 + 5_000))).toBe(false);
    expect(await beat(new Date(t0 + 61_000))).toBe(false);
    expect(calls).toBe(2);
  });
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
