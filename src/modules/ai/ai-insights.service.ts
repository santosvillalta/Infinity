/**
 * INTERPRETAÇÃO DE INSIGHTS POR IA — Etapa 23D.2.
 * INSIGHT DETERMINÍSTICO → CONTEXTO (context-builder) → PROVEDOR (porta) → VALIDAÇÃO (interpretation.ts) → CACHE + PROVENIÊNCIA.
 *  - O insight é RECALCULADO no servidor para o usuário (não se aceita insight vindo do navegador): anti-IDOR.
 *  - Mesmo contexto (hash de insight + evidências + dados + versão do prompt + escopo de custo) → reusa, sem chamar a IA.
 *  - Interpretação gerada com custo/margem só é mostrada a quem tem costs.read (cost_scope).
 *  - Falha/timeout/resposta inválida: nada é gravado; o insight determinístico continua intacto.
 *  - RECOMENDAR ≠ EXECUTAR: este serviço só lê dados e grava a própria interpretação.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getInsights, type Insight } from "@/modules/insights/engine.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { buildInsightContext, insightFingerprint, PROMPT_VERSION } from "./context-builder";
import { interpretationJsonSchema, SYSTEM_PROMPT, validateInterpretation, readStoredInterpretation, type Interpretation } from "./interpretation";
import { breakerAllows, breakerFailure, breakerReleaseTrial, breakerSuccess } from "./circuit-breaker";
import { AiBudgetExceeded, aiUsageSnapshot, reserveAiCall, settleAiCall } from "./budget";
import { AI_GUARDRAILS } from "@config/ai";
import { getAiProvider } from "./provider";
import { AiProviderError } from "./ports/ai-insight-provider";

export const AI_TTL_DAYS = 7;
/** Tempo máximo efetivo: o configurado, limitado entre 1 s e 60 s (valor absurdo na config não trava a tela). */
export const aiTimeoutMs = () => Math.min(60_000, Math.max(1_000, AI_GUARDRAILS.providerTimeoutMs));
export const AI_RATE = { max: 20, windowMs: 60 * 60_000 };            // gerações por usuário por hora
const limiter = createRateLimiter(AI_RATE);
export function resetAiLimiterForTests(userId: string) { limiter.reset(`ai:${userId}`); }

export type StoredInterpretation = { status: "ready" | "stale"; interpretation: Interpretation; generatedAt: Date; provider: string; model: string; sources: unknown };
export type GenerateResult =
  | { status: "ready"; cached: boolean; interpretation: Interpretation; generatedAt: Date; provider: string; model: string }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string };

export function aiAvailable() { return !!getAiProvider(); }

const costScopeOf = (u: SessionUser) => hasPermission(u, "finance.read") && hasPermission(u, "costs.read");

/** Interpretações já existentes para os insights exibidos (uma consulta; não chama a IA). */
export async function getStoredInterpretations(user: SessionUser, insights: Insight[]): Promise<Map<string, StoredInterpretation>> {
  requirePermission(user, "finance.read");
  if (!insights.length) return new Map();
  const scope = costScopeOf(user);
  const rows = await db.aiInterpretation.findMany({ where: { insightId: { in: insights.map((i) => i.id) }, costScope: scope }, orderBy: { createdAt: "desc" },
    select: { insightId: true, insightFingerprint: true, output: true, createdAt: true, expiresAt: true, provider: true, model: true, sources: true } });
  const out = new Map<string, StoredInterpretation>();
  for (const i of insights) {
    const fp = insightFingerprint(i);
    const mesma = rows.find((r) => r.insightId === i.id && r.insightFingerprint === fp && r.expiresAt > new Date());
    const qualquer = mesma ?? rows.find((r) => r.insightId === i.id);
    if (!qualquer) continue;
    const lida = readStoredInterpretation(qualquer.output);      // revalida e saneia ao ler; formato inválido não é exibido
    if (!lida) continue;
    out.set(i.id, { status: mesma ? "ready" : "stale", interpretation: lida, generatedAt: qualquer.createdAt, provider: qualquer.provider, model: qualquer.model, sources: qualquer.sources });
  }
  return out;
}

const generateInput = z.object({ insightId: z.string().min(3).max(200), regenerate: z.coerce.boolean().default(false) }).strict();

