/**
 * INFINITY AI R1 — consulta e análise SOMENTE LEITURA (AI-00/01/02). Orquestração:
 *   flag + interruptor → permissão `ai.query` → minimização da pergunta → provedor configurado →
 *   deduplicação (usuário + requestKey; 1 em andamento por usuário) → circuit breaker → RESERVA (ledger) →
 *   PLANO (modelo nomeia ferramentas da allowlist do usuário) → servidor valida nome/argumentos/permissão →
 *   revalida a sessão no banco → leituras → RESERVA → RESPOSTA → validação → revalida a sessão → grava (24 h) + auditoria.
 * Nunca abre transação de banco durante uma chamada ao provedor. Nenhum caminho de escrita comercial existe aqui.
 * Cancelamento: AbortSignal da requisição (mesmo processo) + status `cancelled` no banco (vale entre instâncias).
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "@config/env";
import { AI_CHAT } from "@config/ai";
import { db, Prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { getSetting } from "@/modules/settings/settings.service";
import { getAiProvider } from "../provider";
import { AiProviderError, type AiInsightProvider } from "../ports/ai-insight-provider";
import { breakerAllows, breakerFailure, breakerReleaseTrial, breakerSuccess } from "../circuit-breaker";
import { aiTimeoutMs } from "../ai-insights.service";
import { AiBudgetExceeded, reserveAiCall, settleAiCall, type AiFeature } from "../budget";
import { getReadTool, toolAllowed, toolsFor, type ToolOutput } from "./read-tools";
import { normalizeQuestion, PRIVACY_LABEL, screenQuestion } from "./privacy";
import { ANSWER_OUTPUT, ANSWER_SYSTEM, answerJsonSchema, PLAN_OUTPUT, PLAN_SYSTEM, planJsonSchema, planSchema, PROMPT_VERSION_CHAT, validateAnswer, type Answer } from "./contract";
import { fmtDateTime } from "./periods";

// ------------------------------------------------------------------ tipos públicos (o que a tela recebe)
export type PublicToolResult = ToolOutput & { source: string; tool: string };
export type AnsweredPayload = { answer: Answer; results: PublicToolResult[]; askedAt: string; dataAsOf: string; rejected: { tool: string; reason: string }[]; provider: string };
export type ChatResult =
  | ({ status: "answered"; requestId: string; question: string } & AnsweredPayload)
  | { status: "refused"; requestId?: string; reason: "change_request" | "out_of_scope" | "privacy"; message: string }
  | { status: "in_progress"; requestId: string; message: string }
  | { status: "busy"; message: string }
  | { status: "unavailable"; reason: "disabled" | "not_configured" | "budget" | "paused" | "budget_check_failed"; message: string }
  | { status: "error"; requestId?: string; reason: "timeout" | "provider" | "invalid_output" | "cancelled" | "tool" | "session" | "internal"; message: string };

export const askInput = z.object({ question: z.string().min(1).max(4000), requestKey: z.string().uuid() }).strict();

const MSG = {
  disabled: "A consulta por IA está desligada neste ambiente.",
  not_configured: "IA não configurada: nenhum provedor de IA está configurado no servidor. Os relatórios e telas do painel continuam disponíveis.",
  paused: "A consulta por IA está pausada temporariamente após falhas seguidas do provedor. Tente mais tarde.",
  budget_check_failed: "Não foi possível verificar o limite de uso da IA agora, então nenhuma consulta foi feita. Tente de novo em instantes.",
  change: "Esta versão do Infinity AI apenas CONSULTA e ANALISA os dados. Ela não altera produtos, preços, estoque, pedidos, orçamentos ou pagamentos — faça a mudança na tela própria do painel.",
  scope: "Não encontrei uma consulta permitida para essa pergunta. Exemplos: vendas da semana, comparação com o período anterior, produtos perto de acabar, pedidos que precisam de atenção, orçamentos aguardando, fila de manutenção, mais vendidos, lacunas de custo, ruptura × vendas e exceções financeiras.",
  busy: "Você já tem uma consulta em andamento. Aguarde a resposta ou cancele antes de perguntar de novo.",
  in_progress: "Esta pergunta já está sendo respondida. Aguarde.",
  timeout: "A consulta demorou demais e foi interrompida. Tente de novo; a tentativa conta no limite de uso.",
  provider: "Não foi possível obter a resposta do provedor de IA agora. Nenhum dado foi alterado.",
  invalid: "A resposta gerada não passou nas verificações de segurança e foi descartada. Tente reformular a pergunta.",
  cancelled: "Consulta cancelada.",
  tool: "Não foi possível ler os dados necessários agora. Tente de novo em instantes.",
  session: "Sua sessão ou suas permissões mudaram durante a consulta. Entre de novo e repita a pergunta.",
  internal: "Não foi possível concluir a consulta agora.",
} as const;
const budgetMsg: Record<AiBudgetExceeded["reason"], string> = {
  store_month: "Limite mensal de uso da IA da loja atingido.", store_day: "Limite diário de uso da IA da loja atingido.",
  user_day: "Você atingiu o seu limite diário de uso da IA.", user_hour: `Você atingiu o limite de ${AI_CHAT.maxQuestionsPerUserPerHour} perguntas por hora. Tente mais tarde.`,
};

export const permsFingerprint = (u: Pick<SessionUser, "permissions">) => createHash("sha256").update([...u.permissions].sort().join("|")).digest("hex").slice(0, 32);

/** Flag de deploy E interruptor operacional (ambos precisam estar ligados). Falha ao ler o interruptor ⇒ desligado. */
export async function chatEnabled(): Promise<boolean> {
  if (!env.AI_CHAT_ENABLED) return false;
  try { return (await getSetting<unknown>("ai.chat.enabled", false)) === true; } catch { return false; }
}

