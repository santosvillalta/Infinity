/**
 * INFINITY AI — consulta e análise SOMENTE LEITURA, em CONVERSAS com histórico de 7 dias.
 *   flag + interruptor → permissão `ai.query` → minimização da pergunta → provedor configurado → conversa do PRÓPRIO
 *   usuário → deduplicação (usuário + requestKey; 1 em andamento por usuário) → circuit breaker → RESERVA (ledger) →
 *   PLANO (modelo nomeia ferramentas da allowlist do usuário, com contexto LIMITADO da conversa) → servidor valida
 *   nome/argumentos/permissão → revalida a sessão no banco → leituras → RESERVA → RESPOSTA (números só por referência)
 *   → validação/renderização no servidor → revalida a sessão → grava (expira em 7 dias) + auditoria.
 * Nunca abre transação de banco durante uma chamada ao provedor. Nenhum caminho de escrita comercial existe aqui.
 * Cancelamento: AbortSignal da requisição (mesmo processo) + status `cancelled` no banco (vale entre instâncias).
 * Excluir a conversa apaga as interações (CASCADE); uma resposta atrasada só ATUALIZA a própria linha — que já não
 * existe — e por isso nunca recria a conversa nem o texto.
 */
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
import { getReadTool, NeedsInfo, toolAllowed, toolsFor, type ToolOutput } from "./read-tools";
import { contextForPlan, publicContext, resolveScreenContext, screenContextInput, type PublicScreenContext, type ScreenContext } from "./screen-context";
import { sensitiveCommandOf, sensitiveDomainOf } from "../actions/policy";
import { normalizeQuestion, PRIVACY_LABEL, screenQuestion } from "./privacy";
import { ANSWER_OUTPUT, ANSWER_SYSTEM, answerJsonSchema, PLAN_OUTPUT, PLAN_SYSTEM, PLAN_SYSTEM_PROPOSALS, planJsonSchema, planSchema, PROMPT_VERSION_CHAT, validateAnswer, type RenderedAnswer } from "./contract";
import { fmtDate, fmtDateTime, monthKey } from "./periods";
import { permsFingerprint } from "./session";
import { getProposalTool, proposalToolAllowed, proposalToolsFor } from "./proposal-tools";
import { expireAndPurgeProposals, getLatestProposalViews, getProposalViews, prepareFromChat, proposalsEnabled, type ProposalView } from "./proposals.service";

// ------------------------------------------------------------------ tipos públicos (o que a tela recebe)
export type PublicToolResult = ToolOutput & { source: string; tool: string };
/** `context` (AI-03): o item da tela usado nesta pergunta, como o servidor o resolveu — a tela mostra "Sobre: …". */
export type AnsweredPayload = { answer: RenderedAnswer; results: PublicToolResult[]; caveats: string[]; askedAt: string; dataAsOf: string; rejected: { tool: string; reason: string }[]; provider: string; context?: PublicScreenContext | null };
type Base = { requestId?: string; conversationId?: string | null };
export type ChatResult =
  | (Base & { status: "answered"; requestId: string; question: string } & AnsweredPayload)
  /** Bloco 1: proposta PREPARADA (prévia gravada no servidor; nada foi alterado). `proposal` = estado ATUAL, relido do banco. */
  | (Base & { status: "proposal"; requestId: string; question: string; proposalId: string; proposal: ProposalView | null })
  /** Bloco 1: faltou dado para preparar a proposta — o servidor pergunta (nada foi gravado como proposta). */
  /** `kind` (AI-03): `query` = faltou o alvo de uma LEITURA; ausente/`proposal` = faltou dado de uma proposta. */
  | (Base & { status: "clarify"; requestId: string; question: string; message: string; missing: string[]; kind?: "proposal" | "query"; context?: PublicScreenContext | null })
  | (Base & { status: "refused"; reason: "change_request" | "out_of_scope" | "privacy" | "proposal_unavailable" | "proposal_limit"; message: string })
  | (Base & { status: "in_progress"; requestId: string; message: string })
  | (Base & { status: "busy"; message: string })
  | (Base & { status: "unavailable"; reason: "disabled" | "not_configured" | "budget" | "paused" | "budget_check_failed"; message: string })
  | (Base & { status: "error"; reason: "timeout" | "provider" | "invalid_output" | "cancelled" | "tool" | "session" | "internal" | "legacy"; message: string });
/** Uma interação da conversa (pergunta + resultado), como a tela mostra. */
export type ChatMessage = { id: string; question: string; askedAt: string; result: ChatResult };

/** `context` (AI-03): item da tela `{tipo, id}` — NÃO confiável; o servidor relê e confere a permissão (screen-context.ts). */
export const askInput = z.object({ question: z.string().min(1).max(4000), requestKey: z.string().uuid(), conversationId: z.string().uuid().nullable().optional(),
  context: screenContextInput.nullable().optional() }).strict();

