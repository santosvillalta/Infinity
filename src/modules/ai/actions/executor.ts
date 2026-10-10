/**
 * EXECUTOR DE PROPOSTAS CONFIRMADAS — Infinity AI (AI-05..AI-07). Único caminho de escrita do assistente; chamado SÓ pela
 * rota de confirmação (clique humano com a impressão digital da prévia). O modelo nunca chega aqui: nenhuma conversa,
 * texto ("sim", "confirmo") ou ferramenta do agente executa algo (o agente não importa este módulo — teste estático).
 *
 *   confirmar {proposalId, fingerprint, acks, irreversibleAck}
 *     → proposta do PRÓPRIO usuário (outro ⇒ 404) → política executável + flags/interruptores + ação não pausada
 *     → sessão e permissões RELIDAS do banco (executar exige `ai.execute.<domínio>` + permissão do domínio; permissões
 *       diferentes das da prévia ⇒ preparar de novo) → aguardando, não vencida, fingerprint igual, sem bloqueios,
 *       ciências exigidas marcadas, 2ª confirmação se irreversível
 *     → FILTRO: prepara de novo com o estado atual; impressão diferente ⇒ "mudou" (nada executado)
 *     → CLAIM atômico: awaiting → executing, epoch + 1, lease (só UMA aba/clique/instância vence)
 *     → TRANSAÇÃO DO EFEITO (curta; sem IA, sem rede): proposta FOR UPDATE com o MEU epoch → alvos travados e
 *       reconferidos (divergiu ⇒ "mudou", sem efeito) → service de domínio com a marca idempotente → succeeded +
 *       auditoria — TUDO no mesmo commit. Erro ⇒ rollback ⇒ failed (só se ainda for a minha execução).
 *   Queda do processo entre o claim e o commit ⇒ fica `executing` até o lease vencer; o job `reconcile-ai-proposals`
 *   trava a proposta (espera qualquer transação em curso), procura o efeito pela marca e, sem efeito, REVOGA o epoch e
 *   marca failed no mesmo commit — um executor antigo que retome vê o epoch novo e não grava (fencing). Sem retry.
 */
