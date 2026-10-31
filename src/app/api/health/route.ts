import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { heartbeatState, lastHeartbeat } from "@/modules/ops/worker-heartbeat";

export const dynamic = "force-dynamic";

/**
 * Health check para orquestrador/balanceador (Etapa 22): 200 se a aplicação responde E o banco aceita consulta;
 * 503 caso contrário. Não expõe versão de dependência, configuração ou segredo.
 * RG-10 (R-185; ALERTAS_SEGURANCA_EMAIL.md §10): também 503 quando o batimento do worker passou do prazo (`worker: "stale"`) — o
 * UptimeRobot, que olha esta rota, avisa o dono mesmo com o worker morto. Sem batimento nenhum (CI, E2E, instalação nova) → "unknown", 200.
 */
export async function GET() {
  const started = Date.now();
  const headers = { "Cache-Control": "no-store" };
  try {
    await db.$queryRaw`SELECT 1`;
    const worker = heartbeatState(await lastHeartbeat());
    const ok = worker !== "stale";
    return NextResponse.json({ ok, service: "infinity-store", db: "ok", worker, latencyMs: Date.now() - started, time: new Date().toISOString() }, { status: ok ? 200 : 503, headers });
  } catch {
    return NextResponse.json({ ok: false, service: "infinity-store", db: "unavailable", time: new Date().toISOString() }, { status: 503, headers });
  }
}