const MSG = {
  disabled: "A consulta por IA está desligada neste ambiente.",
  not_configured: "IA não configurada: nenhum provedor de IA está configurado no servidor. Os relatórios e telas do painel continuam disponíveis.",
  paused: "A consulta por IA está pausada temporariamente após falhas seguidas do provedor. Tente mais tarde.",
  budget_check_failed: "Não foi possível verificar o limite de uso da IA agora, então nenhuma consulta foi feita. Tente de novo em instantes.",
  change: "Esta versão do Infinity AI apenas CONSULTA e ANALISA os dados. Ela não altera produtos, preços, estoque, pedidos, orçamentos ou pagamentos — faça a mudança na tela própria do painel.",
  changeProposals: "O Infinity AI CONSULTA, ANALISA e PREPARA propostas (rascunho de produto, texto do produto, preço no site, entrada de estoque, promoção, situação do pedido e etapa do orçamento). Uma proposta só é executada pelo botão \"Confirmar e executar\" do cartão, quando a ação está liberada — uma confirmação escrita no chat não executa nada. Outras mudanças (saída ou correção de estoque, pagamentos, estornos, mensagens) são feitas na tela própria do painel.",
  scope: "Não encontrei uma consulta permitida para essa pergunta. Posso responder sobre vendas (inclusive bruto e estornos), comparação de períodos, produtos mais vendidos, estoque, pedidos que precisam de atenção, orçamentos, fila de manutenção, lacunas de custo, ruptura × vendas, exceções financeiras, funil de conversão do site, produtos com muita procura e pouca venda, onde a margem piorou, demanda na busca e leituras do motor de insights.",
  busy: "Você já tem uma consulta em andamento. Aguarde a resposta ou cancele antes de perguntar de novo.",
  in_progress: "Esta pergunta ainda está sendo respondida.",
  timeout: "A consulta demorou demais e foi interrompida. Tente de novo; a tentativa conta no limite de uso.",
  provider: "Não foi possível obter a resposta do provedor de IA agora. Nenhum dado foi alterado.",
  invalid: "A resposta gerada não passou nas verificações de precisão e foi descartada. Tente reformular a pergunta.",
  cancelled: "Consulta cancelada.",
  tool: "Não foi possível ler os dados necessários agora. Tente de novo em instantes.",
  session: "Sua sessão ou suas permissões mudaram desde esta consulta; a resposta não é exibida. Pergunte de novo.",
  internal: "Não foi possível concluir a consulta agora.",
  legacy: "Resposta em formato antigo, não exibida.",
} as const;
const budgetMsg: Record<AiBudgetExceeded["reason"], string> = {
  store_month: "Limite mensal de uso da IA da loja atingido.", store_day: "Limite diário de uso da IA da loja atingido.",
  user_day: "Você atingiu o seu limite diário de uso da IA.", user_hour: `Você atingiu o limite de ${AI_CHAT.maxQuestionsPerUserPerHour} perguntas por hora. Tente mais tarde.`,
};

export { permsFingerprint };
const retentionEnd = (from: Date) => new Date(from.getTime() + AI_CHAT.resultTtlHours * 3_600_000);

/** Flag de deploy E interruptor operacional (ambos precisam estar ligados). Falha ao ler o interruptor ⇒ desligado. */
export async function chatEnabled(): Promise<boolean> {
  if (!env.AI_CHAT_ENABLED) return false;
  try { return (await getSetting<unknown>("ai.chat.enabled", false)) === true; } catch { return false; }
}

// ------------------------------------------------------------------ cancelamento no mesmo processo
const running = new Map<string, AbortController>();
const cancelledByUser = new Set<string>();
class Stop extends Error { constructor(public readonly result: ChatResult, public readonly code: string) { super(code); } }
function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new AiProviderError("timeout", "timeout")), ms); })]).finally(() => clearTimeout(t));
}

type PlanRecord = { tool: string; args: unknown; kind?: "proposta" }[];
/**
 * Contexto LIMITADO da conversa para o PLANO: perguntas + consultas executadas (sem números nem respostas), mais recentes.
 * Bloco 1: uma proposta pedida antes aparece como `proposta` (ferramenta + argumentos do plano), para completar o que faltou.
 */