import { z } from "zod";
import { AI_ACTIONS } from "@config/ai";
import { db, Prisma } from "@/lib/db";
import { DomainError, NotFoundError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { getProposalTool, proposalToolAllowed, type Issue } from "@/modules/ai/agent/proposal-tools";
import { proposalFingerprint } from "@/modules/ai/agent/proposal-model";
import { permsFingerprint } from "@/modules/ai/agent/session";
import { getProposalView, type ProposalView } from "@/modules/ai/agent/proposals.service";
import { actionsState, policyOf } from "./policy";
import { handlerOf, type ExecResult, type ProposalRow } from "./handlers";

export const confirmInput = z.object({
  proposalId: z.string().uuid(),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  acks: z.array(z.string().max(160)).max(60).default([]),
  irreversibleAck: z.boolean().optional(),
}).strict();

export type ConfirmOutcome = "succeeded" | "changed" | "failed" | "refused" | "already";
export type ConfirmResult = { outcome: ConfirmOutcome; message: string; code: string; proposal: ProposalView | null };

/** códigos de ciência que a prévia do domínio exige (avisos `ack:*`) */
export const requiredAcks = (warnings: unknown) => (Array.isArray(warnings) ? (warnings as Issue[]) : []).filter((w) => typeof w?.code === "string" && w.code.startsWith("ack:")).map((w) => w.code);

class Fenced extends Error {}
// ------------------------------------------------------------------ ganchos de TESTE (pausar entre etapas; nunca em produção)
type Hooks = { afterClaim?: (id: string) => Promise<void>; beforeEffect?: (id: string) => Promise<void>; beforeCommit?: (id: string) => Promise<void> };
let hooks: Hooks = {};
export function setExecutorHooksForTests(h: Hooks | null) { hooks = h ?? {}; }

const MSG = {
  notExecutable: "Esta ação não é executada pelo assistente. Faça a mudança na tela própria do painel.",
  disabled: "A execução pelo assistente está desligada neste momento. Nada foi alterado.",
  paused: "Esta ação está pausada pela administração. Nada foi alterado.",
  session: "Sua sessão ou suas permissões mudaram. Nada foi alterado. Prepare a proposta de novo.",
  forbidden: "Seu acesso não permite executar esta ação. Nada foi alterado.",
  permsChanged: "Suas permissões mudaram desde a prévia. Nada foi alterado. Prepare a proposta de novo.",
  expired: "A proposta expirou. Nada foi alterado. Prepare de novo para ver os dados atuais.",
  fingerprint: "Esta não é a prévia atual desta proposta (outra aba ou tela desatualizada). Nada foi alterado. Recarregue.",
  blocked: "A proposta tem bloqueios e não pode ser executada assim. Nada foi alterado.",
  ack: "Marque que está ciente de cada aviso exigido antes de confirmar. Nada foi alterado.",
  irreversible: "Esta ação não pode ser desfeita: marque a confirmação de irreversibilidade. Nada foi alterado.",
  changed: "Os dados mudaram desde a prévia. Nada foi alterado. Prepare de novo para ver a situação atual.",
  internal: "Não foi possível executar agora. Nada foi alterado.",
} as const;
const ALREADY: Record<string, string> = {
  executing: "Esta proposta já está sendo executada.", succeeded: "Esta proposta já foi executada.", failed: "Esta proposta já foi tentada e falhou; nada foi alterado. Prepare de novo.",
  needs_review: "Esta proposta precisa de revisão humana antes de qualquer nova tentativa.", cancelled: "Esta proposta foi cancelada.", expired: MSG.expired,
};

const rowOf = (r: { id: string; tool: string; toolVersion: number; params: unknown; observed: unknown; targets: unknown }): ProposalRow =>
  ({ id: r.id, tool: r.tool, toolVersion: r.toolVersion, params: (r.params ?? {}) as Record<string, unknown>, observed: (r.observed ?? {}) as Record<string, unknown>, targets: (r.targets ?? []) as ProposalRow["targets"] });

async function viewFor(user: SessionUser, id: string) { try { return await getProposalView(user, id); } catch { return null; } }
async function auditAttempt(userId: string, proposalId: string, outcome: string, extra: Record<string, unknown> = {}, tx?: Prisma.TransactionClient) {
  await audit({ actorType: "user", actorId: userId, action: outcome === "succeeded" ? "ai.proposal.executed" : `ai.proposal.confirm_${outcome}`, entityType: "ai_proposal", entityId: proposalId,
    after: { via: "infinity_ai", outcome, ...extra } }, tx).catch(() => undefined);
}

/** Falha registrada SÓ se a execução ainda é minha (status executing + mesmo epoch). Se o commit do efeito aconteceu, não muda nada. */
async function markFailed(id: string, epoch: number, code: string, now: Date, message: string) {
  return db.$executeRaw`UPDATE ai_proposals SET status = 'failed', close_reason = 'failed', closed_at = ${now}, lease_until = NULL, error_code = ${code.slice(0, 64)},
    result = ${JSON.stringify({ error: message.slice(0, 500) })}::jsonb WHERE id = ${id}::uuid AND status = 'executing' AND epoch = ${epoch}`;
}

export async function confirmProposal(userIn: SessionUser, raw: unknown, opts: { now?: Date } = {}): Promise<ConfirmResult> {
  requirePermission(userIn, "ai.query");
  const input = confirmInput.parse(raw);
  const now = opts.now ?? new Date();
  const r = await db.aiProposal.findFirst({ where: { id: input.proposalId, userId: userIn.id } });
  if (!r) throw new NotFoundError("Proposta");
  const done = async (outcome: ConfirmOutcome, code: string, message: string, user: SessionUser = userIn): Promise<ConfirmResult> => {
    if (outcome !== "succeeded") await auditAttempt(userIn.id, r.id, outcome, { code, tool: r.tool });
    return { outcome, code, message, proposal: await viewFor(user, r.id) };
  };

  const policy = policyOf(r.tool); const handler = handlerOf(r.tool); const tool = getProposalTool(r.tool);
  if (!policy?.executable || !handler || !tool) return done("refused", "not_executable", policy?.whyNot ?? MSG.notExecutable);
  const st = await actionsState();
  if (!st.enabled) return done("refused", "disabled", MSG.disabled);
  if (st.paused.has(r.tool)) return done("refused", "paused", MSG.paused);
  // sessão e permissões RELIDAS do banco: quem confirma tem de poder executar AGORA
  const user = await loadSessionUser(userIn.id);
  if (!user || permsFingerprint(user) !== permsFingerprint(userIn)) return done("refused", "session", MSG.session);
  if (!user.permissions.includes("ai.query") || !proposalToolAllowed(user, tool) || !policy.execute.every((p) => hasPermission(user, p))) return done("refused", "forbidden", MSG.forbidden, user);
  if (r.permsFingerprint !== permsFingerprint(user)) return done("refused", "perms_changed", MSG.permsChanged, user);
  if (r.status !== "awaiting_confirmation") return done("already", r.status, ALREADY[r.status] ?? MSG.internal, user);
  if (r.expiresAt <= now) {
    await db.$executeRaw`UPDATE ai_proposals SET status = 'expired', closed_at = expires_at, close_reason = 'expired' WHERE id = ${r.id}::uuid AND status = 'awaiting_confirmation' AND expires_at <= ${now}`;
    return done("refused", "expired", MSG.expired, user);
  }
  if (input.fingerprint !== r.fingerprint) return done("refused", "fingerprint", MSG.fingerprint, user);
  if (Array.isArray(r.blockers) && r.blockers.length) return done("refused", "blocked", MSG.blocked, user);
  const need = requiredAcks(r.warnings);
  if (need.some((c) => !input.acks.includes(c))) return done("refused", "ack_missing", MSG.ack, user);
  if (policy.irreversible && input.irreversibleAck !== true) return done("refused", "irreversible_ack", MSG.irreversible, user);

  // ---------- FILTRO RÁPIDO: o estado atual ainda gera a MESMA prévia? (a garantia final é a reconferência na transação)
  const params = Object.fromEntries(Object.entries((r.params ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined));
  const args = tool.input.safeParse(params);
  const again = args.success ? await tool.prepare({ user, now, evidence: { current: "", chain: [] }, selection: null, reprepare: true }, args.data) : null;
  const fp = again?.kind === "ready" ? proposalFingerprint({ tool: tool.name, toolVersion: tool.version, targets: again.targets, params: again.params, observed: again.observed }) : null;
  if (fp !== r.fingerprint || (again?.kind === "ready" && again.blockers.length)) {
    const why = again?.kind === "ready" ? "a prévia recalculada agora é diferente da que você viu" : again ? again.message : "não foi possível recalcular a prévia";
    await db.$transaction(async (tx) => {
      const moved = await tx.aiProposal.updateMany({ where: { id: r.id, status: "awaiting_confirmation" }, data: { status: "cancelled", closeReason: "changed", closedAt: now, result: { changed: why.slice(0, 300) } } });
      if (moved.count) await audit({ actorType: "user", actorId: user.id, action: "ai.proposal.changed", entityType: "ai_proposal", entityId: r.id, after: { via: "infinity_ai", stage: "filter", tool: r.tool } }, tx);
    });
    return { outcome: "changed", code: "changed_filter", message: MSG.changed, proposal: await viewFor(user, r.id) };
  }

  // ---------- CLAIM atômico (duas abas / clique duplo / duas instâncias ⇒ só um vence)
  const leaseUntil = new Date(now.getTime() + AI_ACTIONS.leaseMs);
  const claim = await db.$queryRaw<{ epoch: number }[]>`
    UPDATE ai_proposals SET status = 'executing', epoch = epoch + 1, lease_until = ${leaseUntil}, confirmed_by = ${user.id}::uuid, confirmed_at = ${now}
    WHERE id = ${r.id}::uuid AND user_id = ${user.id}::uuid AND status = 'awaiting_confirmation' AND fingerprint = ${r.fingerprint} AND expires_at > ${now}
    RETURNING epoch`;
  if (!claim.length) {
    const cur = await db.aiProposal.findUnique({ where: { id: r.id }, select: { status: true } });
    return done("already", cur?.status ?? "unknown", ALREADY[cur?.status ?? ""] ?? MSG.internal, user);
  }
  const epoch = claim[0].epoch;
  await auditAttempt(user.id, r.id, "claimed", { tool: r.tool, epoch });
  await hooks.afterClaim?.(r.id);

  // ---------- TRANSAÇÃO DO EFEITO
  const row = rowOf(r);
  const execCtx = { user, acks: input.acks, now };
  let afterCommit: (() => Promise<void>) | undefined;
  try {
    const out = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${AI_ACTIONS.lockTimeout}'`);
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '${AI_ACTIONS.statementTimeout}'`);
      const [cur] = await tx.$queryRaw<{ status: string; epoch: number }[]>`SELECT status, epoch FROM ai_proposals WHERE id = ${r.id}::uuid FOR UPDATE`;
      if (!cur || cur.status !== "executing" || cur.epoch !== epoch) throw new Fenced();
      const changed = await handler.recheck(tx, row, execCtx);
      if (changed) {
        await tx.aiProposal.update({ where: { id: r.id }, data: { status: "cancelled", closeReason: "changed", closedAt: now, leaseUntil: null, result: { changed: changed.slice(0, 300) } } });
        await audit({ actorType: "user", actorId: user.id, action: "ai.proposal.changed", entityType: "ai_proposal", entityId: r.id, after: { via: "infinity_ai", stage: "transaction", tool: r.tool, epoch } }, tx);
        return { kind: "changed" as const, message: changed };
      }
      await hooks.beforeEffect?.(r.id);
      const { afterCommit: after, ...effect }: ExecResult = await handler.execute(tx, user, row, execCtx);
      afterCommit = after;
      await tx.aiProposal.update({ where: { id: r.id }, data: { status: "succeeded", closeReason: "executed", closedAt: now, executedAt: new Date(), leaseUntil: null, result: { effect } as never } });
      // ator = a PESSOA que confirmou; "a IA decidiu" não é ator. Falhar aqui desfaz o efeito (mesma transação).
      await audit({ actorType: "user", actorId: user.id, action: "ai.proposal.executed", entityType: "ai_proposal", entityId: r.id,
        after: { via: "infinity_ai", outcome: "succeeded", tool: r.tool, toolVersion: r.toolVersion, fingerprint: r.fingerprint, epoch, effect: { type: effect.type, id: effect.id }, acks: input.acks.length } }, tx);
      await hooks.beforeCommit?.(r.id);
      return { kind: "succeeded" as const, effect };
    }, { maxWait: 5_000, timeout: AI_ACTIONS.txTimeoutMs });
    if (out.kind === "changed") return { outcome: "changed", code: "changed_transaction", message: `${MSG.changed} Motivo: ${out.message}`, proposal: await viewFor(user, r.id) };
    // efeito externo do DOMÍNIO (ex.: e-mail de pedido enviado) só DEPOIS do commit, como no painel; falhar aqui não desfaz nada
    if (afterCommit) await afterCommit().catch((e) => console.error("[ai-action] pós-commit", r.tool, (e as Error)?.name ?? "erro"));
    return { outcome: "succeeded", code: "succeeded", message: out.effect.summary, proposal: await viewFor(user, r.id) };
  } catch (e) {
    if (e instanceof Fenced) return done("already", "fenced", "Esta execução perdeu a autorização (outra tentativa ou a reconciliação assumiu). Nada foi alterado por ela.", user);
    // a transação reverteu: nenhum efeito desta tentativa. Falha registrada só se a execução ainda é minha.
    const domain = e instanceof DomainError;
    const code = domain ? `domain:${(e as DomainError).code}` : e instanceof Prisma.PrismaClientKnownRequestError ? `db:${e.code}` : "internal";
    const message = domain ? `${(e as Error).message} Nada foi alterado.` : MSG.internal;
    if (!domain) console.error("[ai-action] falha", r.tool, (e as Error)?.name ?? "erro");
    const moved = await markFailed(r.id, epoch, code, new Date(), message).catch(() => 0);
    if (moved) await auditAttempt(user.id, r.id, "failed", { code, tool: r.tool, epoch });
    return { outcome: "failed", code, message, proposal: await viewFor(user, r.id) };
  }
}

/**
 * Job `reconcile-ai-proposals`: propostas `executing` com lease vencido. Para cada uma, numa transação: trava a proposta
 * (ESPERA qualquer transação de efeito em curso) → já concluída? nada → efeito encontrado pela marca? succeeded →
 * ação só-banco sem efeito? revoga o epoch e marca failed (prova de encerramento seguro: o efeito e a conclusão são o
 * mesmo commit, e um executor antigo não grava com epoch velho) → caso contrário needs_review. Nunca repete a ação.
 */
export async function reconcileAiProposals(now = new Date()) {
  const due = await db.$queryRaw<{ id: string }[]>`SELECT id FROM ai_proposals WHERE status = 'executing' AND lease_until < ${now} ORDER BY lease_until LIMIT ${AI_ACTIONS.reconcileBatch}`;
  const out = { succeeded: 0, failed: 0, needsReview: 0, skipped: 0 };
  for (const { id } of due) {
    try {
      const r = await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${AI_ACTIONS.lockTimeout}'`);
        const [p] = await tx.$queryRaw<{ status: string; epoch: number; tool: string; lease_until: Date | null; user_id: string; confirmed_by: string | null }[]>`
          SELECT status, epoch, tool, lease_until, user_id, confirmed_by FROM ai_proposals WHERE id = ${id}::uuid FOR UPDATE`;
        if (!p || p.status !== "executing" || !p.lease_until || p.lease_until >= now) return "skipped" as const;
        const effect = await handlerOf(p.tool)?.findEffect(tx, id) ?? null;
        if (effect) {
          await tx.aiProposal.update({ where: { id }, data: { status: "succeeded", closeReason: "executed", closedAt: now, executedAt: now, leaseUntil: null, result: { effect, reconciled: true } as never } });
          await audit({ actorType: "system", action: "ai.proposal.reconciled", entityType: "ai_proposal", entityId: id, after: { outcome: "succeeded", effect: { type: effect.type, id: effect.id }, confirmedBy: p.confirmed_by } }, tx);
          return "succeeded" as const;
        }
        if (policyOf(p.tool)?.dbOnly) {
          await tx.$executeRaw`UPDATE ai_proposals SET status = 'failed', close_reason = 'failed', closed_at = ${now}, lease_until = NULL, epoch = epoch + 1, error_code = 'not_executed',
            result = ${JSON.stringify({ error: "A execução foi interrompida antes de gravar. Nada foi alterado." })}::jsonb WHERE id = ${id}::uuid`;
          await audit({ actorType: "system", action: "ai.proposal.reconciled", entityType: "ai_proposal", entityId: id, after: { outcome: "failed", reason: "not_executed", epochRevoked: p.epoch, confirmedBy: p.confirmed_by } }, tx);
          return "failed" as const;
        }
        await tx.$executeRaw`UPDATE ai_proposals SET status = 'needs_review', lease_until = NULL, epoch = epoch + 1, error_code = 'ambiguous' WHERE id = ${id}::uuid`;
        await audit({ actorType: "system", action: "ai.proposal.reconciled", entityType: "ai_proposal", entityId: id, after: { outcome: "needs_review", confirmedBy: p.confirmed_by } }, tx);
        return "needsReview" as const;
      }, { maxWait: 5_000, timeout: AI_ACTIONS.txTimeoutMs });
      out[r]++;
    } catch { out.skipped++; }                          // trava ocupada (execução ainda em curso) ⇒ próxima rodada
  }
  return out;
}
