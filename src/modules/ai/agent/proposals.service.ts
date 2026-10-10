/**
 * PROPOSTAS — Infinity AI, Bloco 1: preparar, guardar, mostrar, cancelar, preparar de novo, expirar e expurgar.
 * NADA aqui executa uma proposta: não existe estado de execução (o banco só aceita aguardando/expirada/cancelada), não
 * existe rota de execução e nenhuma função de escrita comercial é importada (teste estático).
 *  - Validade: 15 min após o preparo, pelo relógio do SERVIDOR; ler/abrir/recarregar nunca renova.
 *  - Isolamento: toda leitura/ação filtra pelo PRÓPRIO usuário (outro usuário ⇒ 404) e reavalia as permissões ATUAIS.
 *  - Idempotência: (usuário, request_key) único — a mesma requisição nunca cria duas propostas.
 *  - Limite: no máximo N propostas aguardando por usuário (contado sob trava do usuário, vale entre instâncias).
 *  - Retenção: terminais apagadas 30 dias depois (job); apagar a conversa só desfaz o vínculo (SET NULL).
 */
import { z } from "zod";
import { env } from "@config/env";
import { AI_CHAT, AI_PROPOSALS } from "@config/ai";
import { db, Prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { getSetting } from "@/modules/settings/settings.service";
import { getProposalTool, proposalToolAllowed, type ConversationSelection, type Issue, type PrepareOutcome, type ProposalPreview, type Target } from "./proposal-tools";
import { canonicalJson, fmtStore, proposalFingerprint, type Evidence } from "./proposal-model";
import { permsFingerprint } from "./session";
import type { ScreenContext } from "./screen-context";
import { actionsState, canExecuteTool, policyOf } from "../actions/policy";

/** Estados GRAVADOS aqui: aguardando/expirada/cancelada. Os de execução só o executor grava (src/modules/ai/actions). */
export type ProposalStatus = "awaiting_confirmation" | "expired" | "cancelled" | "executing" | "succeeded" | "failed" | "needs_review";
/** AI-05: o que a tela precisa para oferecer (ou não) a confirmação — calculado no SERVIDOR com a política e as flags. */
export type ExecutionView = {
  /** a ação é executável pelo assistente agora (política + handler + flags + não pausada) */
  executable: boolean;
  /** ESTE usuário pode confirmar ESTA proposta agora (permissões de execução, aguardando, sem bloqueio) */
  canExecute: boolean;
  /** ciências exigidas pela prévia do domínio (marcar cada uma antes de confirmar) */
  requiredAcks: Issue[];
  irreversible: boolean;
  undo: string | null;
  /** por que não dá para executar (texto para a tela), quando não dá */
  unavailable: string | null;
  /** depois da execução: o que mudou e onde ver; ou o erro (nada mudou) */
  effect: { summary: string; href: string | null } | null;
  error: string | null;
  executedLabel: string | null;
};
export type ProposalView =
  | { id: string; visible: true; tool: string; toolVersion: number; status: ProposalStatus; statusLabel: string; closeReason: string | null; preview: ProposalPreview;
      targets: { sku: string; label: string }[]; blockers: Issue[]; warnings: Issue[]; createdAt: string; createdLabel: string; expiresAt: string; expiresLabel: string;
      fingerprint: string; canCancel: boolean; canReprepare: boolean; supersededBy: string | null; replacedFrom?: string | null; execution: ExecutionView }
  | { id: string; visible: false; reason: "permission" | "session"; message: string; canReprepare: boolean };

export const STATUS_LABEL: Record<ProposalStatus, string> = { awaiting_confirmation: "Preparada — aguardando confirmação", expired: "Expirada", cancelled: "Cancelada",
  executing: "Executando…", succeeded: "Executada", failed: "Falhou — nada foi alterado", needs_review: "Precisa de revisão" };
const NOT_EXECUTABLE_LABEL = "Preparada — aguardando (execução indisponível)";
const HIDDEN = {
  permission: "Você não tem mais acesso a este tipo de proposta ou aos dados dela; o conteúdo não é exibido.",
  session: "Suas permissões mudaram desde que esta proposta foi preparada; o conteúdo não é exibido. Prepare de novo para ver com os dados atuais.",
} as const;

/** Flag de deploy (chat + propostas) E interruptor operacional. Falha ao ler o interruptor ⇒ desligado. */
export async function proposalsEnabled(): Promise<boolean> {
  if (!env.AI_CHAT_ENABLED || !env.AI_PROPOSALS_ENABLED) return false;
  try { return (await getSetting<unknown>("ai.proposals.enabled", false)) === true; } catch { return false; }
}

// ------------------------------------------------------------------ contexto da conversa (calculado pelo SERVIDOR)
type StoredResult = { results?: { title?: string; table?: { columns?: string[]; rows?: string[][]; total?: number } | null }[] };
/** Última lista de produtos EXIBIDA nesta conversa (tabela com coluna SKU de uma resposta do servidor). Sem lista ⇒ null. */
export async function conversationSelection(user: SessionUser, conversationId: string | null, now: Date): Promise<ConversationSelection> {
  if (!conversationId) return null;
  // só interações que o usuário AINDA pode ver (mesma impressão de permissões): o que foi ocultado não é reaproveitado
  const rows = await db.aiChatRequest.findMany({ where: { conversationId, userId: user.id, permsFingerprint: permsFingerprint(user), status: "answered", expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" }, take: AI_CHAT.maxHistoryTurns, select: { result: true } });
  for (const r of rows) {
    const res = (r.result ?? {}) as StoredResult;
    for (const t of res.results ?? []) {
      const i = t.table?.columns?.indexOf("SKU") ?? -1;
      if (i < 0 || !t.table?.rows?.length) continue;
      const skus = [...new Set(t.table.rows.map((row) => String(row[i] ?? "").trim()).filter(Boolean))];
      return { skus, total: Number(t.table.total ?? skus.length), source: String(t.title ?? "resposta anterior").slice(0, 80) };
    }
  }
  return null;
}
/**
 * EVIDÊNCIA contra a qual os argumentos do modelo são conferidos (ver `Evidence` em proposal-model.ts):
 *  - `current`: a pergunta atual;
 *  - `chain`: a CONTINUAÇÃO da mesma operação pendente — perguntas imediatamente anteriores desta conversa cujo resultado
 *    foi um ESCLARECIMENTO da MESMA ferramenta (mais recente primeiro), que o usuário ainda pode ver. Para no primeiro
 *    turno que não é isso (proposta já preparada = operação ENCERRADA; outra ferramenta; consulta; recusa).
 * Sem conversa (Nova conversa) ⇒ só a pergunta atual.
 */
type PlanItem = { tool?: string; kind?: string };
export async function conversationEvidence(user: SessionUser, conversationId: string | null, now: Date, current: string, toolName: string, excludeId?: string): Promise<Evidence> {
  if (!conversationId) return { current, chain: [] };
  const rows = await db.aiChatRequest.findMany({ where: { conversationId, userId: user.id, permsFingerprint: permsFingerprint(user), status: { in: ["answered", "refused", "failed", "cancelled"] }, expiresAt: { gt: now }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    orderBy: { createdAt: "desc" }, take: AI_CHAT.maxHistoryTurns, select: { question: true, plan: true, result: true } });
  const chain: string[] = [];
  for (const r of rows) {
    const prop = Array.isArray(r.plan) ? (r.plan as PlanItem[]).find((p) => p.kind === "proposta") : undefined;
    if (!prop || prop.tool !== toolName || (r.result as { kind?: string } | null)?.kind !== "clarify") break;
    chain.push(r.question);
  }
  return { current, chain };
}

// ------------------------------------------------------------------ autorização ATUAL (revisão do PR #19)
type AnyProposalTool = NonNullable<ReturnType<typeof getProposalTool>>;
/**
 * Sessão e permissões RELIDAS DO BANCO (mesmo mecanismo do chat: `loadSessionUser` + impressão de permissões). O
 * preparo pode demorar (leituras); o que vale é a autorização no momento de GRAVAR e de ENTREGAR, não a do início.
 * null ⇒ usuário desativado/removido, sem `ai.query`, sem as permissões da ferramenta ou com permissões diferentes.
 */
async function currentAuth(user: SessionUser, tool: AnyProposalTool): Promise<SessionUser | null> {
  const fresh = await loadSessionUser(user.id);
  if (!fresh || !fresh.permissions.includes("ai.query") || !proposalToolAllowed(fresh, tool) || permsFingerprint(fresh) !== permsFingerprint(user)) return null;
  return fresh;
}
const SESSION_MSG = "Sua sessão ou suas permissões mudaram enquanto a proposta era preparada; nada foi exibido. Peça de novo.";

/**
 * Encerra (CANCELADA, motivo `revoked`) uma proposta AGUARDANDO que foi gravada sob uma autorização que deixou de valer
 * durante o preparo — ela nunca fica utilizável com a autorização antiga. Transição + auditoria na mesma transação.
 */
export async function revokeProposal(userId: string, proposalId: string, now = new Date()) {
  await db.$transaction(async (tx) => {
    const moved = await tx.aiProposal.updateMany({ where: { id: proposalId, userId, status: "awaiting_confirmation" }, data: { status: "cancelled", closedAt: now, closeReason: "revoked" } });
    if (moved.count) await audit({ actorType: "system", action: "ai.proposal.revoked", entityType: "ai_proposal", entityId: proposalId, after: { reason: "authorization_changed_during_prepare", userId } }, tx);
  });
}

// ------------------------------------------------------------------ gravação
class LimitReached extends Error {}
/** desligado (interruptor/flag) ou autorização mudou ANTES de gravar: nada é gravado */
class NotPersisted extends Error { constructor(readonly why: "disabled" | "session") { super(why); } }
type Ready = Extract<PrepareOutcome, { kind: "ready" }>;
const sizeOk = (v: unknown, max: number) => Buffer.byteLength(canonicalJson(v)) <= max;

/**
 * Grava a proposta (ou devolve a já gravada para a mesma requisição). Tudo numa transação curta SEM chamada à IA:
 * trava do usuário → interruptor ainda ligado? → autorização ainda igual? → vence as próprias expiradas → limite de
 * ativas → (opcional) encerra a substituída → insere. Reconferir o interruptor AQUI fecha a corrida com o desligamento
 * (o rollback desliga e trava a tabela — docs/rollback/20261012120000_ai_proposals.down.sql).
 */
async function persist(user: SessionUser, tool: AnyProposalTool, ready: Ready, link: { requestKey: string; conversationId: string | null; chatRequestId: string | null; supersedes?: string }, now: Date) {
  const M = AI_PROPOSALS.maxBytes;
  if (!sizeOk(ready.preview, M.preview) || !sizeOk(ready.observed, M.observed) || !sizeOk(ready.targets, M.targets) || !sizeOk(ready.params, M.params) || !sizeOk(ready.blockers, M.issues) || !sizeOk(ready.warnings, M.issues))
    throw new ValidationError("A proposta ficou grande demais para ser preparada. Reduza a quantidade de itens.", "proposal");
  const fingerprint = proposalFingerprint({ tool: tool.name, toolVersion: tool.version, targets: ready.targets, params: ready.params, observed: ready.observed });
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai_proposals:${user.id}`}))`;
      const again = await tx.aiProposal.findUnique({ where: { userId_requestKey: { userId: user.id, requestKey: link.requestKey } }, select: { id: true } });
      if (again) return { id: again.id, created: false };
      if (!(await proposalsEnabled())) throw new NotPersisted("disabled");
      if (!(await currentAuth(user, tool))) throw new NotPersisted("session");
      await tx.$executeRaw`UPDATE ai_proposals SET status = 'expired', closed_at = expires_at, close_reason = 'expired'
        WHERE user_id = ${user.id}::uuid AND status = 'awaiting_confirmation' AND expires_at <= ${now}`;
      if (link.supersedes) {                       // uma proposta só é substituída UMA vez (duas abas ⇒ a 2ª recebe a mesma nova)
        const orig = await tx.aiProposal.findFirst({ where: { id: link.supersedes, userId: user.id }, select: { supersededBy: true } });
        if (orig?.supersededBy) return { id: orig.supersededBy, created: false };
        await tx.aiProposal.updateMany({ where: { id: link.supersedes, userId: user.id, status: "awaiting_confirmation" }, data: { status: "cancelled", closedAt: now, closeReason: "superseded" } });
      }
      const active = await tx.aiProposal.count({ where: { userId: user.id, status: "awaiting_confirmation" } });
      if (active >= AI_PROPOSALS.maxActivePerUser) throw new LimitReached();
      const row = await tx.aiProposal.create({ data: { userId: user.id, conversationId: link.conversationId, chatRequestId: link.chatRequestId, requestKey: link.requestKey,
        tool: tool.name, toolVersion: tool.version, targets: ready.targets as never, params: ready.params as never, preview: ready.preview as never, observed: ready.observed as never,
        blockers: ready.blockers as never, warnings: ready.warnings as never, fingerprint, permsFingerprint: permsFingerprint(user), createdAt: now, expiresAt: new Date(now.getTime() + AI_PROPOSALS.ttlMs) }, select: { id: true } });
      if (link.supersedes) await tx.aiProposal.updateMany({ where: { id: link.supersedes, userId: user.id, supersededBy: null }, data: { supersededBy: row.id } });
      await audit({ actorType: "user", actorId: user.id, action: "ai.proposal.prepared", entityType: "ai_proposal", entityId: row.id,
        after: { tool: tool.name, toolVersion: tool.version, fingerprint, targets: ready.targets.length, blockers: ready.blockers.map((b) => b.code).slice(0, 30), warnings: ready.warnings.length,
          via: link.supersedes ? "reprepare" : "chat", supersedes: link.supersedes ?? null, expiresAt: new Date(now.getTime() + AI_PROPOSALS.ttlMs).toISOString() } }, tx);
      return { id: row.id, created: true };
    }, { maxWait: 5_000, timeout: 10_000 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const r = await db.aiProposal.findUnique({ where: { userId_requestKey: { userId: user.id, requestKey: link.requestKey } }, select: { id: true } });
      if (r) return { id: r.id, created: false };
    }
    throw e;
  }
}

export type PrepareResult =
  | { kind: "clarify"; message: string; missing: string[] }
  | { kind: "refuse"; message: string }
  | { kind: "limit"; message: string }
  /** autorização mudou durante o preparo: nada entregue; se algo chegou a ser gravado, foi encerrado (`revoked`) */
  | { kind: "session"; message: string }
  /** `user` = sessão RELIDA depois de gravar: é com ela que a prévia pode ser montada e entregue */
  | { kind: "proposal"; proposalId: string; created: boolean; user: SessionUser };
const LIMIT_MSG = `Você já tem ${AI_PROPOSALS.maxActivePerUser} propostas aguardando. Cancele alguma ou espere expirarem (${AI_PROPOSALS.ttlMs / 60_000} min) antes de preparar outra.`;
const DISABLED_MSG = "A preparação de propostas está desligada neste momento.";

/** Grava e RECONFERE a autorização depois de gravar (o preparo e a gravação levam tempo). Falhou ⇒ encerra o que gravou. */
async function persistChecked(user: SessionUser, tool: AnyProposalTool, ready: Ready, link: Parameters<typeof persist>[3], now: Date): Promise<PrepareResult> {
  let r: { id: string; created: boolean };
  try { r = await persist(user, tool, ready, link, now); }
  catch (e) {
    if (e instanceof LimitReached) return { kind: "limit", message: LIMIT_MSG };
    if (e instanceof NotPersisted) return e.why === "disabled" ? { kind: "refuse", message: DISABLED_MSG } : { kind: "session", message: SESSION_MSG };
    throw e;
  }
  const fresh = await currentAuth(user, tool);
  if (!fresh) { if (r.created) await revokeProposal(user.id, r.id, now); return { kind: "session", message: SESSION_MSG }; }
  return { kind: "proposal", proposalId: r.id, created: r.created, user: fresh };
}

/**
 * Prepara a proposta pedida no chat. `tool`/`args` vêm do PLANO (não confiáveis): nome na allowlist, permissões
 * cumulativas, argumentos estritos e com EVIDÊNCIA no que o usuário escreveu. Chamado SEM transação aberta e sem IA.
 */
export async function prepareFromChat(user: SessionUser, p: { tool: string; args: unknown; requestKey: string; conversationId: string | null; chatRequestId: string; question: string; now: Date; screen?: ScreenContext | null }): Promise<PrepareResult> {
  const tool = getProposalTool(p.tool);
  if (!tool || !proposalToolAllowed(user, tool)) return { kind: "refuse", message: "Essa proposta não está disponível para o seu acesso." };
  const args = tool.input.safeParse(p.args ?? {});
  if (!args.success) return { kind: "clarify", missing: [], message: "Não consegui montar a proposta com o que foi pedido. Reformule dizendo exatamente o produto, a quantidade ou o desconto e o período." };
  const [evidence, selection] = await Promise.all([conversationEvidence(user, p.conversationId, p.now, p.question, tool.name, p.chatRequestId), conversationSelection(user, p.conversationId, p.now)]);
  const out = await tool.prepare({ user, now: p.now, evidence, selection, screen: p.screen ?? null }, args.data);
  if (out.kind !== "ready") return out;
  return persistChecked(user, tool, out, { requestKey: p.requestKey, conversationId: p.conversationId, chatRequestId: p.chatRequestId }, p.now);
}

// ------------------------------------------------------------------ leitura
type Row = NonNullable<Awaited<ReturnType<typeof db.aiProposal.findFirst>>>;
const effectiveStatus = (r: Pick<Row, "status" | "expiresAt">, now: Date): ProposalStatus =>
  r.status === "awaiting_confirmation" && r.expiresAt <= now ? "expired" : (r.status as ProposalStatus);

type ActionsState = Awaited<ReturnType<typeof actionsState>>;
/** estados terminais SEM efeito: dá para preparar de novo (executada/executando/em revisão, não) */
const REPREPARABLE: ProposalStatus[] = ["expired", "cancelled", "failed"];

function executionOf(user: SessionUser, r: Row, status: ProposalStatus, st: ActionsState): ExecutionView {
  const policy = policyOf(r.tool);
  const executable = !!policy?.executable && st.enabled && !st.paused.has(r.tool);
  const warnings = (r.warnings as Issue[]) ?? [];
  const blockers = (r.blockers as Issue[]) ?? [];
  const res = (r.result ?? null) as { effect?: { summary?: string; href?: string }; error?: string; changed?: string } | null;
  const unavailable = !policy?.executable ? policy?.whyNot ?? "A execução desta ação pelo assistente não está disponível."
    : !st.enabled ? "A execução pelo assistente está desligada neste momento."
    : st.paused.has(r.tool) ? "Esta ação está pausada pela administração."
    : !canExecuteTool(user, r.tool) ? "Seu acesso permite preparar, mas não executar esta ação."
    : blockers.length ? "A proposta tem bloqueios: corrija e prepare de novo." : null;
  return {
    executable,
    canExecute: executable && status === "awaiting_confirmation" && !blockers.length && canExecuteTool(user, r.tool),
    requiredAcks: warnings.filter((w) => w.code.startsWith("ack:")),
    irreversible: !!policy?.irreversible, undo: policy?.undo ?? null, unavailable: status === "awaiting_confirmation" ? unavailable : null,
    effect: status === "succeeded" && res?.effect?.summary ? { summary: String(res.effect.summary), href: typeof res.effect.href === "string" && /^\/admin\//.test(res.effect.href) ? res.effect.href : null } : null,
    error: status === "failed" ? String(res?.error ?? "A execução falhou. Nada foi alterado.") : status === "cancelled" && r.closeReason === "changed" ? String(res?.changed ?? "Os dados mudaram desde a prévia.") : null,
    executedLabel: r.executedAt ? fmtStore(r.executedAt) : null,
  };
}

function toView(user: SessionUser, r: Row, now: Date, st: ActionsState): ProposalView {
  const tool = getProposalTool(r.tool);
  const allowed = !!tool && proposalToolAllowed(user, tool);
  if (!allowed) return { id: r.id, visible: false, reason: "permission", message: HIDDEN.permission, canReprepare: false };
  if (r.permsFingerprint !== permsFingerprint(user)) return { id: r.id, visible: false, reason: "session", message: HIDDEN.session, canReprepare: REPREPARABLE.includes(effectiveStatus(r, now)) || effectiveStatus(r, now) === "awaiting_confirmation" };
  const status = effectiveStatus(r, now);
  const execution = executionOf(user, r, status, st);
  const statusLabel = status === "awaiting_confirmation" && !execution.executable ? NOT_EXECUTABLE_LABEL : STATUS_LABEL[status];
  return { id: r.id, visible: true, tool: r.tool, toolVersion: r.toolVersion, status, statusLabel, closeReason: status === "expired" ? "expired" : r.closeReason,
    preview: r.preview as ProposalPreview, targets: (r.targets as Target[]).map((t) => ({ sku: t.sku, label: t.label })), blockers: r.blockers as Issue[], warnings: r.warnings as Issue[],
    createdAt: r.createdAt.toISOString(), createdLabel: fmtStore(r.createdAt), expiresAt: r.expiresAt.toISOString(), expiresLabel: fmtStore(r.expiresAt), fingerprint: r.fingerprint,
    canCancel: status === "awaiting_confirmation", canReprepare: REPREPARABLE.includes(status) && !r.supersededBy, supersededBy: r.supersededBy, execution };
}

/**
 * Marca como expirada (se ainda aguardava e venceu). Condicional: nunca "ressuscita" nem renova nada. O encerramento é o
 * próprio `expires_at` (a retenção de 30 dias conta da expiração, não de quando alguém abriu a tela).
 */
async function settleExpired(ids: string[], now: Date) {
  if (ids.length) await db.$executeRaw`UPDATE ai_proposals SET status = 'expired', closed_at = expires_at, close_reason = 'expired'
    WHERE id = ANY(${ids}::uuid[]) AND status = 'awaiting_confirmation' AND expires_at <= ${now}`.catch(() => undefined);
}

/** Propostas do PRÓPRIO usuário, como a tela mostra (outro usuário ⇒ simplesmente não aparecem). Não consome IA. */
export async function getProposalViews(user: SessionUser, ids: string[], now = new Date()): Promise<Map<string, ProposalView>> {
  requirePermission(user, "ai.query");
  const valid = ids.filter((x) => z.string().uuid().safeParse(x).success).slice(0, AI_CHAT.maxMessagesPerConversation);
  if (!valid.length) return new Map();
  const [rows, st] = await Promise.all([db.aiProposal.findMany({ where: { id: { in: valid }, userId: user.id } }), actionsState()]);
  await settleExpired(rows.filter((r) => effectiveStatus(r, now) === "expired" && r.status === "awaiting_confirmation").map((r) => r.id), now);
  return new Map(rows.map((r) => [r.id, toView(user, r, now, st)]));
}
/**
 * Para a CONVERSA: se a proposta foi preparada de novo, mostra a mais recente da cadeia (do próprio usuário), marcada
 * como substituta — a mensagem antiga nunca exibe uma prévia velha como se fosse a atual.
 */
export async function getLatestProposalViews(user: SessionUser, ids: string[], now = new Date()): Promise<Map<string, ProposalView>> {
  const views = await getProposalViews(user, ids, now);
  const out = new Map<string, ProposalView>();
  for (const id of ids) {
    let v = views.get(id); let hops = 0;
    while (v && v.visible && v.supersededBy && hops++ < 10) { const next = (await getProposalViews(user, [v.supersededBy], now)).get(v.supersededBy); if (!next) break; v = next; }
    if (v) out.set(id, v.visible && v.id !== id ? { ...v, replacedFrom: id } : v);
  }
  return out;
}
export async function getProposalView(user: SessionUser, id: string, now = new Date()): Promise<ProposalView> {
  const v = (await getProposalViews(user, [id], now)).get(id);
  if (!v) throw new NotFoundError("Proposta");
  return v;
}

// ------------------------------------------------------------------ ações do usuário
const idInput = z.object({ proposalId: z.string().uuid() }).strict();
/** Cancela proposta AGUARDANDO do próprio usuário. Expirada/cancelada ⇒ devolve o estado atual, sem mudar nada. */
export async function cancelProposal(user: SessionUser, raw: unknown, now = new Date()): Promise<ProposalView> {
  requirePermission(user, "ai.query");
  const { proposalId } = idInput.parse(raw);
  const r = await db.aiProposal.findFirst({ where: { id: proposalId, userId: user.id } });
  if (!r) throw new NotFoundError("Proposta");
  const tool = getProposalTool(r.tool);
  if (!tool || !proposalToolAllowed(user, tool)) return toView(user, r, now, await actionsState());
  // transição CONDICIONAL + evento na MESMA transação: falha de um desfaz o outro; duas abas ⇒ uma transição, um evento
  await db.$transaction(async (tx) => {
    const moved = await tx.aiProposal.updateMany({ where: { id: r.id, userId: user.id, status: "awaiting_confirmation", expiresAt: { gt: now } }, data: { status: "cancelled", closedAt: now, closeReason: "user" } });
    if (moved.count) await audit({ actorType: "user", actorId: user.id, action: "ai.proposal.cancelled", entityType: "ai_proposal", entityId: r.id, after: { tool: r.tool, fingerprint: r.fingerprint } }, tx);
  });
  return getProposalView(user, r.id, now);
}

const reprepareInput = z.object({ proposalId: z.string().uuid(), requestKey: z.string().uuid() }).strict();
/**
 * PREPARA DE NOVO a partir dos parâmetros normalizados de uma proposta do próprio usuário: nova leitura das condições,
 * nova proposta (novo id, nova validade). Sem chamada à IA. A anterior, se ainda aguardava, é cancelada como "substituída".
 */
export async function reprepareProposal(user: SessionUser, raw: unknown, now = new Date()): Promise<PrepareResult> {
  requirePermission(user, "ai.query");
  const { proposalId, requestKey } = reprepareInput.parse(raw);
  const dup = await db.aiProposal.findUnique({ where: { userId_requestKey: { userId: user.id, requestKey } }, select: { id: true } });
  if (dup) {
    const t = getProposalTool((await db.aiProposal.findUniqueOrThrow({ where: { id: dup.id }, select: { tool: true } })).tool);
    const fresh = t ? await currentAuth(user, t) : null;
    return fresh ? { kind: "proposal", proposalId: dup.id, created: false, user: fresh } : { kind: "session", message: SESSION_MSG };
  }
  if (!(await proposalsEnabled())) return { kind: "refuse", message: DISABLED_MSG };
  const r = await db.aiProposal.findFirst({ where: { id: proposalId, userId: user.id } });
  if (!r) throw new NotFoundError("Proposta");
  const tool = getProposalTool(r.tool);
  if (!tool || !proposalToolAllowed(user, tool)) return { kind: "refuse", message: HIDDEN.permission };
  if (r.supersededBy) return { kind: "refuse", message: "Esta proposta já foi preparada de novo. Use a mais recente." };
  // AI-05: executada, em execução ou em revisão NÃO é preparada de novo (evita repetir um efeito); aguardando é substituída
  if (r.status === "executing" || r.status === "succeeded" || r.status === "needs_review") return { kind: "refuse", message: "Esta proposta já foi executada (ou está em execução/revisão) e não pode ser preparada de novo. Peça uma nova na conversa, se precisar." };
  const params = Object.fromEntries(Object.entries((r.params ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined));
  const args = tool.input.safeParse(params);
  if (!args.success) return { kind: "refuse", message: "Não foi possível preparar de novo esta proposta. Peça de novo na conversa." };
  const out = await tool.prepare({ user, now, evidence: { current: "", chain: [] }, selection: null, reprepare: true }, args.data);
  if (out.kind !== "ready") return out;
  return persistChecked(user, tool, out, { requestKey, conversationId: r.conversationId, chatRequestId: null, supersedes: r.id }, now);
}

// ------------------------------------------------------------------ job (purge-ai-history)
/**
 * EXPIRA (aguardando com prazo vencido) e APAGA (terminais há mais de 30 dias) — em lotes limitados, com
 * `FOR UPDATE SKIP LOCKED` (duas instâncias nunca disputam a mesma linha). Não toca ledger nem auditoria.
 */
export async function expireAndPurgeProposals(now = new Date()) {
  const batch = AI_PROPOSALS.jobBatch;
  const expired = await db.$executeRaw`
    UPDATE ai_proposals SET status = 'expired', closed_at = expires_at, close_reason = 'expired'
    WHERE id IN (SELECT id FROM ai_proposals WHERE status = 'awaiting_confirmation' AND expires_at <= ${now} ORDER BY expires_at LIMIT ${batch} FOR UPDATE SKIP LOCKED)`;
  const cutoff = new Date(now.getTime() - AI_PROPOSALS.retentionDays * 86_400_000);
  // só propostas SEM efeito (expiradas/canceladas); executadas, falhas e em revisão são EVIDÊNCIA e não expiram (decisão do dono)
  const purged = await db.$executeRaw`
    DELETE FROM ai_proposals
    WHERE id IN (SELECT id FROM ai_proposals WHERE status IN ('expired', 'cancelled') AND closed_at <= ${cutoff} ORDER BY closed_at LIMIT ${batch} FOR UPDATE SKIP LOCKED)`;
  return { proposalsExpired: expired, proposalsPurged: purged };
}