async function historyFor(conversationId: string, userId: string, now: Date, fp: string) {
  // só interações que o usuário ainda pode ver (mesma impressão de permissões): o que a tela oculta não vira contexto
  const rows = await db.aiChatRequest.findMany({ where: { conversationId, userId, permsFingerprint: fp, expiresAt: { gt: now }, status: { in: ["answered", "refused"] } },
    orderBy: { createdAt: "desc" }, take: AI_CHAT.maxHistoryTurns, select: { question: true, createdAt: true, plan: true } });
  const items = rows.reverse().map((r) => {
    const plan = Array.isArray(r.plan) ? (r.plan as PlanRecord) : [];
    const prop = plan.find((p) => p.kind === "proposta");
    return { pergunta: r.question, em: fmtDate(r.createdAt), consultas: plan.filter((p) => p.kind !== "proposta").map((p) => ({ ferramenta: p.tool, argumentos: p.args })),
      ...(prop ? { proposta: { ferramenta: prop.tool, argumentos: prop.args } } : {}) };
  });
  while (items.length && Buffer.byteLength(JSON.stringify(items)) > AI_CHAT.maxHistoryBytes) items.shift();
  return items;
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
    return { status: "refused", reason: "privacy", conversationId: input.conversationId ?? null, message: `A pergunta parece conter dado pessoal (${findings.map((f) => PRIVACY_LABEL[f]).join(", ")}). Por segurança ela não foi enviada à IA nem guardada. Reformule sem identificar pessoas — por exemplo, use o número do pedido.` };
  }
  const provider = getAiProvider();
  if (!provider) { await auditDenied(userIn, "not_configured"); return { status: "unavailable", reason: "not_configured", message: MSG.not_configured }; }

  const now = opts.now ?? new Date();
  const fp = permsFingerprint(userIn);
  // AI-03: item da tela relido no banco com a permissão ATUAL; inutilizável ⇒ descartado (a pergunta segue sem contexto)
  const screen: ScreenContext | null = input.context ? await resolveScreenContext(userIn, input.context) : null;
  const contextDropped = !!input.context && !screen;
  // limpeza do próprio usuário: consultas abandonadas (processo caiu). O histórico vencido é apagado pelo job e nunca exibido.
  await db.aiChatRequest.updateMany({ where: { userId: userIn.id, status: "in_progress", createdAt: { lt: new Date(now.getTime() - AI_CHAT.staleInProgressMs) } }, data: { status: "failed", errorCode: "abandoned", finishedAt: now } });

  const existing = await db.aiChatRequest.findUnique({ where: { userId_requestKey: { userId: userIn.id, requestKey: input.requestKey } } });
  if (existing) return withProposal(userIn, readStored(userIn, existing, now), now);  // refresh/clique duplo/reenvio: NÃO chama a IA de novo

  // conversa: só do PRÓPRIO usuário e não vencida; sem id → conversa nova (sem nada da anterior)
  let conversationId = input.conversationId ?? null;
  if (conversationId) {
    const c = await db.aiConversation.findFirst({ where: { id: conversationId, userId: userIn.id }, select: { id: true } });
    if (!c) throw new NotFoundError("Conversa");
  }
  let row: { id: string };
  try {
    row = await db.$transaction(async (tx) => {
      if (!conversationId) conversationId = (await tx.aiConversation.create({ data: { userId: userIn.id, title: question.slice(0, 80), createdAt: now, lastMessageAt: now }, select: { id: true } })).id;
      return tx.aiChatRequest.create({ data: { userId: userIn.id, requestKey: input.requestKey, conversationId, status: "in_progress", question, permsFingerprint: fp,
        createdAt: now, expiresAt: retentionEnd(now) }, select: { id: true } });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await db.aiChatRequest.findUnique({ where: { userId_requestKey: { userId: userIn.id, requestKey: input.requestKey } } });
      if (again) return withProposal(userIn, readStored(userIn, again, now), now);
      return { status: "busy", conversationId: input.conversationId ?? null, message: MSG.busy };   // já há outra consulta em andamento
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") throw new NotFoundError("Conversa");   // excluída no meio do caminho
    throw e;
  }

  const ctrl = new AbortController();
  running.set(row.id, ctrl);
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  const deadline = setTimeout(() => ctrl.abort(), AI_CHAT.totalTimeoutMs);
  const trail = { tools: [] as string[], rejected: [] as { tool: string; reason: string }[], providerCalls: 0, plan: null as PlanRecord | null };
  let user = userIn;
  const ids = { requestId: row.id, conversationId };
  try {
    return await runQuestion();
  } catch (e) {
    const stop = e instanceof Stop ? e : null;
    const res: ChatResult = stop?.result ?? { ...ids, status: "error", reason: "internal", message: MSG.internal };
    if (!stop) console.error("[ai-chat] falha", (e as Error)?.name ?? "erro");          // sem pergunta, sem dados
    await finish(res, stop?.code ?? "internal");
    return res;
  } finally {
    clearTimeout(deadline); running.delete(row.id); opts.signal?.removeEventListener("abort", onAbort);
  }

  async function finish(res: ChatResult, code: string) {
    const status = res.status === "answered" || res.status === "proposal" || res.status === "clarify" ? "answered" : res.status === "refused" ? "refused" : res.status === "error" && res.reason === "cancelled" ? "cancelled" : "failed";
    // proposta: a conversa guarda SÓ o id (a prévia vive em ai_proposals, com prazo próprio); esclarecimento: só a pergunta do servidor
    const stored = res.status === "answered" ? { answer: res.answer, results: res.results, caveats: res.caveats, askedAt: res.askedAt, dataAsOf: res.dataAsOf, rejected: res.rejected, provider: res.provider, context: res.context ?? null }
      : res.status === "proposal" ? { kind: "proposal", proposalId: res.proposalId }
      : res.status === "clarify" ? { kind: "clarify", message: res.message, missing: res.missing, clarifyKind: res.kind ?? "proposal", context: res.context ?? null }
      : { status: res.status, reason: "reason" in res ? res.reason : null, message: "message" in res ? res.message : null };
    // só fecha se ainda estiver em andamento: um cancelamento (ou EXCLUSÃO da conversa) prevalece — nada é recriado
    const moved = await db.aiChatRequest.updateMany({ where: { id: row.id, status: "in_progress" }, data: { status, result: stored as never, plan: (trail.plan ?? undefined) as never,
      errorCode: status === "answered" ? null : code.slice(0, 64), finishedAt: new Date() } }).catch(() => ({ count: 0 }));
    if (moved.count) await db.aiConversation.updateMany({ where: { id: conversationId!, userId: userIn.id }, data: { lastMessageAt: new Date() } }).catch(() => undefined);
    await audit({ actorType: "user", actorId: userIn.id, action: status === "answered" ? "ai.chat.answered" : "ai.chat.failed", entityType: "ai_chat_request", entityId: row.id,
      after: { outcome: status, reason: code, tools: trail.tools, rejectedTools: trail.rejected, providerCalls: trail.providerCalls, durationMs: Date.now() - started,
        provider: provider!.id, model: provider!.model, promptVersion: PROMPT_VERSION_CHAT, questionChars: question.length, followUp: !!input.conversationId, stored: moved.count > 0,
        screenContext: screen?.tipo ?? null, screenContextDropped: contextDropped,
        ...(res.status === "proposal" ? { proposalId: res.proposalId } : res.status === "clarify" ? { clarify: true } : {}) } }).catch(() => undefined);
  }

  async function checkCancelled() {
    if (ctrl.signal.aborted) throw cancelledOrTimeout();
    const s = await db.aiChatRequest.findUnique({ where: { id: row.id }, select: { status: true } });
    if (s?.status !== "in_progress") throw new Stop({ ...ids, status: "error", reason: "cancelled", message: MSG.cancelled }, s ? "cancelled" : "deleted");
  }
  function cancelledOrTimeout() {
    return opts.signal?.aborted || cancelledByUser.has(row.id)
      ? new Stop({ ...ids, status: "error", reason: "cancelled", message: MSG.cancelled }, "cancelled")
      : new Stop({ ...ids, status: "error", reason: "timeout", message: MSG.timeout }, "timeout");
  }
  /** a sessão/permissões continuam valendo? (desativação, troca de senha, papel alterado) */
  async function revalidate() {
    const fresh = await loadSessionUser(userIn.id);
    if (!fresh || !fresh.permissions.includes("ai.query") || permsFingerprint(fresh) !== fp) throw new Stop({ ...ids, status: "error", reason: "session", message: MSG.session }, "session_changed");
    user = fresh;
  }

  async function callProvider(p: AiInsightProvider, feature: AiFeature, req: Omit<Parameters<AiInsightProvider["interpret"]>[0], "timeoutMs" | "signal" | "onUsage">) {
    await checkCancelled();
    if (!breakerAllows()) throw new Stop({ ...ids, status: "unavailable", reason: "paused", message: MSG.paused }, "paused");
    let reservation: string;
    try { reservation = await reserveAiCall({ userId: userIn.id, feature, requestRef: row.id, perHour: feature === "chat_plan" ? AI_CHAT.maxQuestionsPerUserPerHour : undefined }); }
    catch (e) {
      breakerReleaseTrial();
      if (e instanceof AiBudgetExceeded) throw new Stop({ ...ids, status: "unavailable", reason: "budget", message: budgetMsg[e.reason] }, `budget:${e.reason}`);
      throw new Stop({ ...ids, status: "unavailable", reason: "budget_check_failed", message: MSG.budget_check_failed }, "budget_check_failed");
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
      throw new Stop(code === "timeout" ? { ...ids, status: "error", reason: "timeout", message: MSG.timeout } : { ...ids, status: "error", reason: "provider", message: MSG.provider }, `provider:${code}`);
    }
  }

  async function runQuestion(): Promise<ChatResult> {
    const available = toolsFor(user);
    const allowedNames = available.map((t) => t.name);
    // Bloco 1: ferramentas de PROPOSTA só entram no plano com flag + interruptor ligados E permissões do usuário
    const proposalTools = (await proposalsEnabled()) ? proposalToolsFor(user) : [];
    const changeMsg = proposalTools.length ? MSG.changeProposals : MSG.change;
    // AI-10: ORDEM explícita em área sensível (estorne, emita a nota, mande WhatsApp, dê permissão…) é recusada AQUI, antes
    // de chamar o provedor — não depende de o modelo classificar a pergunta e não consome orçamento.
    const ordered = sensitiveCommandOf(question);
    if (ordered) throw new Stop({ ...ids, status: "refused", reason: "change_request", message: `${ordered.message} ${changeMsg}` }, `change_request:${ordered.code}`);
    const history = input.conversationId ? await historyFor(input.conversationId, userIn.id, now, fp) : [];
    // ---------- 1. plano (com contexto LIMITADO da mesma conversa)
    const planRaw = await callProvider(provider!, "chat_plan", {
      system: proposalTools.length ? PLAN_SYSTEM_PROPOSALS : PLAN_SYSTEM, outputSchema: planJsonSchema(allowedNames, proposalTools.map((t) => t.name)), maxOutputTokens: AI_CHAT.maxOutputTokensPlan, outputName: PLAN_OUTPUT,
      outputDescription: proposalTools.length ? "Registra o plano: consulta (ferramentas de leitura da lista) ou UMA proposta a preparar (sem execução)." : "Registra o plano de consulta (somente ferramentas de leitura da lista).",
      instruction: "Planeje a consulta para a pergunta acima e registre o plano.",
      context: { pergunta: question, hoje: fmtDate(now), mes_atual: monthKey(now), conversa_anterior: history,
        ...(screen ? { contexto_da_tela: contextForPlan(screen) } : {}),
        ferramentas_permitidas: available.map((t) => ({ nome: t.name, finalidade: t.purpose, argumentos: t.argsHelp })),
        ...(proposalTools.length ? { propostas_permitidas: proposalTools.map((t) => ({ nome: t.name, finalidade: t.purpose, argumentos: t.argsHelp })) } : {}) },
    });
    const plan = planSchema.safeParse(planRaw);
    if (!plan.success) throw new Stop({ ...ids, status: "error", reason: "invalid_output", message: MSG.invalid }, "invalid_plan");
    if (plan.data.intencao === "pedido_de_alteracao") {
      // AI-08: área sensível (estorno, pagamento, fiscal, permissões, mensagens…) ⇒ a política do domínio e a tela certa (texto fixo)
      const sensitive = sensitiveDomainOf(question);
      throw new Stop({ ...ids, status: "refused", reason: "change_request", message: sensitive ? `${sensitive.message} ${changeMsg}` : changeMsg }, sensitive ? `change_request:${sensitive.code}` : "change_request");
    }
    if (plan.data.intencao === "propor_acao") return runProposal(plan.data.proposta ?? null, changeMsg);

    // ---------- 2. validação do plano no SERVIDOR (o modelo não é autoridade)
    const calls: { tool: NonNullable<ReturnType<typeof getReadTool>>; args: unknown; key: string }[] = [];
    for (const c of plan.data.ferramentas) {
      const name = String(c.nome).slice(0, 40);
      const tool = getReadTool(c.nome);
      if (!tool) { trail.rejected.push({ tool: name, reason: "unknown" }); continue; }
      if (!toolAllowed(user, tool)) { trail.rejected.push({ tool: name, reason: "forbidden" }); continue; }
      const args = tool.input.safeParse(c.argumentos ?? {});
      if (!args.success || (tool.check && tool.check(args.data, now))) { trail.rejected.push({ tool: name, reason: "invalid_args" }); continue; }
      const key = `${tool.name}:${JSON.stringify(args.data)}`;
      if (!calls.some((x) => x.key === key)) calls.push({ tool, args: args.data, key });
    }
    if (plan.data.intencao === "fora_do_escopo" || !calls.length) throw new Stop({ ...ids, status: "refused", reason: "out_of_scope", message: MSG.scope }, "out_of_scope");

    // ---------- 3. leituras (sessão revalidada no banco antes de ler)
    await checkCancelled();
    await revalidate();
    const results: PublicToolResult[] = [];
    for (const [k, c] of calls.slice(0, AI_CHAT.maxToolCallsPerQuestion).entries()) {
      if (!toolAllowed(user, c.tool)) { trail.rejected.push({ tool: c.tool.name, reason: "forbidden" }); continue; }
      try {
        const out = await withDeadline(c.tool.run({ user, now, screen }, c.args), c.tool.timeoutMs);
        results.push({ ...out, source: `F${k + 1}`, tool: c.tool.name });
        trail.tools.push(c.tool.name);
      } catch (e) {
        if (e instanceof NeedsInfo) {               // AI-03: alvo ausente/não identificável ⇒ pergunta do SERVIDOR (sem 2ª chamada à IA)
          trail.plan = calls.slice(0, AI_CHAT.maxToolCallsPerQuestion).map((x) => ({ tool: x.tool.name, args: x.args }));
          const res: ChatResult = { ...ids, status: "clarify", requestId: row.id, question, message: e.message, missing: e.missing, kind: "query", context: publicContext(screen) };
          await finish(res, "clarify_query");
          return res;
        }
        console.error("[ai-chat] ferramenta", c.tool.name, (e as Error)?.name ?? "erro");
        throw new Stop({ ...ids, status: "error", reason: "tool", message: MSG.tool }, `tool:${c.tool.name}`);
      }
    }
    if (!results.length) throw new Stop({ ...ids, status: "refused", reason: "out_of_scope", message: MSG.scope }, "no_allowed_tool");
    trail.plan = calls.slice(0, AI_CHAT.maxToolCallsPerQuestion).map((c) => ({ tool: c.tool.name, args: c.args }));

    // ---------- 4. resposta (contexto mínimo; números só por referência)
    const context = buildAnswerContext(question, now, results, history.map((h) => h.pergunta));
    const answerRaw = await callProvider(provider!, "chat_answer", {
      system: ANSWER_SYSTEM, outputSchema: answerJsonSchema, maxOutputTokens: AI_CHAT.maxOutputTokensAnswer, outputName: ANSWER_OUTPUT,
      outputDescription: "Registra a resposta direta ao administrador.", instruction: "Responda à pergunta usando somente os resultados acima e registre a resposta.", context,
    });
    const known = { sources: new Map(results.map((r) => [r.source, { metrics: r.metrics, periodLabel: r.metrics.find((m) => m.period)?.period ?? r.period?.label ?? null, channel: r.metrics.find((m) => m.channel)?.channel ?? null }])) };
    const v = validateAnswer(answerRaw, known);
    if (!v.ok) { console.error("[ai-chat] resposta descartada", v.reason); throw new Stop({ ...ids, status: "error", reason: "invalid_output", message: MSG.invalid }, `invalid:${v.reason}`); }

    // ---------- 5. antes de entregar: ainda cancelável/existente? sessão/permissões iguais?
    await checkCancelled();
    await revalidate();
    const caveats = [...new Set(results.flatMap((r) => r.caveats))];
    const payload: AnsweredPayload = { answer: v.value, results, caveats, askedAt: now.toISOString(), dataAsOf: now.toISOString(), rejected: trail.rejected, provider: provider!.id, context: publicContext(screen) };
    const res: ChatResult = { ...ids, status: "answered", requestId: row.id, question, ...payload };
    await finish(res, "answered");
    return res;
  }

  /**
   * Bloco 1 — PREPARA uma proposta (nunca executa). O plano só NOMEIA a ferramenta: o servidor confere a allowlist e as
   * permissões ATUAIS, revalida a sessão no banco e chama `prepare()` (leituras + prévia determinística). Sem 2ª chamada
   * à IA: o cartão é montado inteiro pelo servidor. Faltou dado ⇒ pergunta de esclarecimento, sem proposta.
   */
  async function runProposal(p: { ferramenta: string; argumentos?: Record<string, unknown> } | null, changeMsg: string): Promise<ChatResult> {
    const tool = p ? getProposalTool(p.ferramenta) : null;
    if (!p || !tool || !proposalToolAllowed(user, tool) || !(await proposalsEnabled())) {
      trail.rejected.push({ tool: String(p?.ferramenta ?? "nenhuma").slice(0, 40), reason: !tool ? "unknown" : "forbidden" });
      throw new Stop({ ...ids, status: "refused", reason: "proposal_unavailable", message: changeMsg }, "proposal_unavailable");
    }
    const args = p.argumentos ?? {};
    const record = [{ tool: tool.name, args, kind: "proposta" as const }];
    trail.plan = Buffer.byteLength(JSON.stringify(record)) <= 3_500 ? record : null;   // contexto de follow-up (limite do CHECK)
    await checkCancelled();
    await revalidate();
    if (!proposalToolAllowed(user, tool)) throw new Stop({ ...ids, status: "refused", reason: "proposal_unavailable", message: changeMsg }, "proposal_forbidden");
    let out;
    try { out = await prepareFromChat(user, { tool: tool.name, args, requestKey: input.requestKey, conversationId, chatRequestId: row.id, question, now, screen }); }
    catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") throw new Stop({ ...ids, status: "error", reason: "cancelled", message: MSG.cancelled }, "deleted");
      if (e instanceof ValidationError) throw new Stop({ ...ids, status: "refused", reason: "proposal_unavailable", message: e.message }, "proposal_invalid");
      console.error("[ai-chat] proposta", tool.name, (e as Error)?.name ?? "erro");
      throw new Stop({ ...ids, status: "error", reason: "tool", message: MSG.tool }, `proposal:${tool.name}`);
    }
    trail.tools.push(`proposta:${tool.name}`);
    await checkCancelled();
    let res: ChatResult;
    if (out.kind === "clarify") res = { ...ids, status: "clarify", requestId: row.id, question, message: out.message, missing: out.missing, kind: "proposal", context: publicContext(screen) };
    else if (out.kind === "refuse") res = { ...ids, status: "refused", reason: "proposal_unavailable", message: out.message };
    else if (out.kind === "limit") res = { ...ids, status: "refused", reason: "proposal_limit", message: out.message };
    else if (out.kind === "session") throw new Stop({ ...ids, status: "error", reason: "session", message: MSG.session }, "session_changed_during_prepare");
    else {
      // a prévia é montada com a sessão RELIDA depois de gravar (nunca com a autorização do início da pergunta)
      user = out.user;
      res = { ...ids, status: "proposal", requestId: row.id, question, proposalId: out.proposalId, proposal: (await getProposalViews(user, [out.proposalId], now)).get(out.proposalId) ?? null };
    }
    await finish(res, res.status === "refused" ? res.reason : res.status);
    return res;
  }
}