// ------------------------------------------------------------------ cancelamento no mesmo processo
const running = new Map<string, AbortController>();

class Stop extends Error { constructor(public readonly result: ChatResult, public readonly code: string) { super(code); } }

function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new AiProviderError("timeout", "timeout")), ms); })]).finally(() => clearTimeout(t));
}

// ------------------------------------------------------------------ pergunta
export async function askAi(userIn: SessionUser, raw: unknown, opts: { signal?: AbortSignal; now?: Date } = {}): Promise<ChatResult> {
  const started = Date.now();
  requirePermission(userIn, "ai.query");
  if (!(await chatEnabled())) { await auditDenied(userIn, "disabled"); return { status: "unavailable", reason: "disabled", message: MSG.disabled }; }
  const input = askInput.parse(raw);
  const question = normalizeQuestion(input.question);
  if (!question) throw new ValidationError("Escreva uma pergunta.", "question");
  if (question.length > AI_CHAT.maxQuestionChars) throw new ValidationError(`A pergunta pode ter até ${AI_CHAT.maxQuestionChars} caracteres.`, "question");
  const findings = screenQuestion(question);
  if (findings.length) {                                  // nada é enviado nem gravado: a pergunta tem dado pessoal
    await auditDenied(userIn, "privacy", { findings });
    return { status: "refused", reason: "privacy", message: `A pergunta parece conter dado pessoal (${findings.map((f) => PRIVACY_LABEL[f]).join(", ")}). Por segurança ela não foi enviada à IA. Reformule sem identificar pessoas — por exemplo, use o número do pedido.` };
  }
  const provider = getAiProvider();
  if (!provider) { await auditDenied(userIn, "not_configured"); return { status: "unavailable", reason: "not_configured", message: MSG.not_configured }; }

  const now = opts.now ?? new Date();
  const fp = permsFingerprint(userIn);
  // limpeza do próprio usuário: respostas vencidas e consultas abandonadas (processo caiu)
  await db.aiChatRequest.deleteMany({ where: { userId: userIn.id, expiresAt: { lt: now } } });
  await db.aiChatRequest.updateMany({ where: { userId: userIn.id, status: "in_progress", createdAt: { lt: new Date(now.getTime() - AI_CHAT.staleInProgressMs) } }, data: { status: "failed", errorCode: "abandoned", finishedAt: now } });

  const existing = await db.aiChatRequest.findUnique({ where: { userId_requestKey: { userId: userIn.id, requestKey: input.requestKey } } });
  if (existing) return readStored(userIn, existing);       // refresh/clique duplo/reenvio: NÃO chama a IA de novo
  let row: { id: string };
  try {
    row = await db.aiChatRequest.create({ data: { userId: userIn.id, requestKey: input.requestKey, status: "in_progress", question, permsFingerprint: fp,
      createdAt: now, expiresAt: new Date(now.getTime() + AI_CHAT.resultTtlHours * 3_600_000) }, select: { id: true } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await db.aiChatRequest.findUnique({ where: { userId_requestKey: { userId: userIn.id, requestKey: input.requestKey } } });
      if (again) return readStored(userIn, again);
      return { status: "busy", message: MSG.busy };          // índice parcial: já há outra consulta em andamento
    }
    throw e;
  }

  const ctrl = new AbortController();
  running.set(row.id, ctrl);
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  const deadline = setTimeout(() => ctrl.abort(), AI_CHAT.totalTimeoutMs);
  const trail = { tools: [] as string[], rejected: [] as { tool: string; reason: string }[], providerCalls: 0 };
  let user = userIn;
  try {
    const result = await runQuestion();
    return result;
  } catch (e) {
    const stop = e instanceof Stop ? e : null;
    const res: ChatResult = stop?.result ?? { status: "error", requestId: row.id, reason: "internal", message: MSG.internal };
    if (!stop) console.error("[ai-chat] falha", (e as Error)?.name ?? "erro");          // sem pergunta, sem dados
    await finish(res, stop?.code ?? "internal");
    return res;
  } finally {
    clearTimeout(deadline); running.delete(row.id); opts.signal?.removeEventListener("abort", onAbort);
  }

  async function finish(res: ChatResult, code: string) {
    const status = res.status === "answered" ? "answered" : res.status === "refused" ? "refused" : res.status === "error" && res.reason === "cancelled" ? "cancelled" : "failed";
    const stored = res.status === "answered" ? { answer: res.answer, results: res.results, askedAt: res.askedAt, dataAsOf: res.dataAsOf, rejected: res.rejected, provider: res.provider }
      : { status: res.status, reason: "reason" in res ? res.reason : null, message: "message" in res ? res.message : null };
    // só fecha se ainda estiver em andamento: um cancelamento gravado por outra instância prevalece
    await db.aiChatRequest.updateMany({ where: { id: row.id, status: "in_progress" }, data: { status, result: stored as never, errorCode: status === "answered" ? null : code.slice(0, 64), finishedAt: new Date() } }).catch(() => undefined);
    await audit({ actorType: "user", actorId: userIn.id, action: res.status === "answered" ? "ai.chat.answered" : "ai.chat.failed", entityType: "ai_chat_request", entityId: row.id,
      after: { outcome: status, reason: code, tools: trail.tools, rejectedTools: trail.rejected, providerCalls: trail.providerCalls, durationMs: Date.now() - started,
        provider: provider!.id, model: provider!.model, promptVersion: PROMPT_VERSION_CHAT, questionChars: question.length } }).catch(() => undefined);
  }

  async function checkCancelled() {
    if (ctrl.signal.aborted) throw cancelledOrTimeout();
    const s = await db.aiChatRequest.findUnique({ where: { id: row.id }, select: { status: true } });
    if (s?.status !== "in_progress") throw new Stop({ status: "error", requestId: row.id, reason: "cancelled", message: MSG.cancelled }, "cancelled");
  }
  function cancelledOrTimeout() {
    return opts.signal?.aborted || cancelledByUser.has(row.id)
      ? new Stop({ status: "error", requestId: row.id, reason: "cancelled", message: MSG.cancelled }, "cancelled")
      : new Stop({ status: "error", requestId: row.id, reason: "timeout", message: MSG.timeout }, "timeout");
  }
  /** a sessão/permissões continuam valendo? (desativação, troca de senha, papel alterado) */
  async function revalidate() {
    const fresh = await loadSessionUser(userIn.id);
    if (!fresh || !fresh.permissions.includes("ai.query") || permsFingerprint(fresh) !== fp) throw new Stop({ status: "error", requestId: row.id, reason: "session", message: MSG.session }, "session_changed");
    user = fresh;
  }

  async function callProvider(p: AiInsightProvider, feature: AiFeature, req: Omit<Parameters<AiInsightProvider["interpret"]>[0], "timeoutMs" | "signal" | "onUsage">) {
    await checkCancelled();
    if (!breakerAllows()) throw new Stop({ status: "unavailable", reason: "paused", message: MSG.paused }, "paused");
    let reservation: string;
    try { reservation = await reserveAiCall({ userId: userIn.id, feature, requestRef: row.id, perHour: feature === "chat_plan" ? AI_CHAT.maxQuestionsPerUserPerHour : undefined }); }
    catch (e) {
      breakerReleaseTrial();
      if (e instanceof AiBudgetExceeded) throw new Stop({ status: "unavailable", reason: "budget", message: budgetMsg[e.reason] }, `budget:${e.reason}`);
      throw new Stop({ status: "unavailable", reason: "budget_check_failed", message: MSG.budget_check_failed }, "budget_check_failed");
    }
    trail.providerCalls++;
    const remaining = AI_CHAT.totalTimeoutMs - (Date.now() - started);
    const timeoutMs = Math.max(1_000, Math.min(aiTimeoutMs(), remaining));
    let usage: { inputTokens: number; outputTokens: number } | null = null;
    try {
      const out = await withDeadline(p.interpret({ ...req, timeoutMs, signal: ctrl.signal, onUsage: (u) => { usage = u; } }), timeoutMs);
      breakerSuccess();
      await settleAiCall(reservation, "ok", usage);
      return out;
    } catch (e) {
      const code = e instanceof AiProviderError ? e.code : "http";
      if (code === "cancelled" || ctrl.signal.aborted) {
        breakerReleaseTrial();
        await settleAiCall(reservation, "cancelled", usage);            // a reserva NÃO volta: pode ter sido cobrada
        throw cancelledOrTimeout();
      }
      breakerFailure();
      await settleAiCall(reservation, code === "timeout" ? "timeout" : "provider_error", usage);
      throw new Stop(code === "timeout" ? { status: "error", requestId: row.id, reason: "timeout", message: MSG.timeout } : { status: "error", requestId: row.id, reason: "provider", message: MSG.provider }, `provider:${code}`);
    }
  }

  async function runQuestion(): Promise<ChatResult> {
    const available = toolsFor(user);
    const allowedNames = available.map((t) => t.name);
    // ---------- 1. plano
    const planRaw = await callProvider(provider!, "chat_plan", {
      system: PLAN_SYSTEM, outputSchema: planJsonSchema(allowedNames), maxOutputTokens: AI_CHAT.maxOutputTokensPlan, outputName: PLAN_OUTPUT,
      outputDescription: "Registra o plano de consulta (somente ferramentas de leitura da lista).", instruction: "Planeje a consulta para a pergunta acima e registre o plano.",
      context: { pergunta: question, agora: fmtDateTime(now), ferramentas_permitidas: available.map((t) => ({ nome: t.name, finalidade: t.purpose, argumentos: t.argsHelp })) },
    });
    const plan = planSchema.safeParse(planRaw);
    if (!plan.success) throw new Stop({ status: "error", requestId: row.id, reason: "invalid_output", message: MSG.invalid }, "invalid_plan");
    if (plan.data.intencao === "pedido_de_alteracao") throw new Stop({ status: "refused", requestId: row.id, reason: "change_request", message: MSG.change }, "change_request");

    // ---------- 2. validação do plano no SERVIDOR (o modelo não é autoridade)
    const calls: { tool: NonNullable<ReturnType<typeof getReadTool>>; args: unknown; key: string }[] = [];
    for (const c of plan.data.ferramentas) {
      const name = String(c.nome).slice(0, 40);
      const tool = getReadTool(c.nome);
      if (!tool) { trail.rejected.push({ tool: name, reason: "unknown" }); continue; }
      if (!toolAllowed(user, tool)) { trail.rejected.push({ tool: name, reason: "forbidden" }); continue; }
      const args = tool.input.safeParse(c.argumentos ?? {});
      if (!args.success) { trail.rejected.push({ tool: name, reason: "invalid_args" }); continue; }
      const key = `${tool.name}:${JSON.stringify(args.data)}`;
      if (!calls.some((x) => x.key === key)) calls.push({ tool, args: args.data, key });
    }
    if (plan.data.intencao === "fora_do_escopo" || !calls.length) throw new Stop({ status: "refused", requestId: row.id, reason: "out_of_scope", message: MSG.scope }, "out_of_scope");

    // ---------- 3. leituras (sessão revalidada no banco antes de ler)
    await checkCancelled();
    await revalidate();
    const results: PublicToolResult[] = [];
    for (const [k, c] of calls.slice(0, AI_CHAT.maxToolCallsPerQuestion).entries()) {
      if (!toolAllowed(user, c.tool)) { trail.rejected.push({ tool: c.tool.name, reason: "forbidden" }); continue; }
      try {
        const out = await withDeadline(c.tool.run({ user, now }, c.args), c.tool.timeoutMs);
        results.push({ ...out, source: `F${k + 1}`, tool: c.tool.name });
        trail.tools.push(c.tool.name);
      } catch (e) {
        console.error("[ai-chat] ferramenta", c.tool.name, (e as Error)?.name ?? "erro");
        throw new Stop({ status: "error", requestId: row.id, reason: "tool", message: MSG.tool }, `tool:${c.tool.name}`);
      }
    }
    if (!results.length) throw new Stop({ status: "refused", requestId: row.id, reason: "out_of_scope", message: MSG.scope }, "no_allowed_tool");

    // ---------- 4. resposta (contexto mínimo, limitado em bytes)
    const context = buildAnswerContext(question, now, results);
    const contextText = JSON.stringify(context);
    const answerRaw = await callProvider(provider!, "chat_answer", {
      system: ANSWER_SYSTEM, outputSchema: answerJsonSchema, maxOutputTokens: AI_CHAT.maxOutputTokensAnswer, outputName: ANSWER_OUTPUT,
      outputDescription: "Registra a resposta estruturada ao administrador.", instruction: "Responda à pergunta usando somente os resultados acima e registre a resposta.", context,
    });
    const known = { sources: new Set(results.map((r) => r.source)), metrics: new Set(results.flatMap((r) => r.metrics.map((m) => `${r.source}.${m.key}`))), contextText };
    const v = validateAnswer(answerRaw, known);
    if (!v.ok) { console.error("[ai-chat] resposta descartada", v.reason); throw new Stop({ status: "error", requestId: row.id, reason: "invalid_output", message: MSG.invalid }, `invalid:${v.reason}`); }

    // ---------- 5. antes de entregar: ainda cancelável? sessão/permissões iguais?
    await checkCancelled();
    await revalidate();
    const payload: AnsweredPayload = { answer: v.value, results, askedAt: now.toISOString(), dataAsOf: now.toISOString(), rejected: trail.rejected, provider: provider!.id };
    const res: ChatResult = { status: "answered", requestId: row.id, question, ...payload };
    await finish(res, "answered");
    return res;
  }
}

/** Contexto da resposta: só o que o servidor calculou, como DADO; tabelas encolhem (com aviso) para caber no limite. */
export function buildAnswerContext(question: string, now: Date, results: PublicToolResult[]) {
  const make = (maxRows: number) => ({
    pergunta: question, consultado_em: fmtDateTime(now),
    resultados: results.map((r) => ({
      fonte: r.source, titulo: r.title, periodo: r.period,
      metricas: r.metrics.map((m) => ({ id: `${r.source}.${m.key}`, rotulo: m.label, valor: m.value })),
      tabela: r.table ? { colunas: r.table.columns, linhas: r.table.rows.slice(0, maxRows), total: r.table.total, exibidas: Math.min(r.table.rows.length, maxRows) } : null,
      notas: [...r.notes, ...(r.table && r.table.rows.length > maxRows ? [`Tabela reduzida para ${maxRows} linhas nesta análise; total real: ${r.table.total}.`] : [])],
    })),
  });
  for (const rows of [AI_CHAT.maxRowsPerTool, 10, 5, 0]) {
    const c = make(rows);
    if (Buffer.byteLength(JSON.stringify(c)) <= AI_CHAT.maxContextBytes) return c;
  }
  return make(0);
}

// ------------------------------------------------------------------ leitura de uma consulta guardada
type StoredRow = { id: string; userId: string; status: string; question: string; permsFingerprint: string; result: unknown; expiresAt: Date };
function readStored(user: SessionUser, r: StoredRow): ChatResult {
  if (r.userId !== user.id) throw new NotFoundError("Consulta");
  if (r.status === "in_progress") return { status: "in_progress", requestId: r.id, message: MSG.in_progress };
  if (r.permsFingerprint !== permsFingerprint(user)) return { status: "error", requestId: r.id, reason: "session", message: "Suas permissões mudaram desde esta consulta; ela não é mais exibida. Pergunte de novo." };
  const res = (r.result ?? {}) as Record<string, unknown>;
  if (r.status === "answered" && res.answer) return { status: "answered", requestId: r.id, question: r.question, ...(res as unknown as AnsweredPayload) };
  if (r.status === "refused") return { status: "refused", requestId: r.id, reason: (res.reason as "change_request" | "out_of_scope") ?? "out_of_scope", message: String(res.message ?? MSG.scope) };
  if (r.status === "cancelled") return { status: "error", requestId: r.id, reason: "cancelled", message: MSG.cancelled };
  if (res.status === "unavailable") return { status: "unavailable", reason: (res.reason as "budget") ?? "budget", message: String(res.message ?? MSG.internal) };
  return { status: "error", requestId: r.id, reason: (res.reason as "internal") ?? "internal", message: String(res.message ?? MSG.internal) };
}

/** Consulta guardada do PRÓPRIO usuário (outro usuário ⇒ 404). Permissões mudaram ⇒ não exibe. */
export async function getAiRequest(user: SessionUser, id: string): Promise<ChatResult> {
  requirePermission(user, "ai.query");
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) throw new NotFoundError("Consulta");
  const r = await db.aiChatRequest.findFirst({ where: { id: parsed.data, userId: user.id, expiresAt: { gt: new Date() } } });
  if (!r) throw new NotFoundError("Consulta");
  return readStored(user, r);
}

