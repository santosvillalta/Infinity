import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { heartbeatState, lastHeartbeat } from "@/modules/ops/worker-heartbeat";

export const dynamic = "force-dynamic";

/**
 * Health check para orquestrador/balanceador (Etapa 22): 200 se a aplicação responde E o banco aceita consulta;
 * 503 caso contrário. Não expõe versão de dependência, configuração ou segredo.
 * RG-10 (R-185; ALERTAS_SEGURANCA_EMAIL.md §10): o corpo diz também o batimento do worker (`worker`: ok | stale | unknown).
 * Revisão do #186, ALTA-1: o 503 por worker velho SÓ sai em `/api/health?worker=1` (o endereço do UptimeRobot, que avisa o dono mesmo
 * com o worker morto). O `/api/health` PURO continua 200 com o banco ok: ele é a trava do HEALTHCHECK do Docker, do `infinity-atualizar`,
 * do `infinity-pagamento` e do `05-proxy.sh`, que diriam "loja fora do ar" (e voltariam atrás) com a loja de pé.
 */
export async function GET(req: Request) {
  const started = Date.now();
  const headers = { "Cache-Control": "no-store" };
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    return NextResponse.json({ ok: false, service: "infinity-store", db: "unavailable", time: new Date().toISOString() }, { status: 503, headers });
  }
  // revisão do #186, BAIXA-1: falha ao LER o batimento não é "banco fora" — vira "unknown"
  const worker = heartbeatState(await lastHeartbeat().catch(() => null));
  const strict = new URL(req.url).searchParams.get("worker") === "1";
  const ok = !(strict && worker === "stale");
  return NextResponse.json({ ok, service: "infinity-store", db: "ok", worker, latencyMs: Date.now() - started, time: new Date().toISOString() }, { status: ok ? 200 : 503, headers });
}