/** Contexto da resposta: só o que o servidor calculou, como DADO; tabelas encolhem (com aviso) para caber no limite. */
export function buildAnswerContext(question: string, now: Date, results: PublicToolResult[], previousQuestions: string[] = []) {
  const make = (maxRows: number) => ({
    pergunta: question, consultado_em: fmtDateTime(now), perguntas_anteriores_da_conversa: previousQuestions,
    resultados: results.map((r) => ({
      fonte: r.source, titulo: r.title,
      metricas: r.metrics.map((m) => ({ id: `${r.source}.${m.key}`, rotulo: m.label, valor: m.value, periodo: m.period ?? null, canal: m.channel ?? null })),
      tabela: r.table ? { colunas: r.table.columns, linhas: r.table.rows.slice(0, maxRows), total: r.table.total, exibidas: Math.min(r.table.rows.length, maxRows) } : null,
      limitacoes_ja_exibidas_pelo_servidor: r.caveats,
      notas: [...r.notes, ...(r.table && r.table.rows.length > maxRows ? [`Tabela reduzida para ${maxRows} linhas nesta análise; total real: ${r.table.total}.`] : [])],
    })),
  });
  for (const rows of [AI_CHAT.maxRowsPerTool, 10, 5, 0]) {
    const c = make(rows);
    if (Buffer.byteLength(JSON.stringify(c)) <= AI_CHAT.maxContextBytes) return c;
  }
  return make(0);
}