const cancelledByUser = new Set<string>();
/** Cancela a consulta EM ANDAMENTO do próprio usuário (por requestKey). Vale entre instâncias (status no banco). */
export async function cancelAiRequest(user: SessionUser, raw: unknown) {
  requirePermission(user, "ai.query");
  const { requestKey } = z.object({ requestKey: z.string().uuid() }).strict().parse(raw);
  const r = await db.aiChatRequest.findUnique({ where: { userId_requestKey: { userId: user.id, requestKey } }, select: { id: true, status: true } });
  if (!r) throw new NotFoundError("Consulta");
  if (r.status !== "in_progress") return { cancelled: false };
  const moved = await db.aiChatRequest.updateMany({ where: { id: r.id, status: "in_progress" }, data: { status: "cancelled", errorCode: "cancelled", finishedAt: new Date(), result: { status: "error", reason: "cancelled", message: MSG.cancelled } as never } });
  cancelledByUser.add(r.id);
  setTimeout(() => cancelledByUser.delete(r.id), 120_000).unref?.();
  running.get(r.id)?.abort();
  return { cancelled: moved.count > 0 };
}

async function auditDenied(user: SessionUser, reason: string, extra: Record<string, unknown> = {}) {
  await audit({ actorType: "user", actorId: user.id, action: "ai.chat.denied", entityType: "ai_chat", entityId: null, after: { reason, ...extra } }).catch(() => undefined);
}
