/**
 * OBSERVABILIDADE DAS EXECUÇÕES — Infinity AI (AI-10). Só leitura, para quem opera a loja (`settings.write`): quantas
 * propostas por estado, o que está em revisão ou em execução há tempo demais, falhas por motivo e consumo de IA. Sem
 * texto de conversa e sem dado de cliente: só ferramenta, estado, código e datas. Alimenta o painel da tela /admin/ia.
 */
import { AI_ACTIONS } from "@config/ai";
import { db } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";

const DAY = 86_400_000;
export type ExecutionStats = {
  windowDays: number;
  byStatus: { status: string; count: number }[];
  byTool: { tool: string; succeeded: number; failed: number; changed: number }[];
  failures: { code: string; count: number }[];
  needsReview: { id: string; tool: string; createdAt: Date; confirmedAt: Date | null }[];
  stuckExecuting: number;
  usage: { calls: number; failed: number; inputTokens: number; outputTokens: number };
};

export async function executionStats(user: SessionUser, now = new Date(), windowDays = 7): Promise<ExecutionStats> {
  requirePermission(user, "settings.write");
  const since = new Date(now.getTime() - windowDays * DAY);
  const [byStatus, byTool, failures, needsReview, stuck, usage] = await Promise.all([
    db.$queryRaw<{ status: string; n: bigint }[]>`SELECT status, COUNT(*) AS n FROM ai_proposals WHERE created_at >= ${since} GROUP BY status ORDER BY status`,
    db.$queryRaw<{ tool: string; ok: bigint; ko: bigint; ch: bigint }[]>`SELECT tool, COUNT(*) FILTER (WHERE status = 'succeeded') AS ok, COUNT(*) FILTER (WHERE status = 'failed') AS ko,
      COUNT(*) FILTER (WHERE close_reason = 'changed') AS ch FROM ai_proposals WHERE created_at >= ${since} GROUP BY tool ORDER BY tool`,
    db.$queryRaw<{ code: string; n: bigint }[]>`SELECT COALESCE(error_code, 'sem código') AS code, COUNT(*) AS n FROM ai_proposals WHERE status = 'failed' AND created_at >= ${since} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    db.aiProposal.findMany({ where: { status: "needs_review" }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true, tool: true, createdAt: true, confirmedAt: true } }),
    db.aiProposal.count({ where: { status: "executing", leaseUntil: { lt: new Date(now.getTime() - AI_ACTIONS.leaseMs) } } }),
    db.$queryRaw<{ calls: bigint; failed: bigint; it: bigint | null; ot: bigint | null }[]>`SELECT COUNT(*) AS calls, COUNT(*) FILTER (WHERE outcome IS NOT NULL AND outcome <> 'ok') AS failed,
      SUM(input_tokens) AS it, SUM(output_tokens) AS ot FROM ai_usage_reservations WHERE created_at >= ${since}`,
  ]);
  const u = usage[0];
  return {
    windowDays,
    byStatus: byStatus.map((x) => ({ status: x.status, count: Number(x.n) })),
    byTool: byTool.map((x) => ({ tool: x.tool, succeeded: Number(x.ok), failed: Number(x.ko), changed: Number(x.ch) })),
    failures: failures.map((x) => ({ code: x.code, count: Number(x.n) })),
    needsReview, stuckExecuting: stuck,
    usage: { calls: Number(u?.calls ?? 0), failed: Number(u?.failed ?? 0), inputTokens: Number(u?.it ?? 0), outputTokens: Number(u?.ot ?? 0) },
  };
}