// ------------------------------------------------------------------ leitura do histórico
type StoredRow = { id: string; userId: string; conversationId: string | null; status: string; question: string; permsFingerprint: string; result: unknown; expiresAt: Date; createdAt: Date };
function readStored(user: SessionUser, r: StoredRow, now = new Date()): ChatResult {
  if (r.userId !== user.id || r.expiresAt <= now) throw new NotFoundError("Consulta");
  const ids = { requestId: r.id, conversationId: r.conversationId };
  if (r.status === "in_progress") return { ...ids, status: "in_progress", requestId: r.id, message: MSG.in_progress };
  if (r.permsFingerprint !== permsFingerprint(user)) return { ...ids, status: "error", reason: "session", message: MSG.session };
  const res = (r.result ?? {}) as Record<string, unknown>;
  if (r.status === "answered" && res.kind === "proposal" && typeof res.proposalId === "string")
    return { ...ids, status: "proposal", requestId: r.id, question: r.question, proposalId: res.proposalId, proposal: null };
  if (r.status === "answered" && res.kind === "clarify")
    return { ...ids, status: "clarify", requestId: r.id, question: r.question, message: String(res.message ?? ""), missing: Array.isArray(res.missing) ? res.missing.map(String) : [],
      kind: res.clarifyKind === "query" ? "query" : "proposal", context: (res.context as PublicScreenContext | null | undefined) ?? null };
  if (r.status === "answered") {
    const a = res.answer as { resposta?: unknown } | undefined;
    if (!a || !Array.isArray(a.resposta)) return { ...ids, status: "error", reason: "legacy", message: MSG.legacy };
    return { ...ids, status: "answered", requestId: r.id, question: r.question, ...(res as unknown as AnsweredPayload) };
  }
  if (r.status === "refused") return { ...ids, status: "refused", reason: (res.reason as "change_request" | "out_of_scope" | "proposal_unavailable" | "proposal_limit") ?? "out_of_scope", message: String(res.message ?? MSG.scope) };
  if (r.status === "cancelled") return { ...ids, status: "error", reason: "cancelled", message: MSG.cancelled };
  if (res.status === "unavailable") return { ...ids, status: "unavailable", reason: (res.reason as "budget") ?? "budget", message: String(res.message ?? MSG.internal) };
  return { ...ids, status: "error", reason: (res.reason as "internal") ?? "internal", message: String(res.message ?? MSG.internal) };
}