/** Gera (ou reutiliza) a interpretação de UM insight que o próprio usuário pode ver. */
export async function generateInterpretation(user: SessionUser, raw: unknown, filtersRaw: unknown): Promise<GenerateResult> {
  requirePermission(user, "finance.read");
  const { insightId, regenerate } = generateInput.parse(raw);
  const provider = getAiProvider();
  if (!provider) return { status: "unavailable", message: "Interpretação por IA indisponível: nenhum provedor configurado no servidor." };

  const r = await getInsights(user, filtersRaw);                         // recalcula com as permissões deste usuário
  const insight = r.insights.find((i) => i.id === insightId);
  if (!insight) throw new NotFoundError("Insight");                       // id inventado ou fora do alcance do usuário
  const range = resolveRange(r.filters);
  const built = await buildInsightContext(user, insight, range);
  const contextText = JSON.stringify(built.context);

  if (!regenerate) {
    const hit = await db.aiInterpretation.findUnique({ where: { contextHash: built.contextHash } });
    const lida = hit ? readStoredInterpretation(hit.output) : null;
    if (hit && lida && hit.expiresAt > new Date()) return { status: "ready", cached: true, interpretation: lida, generatedAt: hit.createdAt, provider: hit.provider, model: hit.model };
  }
  if (!limiter.hit(`ai:${user.id}`).allowed) throw new ValidationError("Limite de análises por hora atingido. Tente novamente mais tarde.", "insightId");

  if (!breakerAllows()) return { status: "unavailable", message: "Análise por IA pausada temporariamente após falhas seguidas do provedor. Tente mais tarde." };
  // orçamento (Infinity AI R1): RESERVA atômica no banco ANTES de chamar — compartilhada com a consulta por IA;
  // conta TENTATIVAS ao provedor (sucesso ou falha); reaproveitar do cache não conta
  let reservationId: string;
  try { reservationId = await reserveAiCall({ userId: user.id, feature: "insight", requestRef: insight.id }); }
  catch (e) {
    breakerReleaseTrial();
    if (e instanceof AiBudgetExceeded) return { status: "unavailable", message: e.reason === "store_month" ? "Limite mensal de análises por IA da loja atingido. Os dados dos insights continuam disponíveis."
      : e.reason === "store_day" ? "Limite diário de análises por IA da loja atingido. Os dados dos insights continuam disponíveis."
      : "Você atingiu o limite diário de análises por IA. Os dados dos insights continuam disponíveis." };
    return { status: "unavailable", message: "Não foi possível verificar o limite de uso da IA agora. Os dados dos insights continuam disponíveis." };
  }

  let raw2: unknown;
  let usage: { inputTokens: number; outputTokens: number } | null = null;
  try {
    const timeoutMs = aiTimeoutMs();
    // o adapter recebe o limite; o serviço corta também, caso o adapter não respeite
    raw2 = await withTimeout(provider.interpret({ system: SYSTEM_PROMPT, context: built.context, outputSchema: interpretationJsonSchema, maxOutputTokens: AI_GUARDRAILS.maxOutputTokens, timeoutMs, onUsage: (u) => { usage = u; } }), timeoutMs);
    breakerSuccess();                                                      // provedor respondeu (a validação é outra coisa)
  } catch (e) {
    const code = e instanceof AiProviderError ? e.code : "http";
    breakerFailure();
    await settleAiCall(reservationId, code === "timeout" ? "timeout" : "provider_error");
    await auditFailure(user, insight.id, provider.id, provider.model, code, reservationId);
    console.error("[ai] provider", code);                                  // sem contexto, sem resposta, sem chave
    return { status: "error", message: code === "timeout" ? "A IA demorou demais para responder. Tente de novo em instantes." : "Não foi possível obter a análise agora. Os dados do insight continuam válidos." };
  }
  const v = validateInterpretation(raw2, contextText);
  await settleAiCall(reservationId, v.ok ? "ok" : "invalid_output", usage);
  if (!v.ok) {
    await auditFailure(user, insight.id, provider.id, provider.model, `invalid:${v.reason}`, reservationId);
    console.error("[ai] resposta descartada", v.reason);
    return { status: "error", message: "A análise gerada não passou nas verificações de segurança e foi descartada. Os dados do insight continuam válidos." };
  }
  const now = new Date();
  const data = { insightId: insight.id, insightType: insight.type, insightFingerprint: built.insightFingerprint, costScope: built.costScope, productId: insight.product?.id ?? null,
    periodLabel: insight.period, provider: provider.id, model: provider.model, promptVersion: PROMPT_VERSION, sources: built.sources as never, output: v.value as never,
    createdBy: user.id, createdAt: now, expiresAt: new Date(now.getTime() + AI_TTL_DAYS * 86_400_000) };
  await db.$transaction(async (tx) => {
    const saved = await tx.aiInterpretation.upsert({ where: { contextHash: built.contextHash }, create: { contextHash: built.contextHash, ...data }, update: data });
    await audit({ actorType: "user", actorId: user.id, action: "ai.interpretation.generated", entityType: "ai_interpretation", entityId: saved.id,
      after: { insightId: insight.id, provider: provider.id, model: provider.model, promptVersion: PROMPT_VERSION, contextHash: built.contextHash, costScope: built.costScope, sources: built.sources.length, reservationId } }, tx);
  });
  return { status: "ready", cached: false, interpretation: v.value, generatedAt: now, provider: provider.id, model: provider.model };
}

/**
 * Chamadas ao provedor desde a meia-noite de São Paulo. Infinity AI R1: a fonte é o ledger de reservas (`budget.ts`),
 * o MESMO usado pela consulta por IA (orçamento compartilhado) — as linhas antigas da auditoria continuam contando.
 */
export async function aiUsageToday(userId: string, now = new Date()) {
  const s = await aiUsageSnapshot(userId, now);
  return { total: s.total, mine: s.mine, month: s.month, limits: s.limits, breaker: s.breaker };
}
async function auditFailure(user: SessionUser, insightId: string, provider: string, model: string, reason: string, reservationId: string) {
  await audit({ actorType: "user", actorId: user.id, action: "ai.interpretation.failed", entityType: "insight", entityId: insightId, after: { provider, model, reason, promptVersion: PROMPT_VERSION, reservationId } }).catch(() => undefined);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new AiProviderError("timeout", "Tempo esgotado ao consultar a IA")), ms); })])
    .finally(() => clearTimeout(timer));
}