/** Proposta: o estado vem SEMPRE do banco (ai_proposals), com as permissões atuais — nunca do texto guardado no chat. */
async function withProposal(user: SessionUser, res: ChatResult, now = new Date()): Promise<ChatResult> {
  if (res.status !== "proposal") return res;
  return { ...res, proposal: (await getLatestProposalViews(user, [res.proposalId], now)).get(res.proposalId) ?? null };
}

/** Consulta guardada do PRÓPRIO usuário (outro usuário ou vencida ⇒ 404). Permissões mudaram ⇒ não exibe. */
export async function getAiRequest(user: SessionUser, id: string): Promise<ChatResult> {
  requirePermission(user, "ai.query");
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) throw new NotFoundError("Consulta");
  const r = await db.aiChatRequest.findFirst({ where: { id: parsed.data, userId: user.id, expiresAt: { gt: new Date() } } });
  if (!r) throw new NotFoundError("Consulta");
  return withProposal(user, readStored(user, r));
}

/** Conversas do PRÓPRIO usuário com alguma interação não vencida (mais recentes primeiro). Não consome IA. */
export async function listConversations(user: SessionUser, now = new Date()) {
  requirePermission(user, "ai.query");
  const rows = await db.aiConversation.findMany({ where: { userId: user.id, requests: { some: { expiresAt: { gt: now } } } }, orderBy: { lastMessageAt: "desc" },
    take: AI_CHAT.maxConversationsListed, select: { id: true, title: true, lastMessageAt: true } });
  return rows.map((c) => ({ id: c.id, title: c.title, lastMessageAt: c.lastMessageAt.toISOString(), lastMessageLabel: fmtDateTime(c.lastMessageAt) }));
}

/** Uma conversa do PRÓPRIO usuário: só interações não vencidas; cada uma revalidada pelas permissões atuais. */
export async function getConversation(user: SessionUser, id: string, now = new Date()): Promise<{ id: string; title: string; messages: ChatMessage[] }> {
  requirePermission(user, "ai.query");
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) throw new NotFoundError("Conversa");
  const c = await db.aiConversation.findFirst({ where: { id: parsed.data, userId: user.id }, select: { id: true, title: true } });
  if (!c) throw new NotFoundError("Conversa");
  const rows = await db.aiChatRequest.findMany({ where: { conversationId: c.id, userId: user.id, expiresAt: { gt: now } }, orderBy: { createdAt: "asc" }, take: AI_CHAT.maxMessagesPerConversation });
  if (!rows.length) throw new NotFoundError("Conversa");
  const messages = rows.map((r) => ({ id: r.id, question: r.question, askedAt: r.createdAt.toISOString(), result: readStored(user, r, now) }));
  const views = await getLatestProposalViews(user, messages.flatMap((m) => (m.result.status === "proposal" ? [m.result.proposalId] : [])), now);
  for (const m of messages) if (m.result.status === "proposal") m.result = { ...m.result, proposal: views.get(m.result.proposalId) ?? null };
  return { id: c.id, title: c.title, messages };
}

/** Exclui a conversa do PRÓPRIO usuário (e, em cascata, as interações). Ledger e auditoria ficam. Consulta em andamento é interrompida. */
export async function deleteConversation(user: SessionUser, raw: unknown) {
  requirePermission(user, "ai.query");
  const { conversationId } = z.object({ conversationId: z.string().uuid() }).strict().parse(raw);
  const live = await db.aiChatRequest.findMany({ where: { conversationId, userId: user.id, status: "in_progress" }, select: { id: true } });
  const del = await db.aiConversation.deleteMany({ where: { id: conversationId, userId: user.id } });
  if (!del.count) throw new NotFoundError("Conversa");
  for (const r of live) { cancelledByUser.add(r.id); running.get(r.id)?.abort(); }
  await audit({ actorType: "user", actorId: user.id, action: "ai.chat.conversation_deleted", entityType: "ai_conversation", entityId: conversationId, after: { interruptedInProgress: live.length } }).catch(() => undefined);
  return { deleted: true };
}

const cancelInput = z.object({ requestKey: z.string().uuid() }).strict();
/** Cancela a consulta EM ANDAMENTO do próprio usuário (por requestKey). Vale entre instâncias (status no banco). */
export async function cancelAiRequest(user: SessionUser, raw: unknown) {
  requirePermission(user, "ai.query");
  const { requestKey } = cancelInput.parse(raw);
  const r = await db.aiChatRequest.findUnique({ where: { userId_requestKey: { userId: user.id, requestKey } }, select: { id: true, status: true } });
  if (!r) throw new NotFoundError("Consulta");
  if (r.status !== "in_progress") return { cancelled: false };
  const moved = await db.aiChatRequest.updateMany({ where: { id: r.id, status: "in_progress" }, data: { status: "cancelled", errorCode: "cancelled", finishedAt: new Date(), result: { status: "error", reason: "cancelled", message: MSG.cancelled } as never } });
  cancelledByUser.add(r.id);
  setTimeout(() => cancelledByUser.delete(r.id), 120_000).unref?.();
  running.get(r.id)?.abort();
  return { cancelled: moved.count > 0 };
}

/**
 * Job `purge-ai-history`: APAGA (não esconde) o texto vencido — interações com `expires_at` passado e conversas sem
 * nenhuma interação (com 1 h de folga para não correr com uma conversa recém-criada). Não toca no ledger nem na auditoria.
 * Bloco 1: também EXPIRA propostas vencidas e APAGA as terminais com mais de 30 dias (em lote; ver proposals.service).
 * Apagar interação/conversa NÃO apaga proposta (o vínculo vira NULL; ela segue o próprio prazo).
 */
export async function purgeAiHistory(now = new Date()) {
  const requests = await db.aiChatRequest.deleteMany({ where: { expiresAt: { lte: now }, status: { not: "in_progress" } } });
  const stale = await db.aiChatRequest.deleteMany({ where: { expiresAt: { lte: now }, status: "in_progress", createdAt: { lt: new Date(now.getTime() - AI_CHAT.staleInProgressMs) } } });
  const conversations = await db.aiConversation.deleteMany({ where: { requests: { none: {} }, createdAt: { lt: new Date(now.getTime() - 3_600_000) } } });
  const proposals = await expireAndPurgeProposals(now);
  return { requests: requests.count + stale.count, conversations: conversations.count, ...proposals };
}

async function auditDenied(user: SessionUser, reason: string, extra: Record<string, unknown> = {}) {
  await audit({ actorType: "user", actorId: user.id, action: "ai.chat.denied", entityType: "ai_chat", entityId: null, after: { reason, ...extra } }).catch(() => undefined);
}
