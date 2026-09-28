/**
 * ACOMPANHAMENTO DO CENTRO DE ATENÇÃO — Etapa 23D.3B.
 *  - Detecção (sistema): cada item calculado no recorte de observação vira/atualiza um registro em `attention_items`
 *    (datas e tipos de sinal — nunca métricas). Um dia com detecção = uma observação.
 *  - Nova evidência (regra única, determinística): um item resolvido/ignorado detectado de novo conta como nova evidência se
 *    (a) apareceu um tipo de sinal que não existia ao tratar, (b) a prioridade subiu, ou (c) ainda é detectado após o prazo
 *    de carência. Resolvido → reaberto (aberto). Ignorado → continua ignorado, sinalizado como "nova evidência".
 *  - Estados humanos com transições fixas, concorrência otimista (version), auditoria e histórico.
 * Somente o estado humano é gravado: preço, estoque, pedidos e promoções nunca são tocados.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { ATTENTION_STATES, TRANSITIONS, TRACKING, type AttentionState } from "@config/attention";
import type { AttentionItem as ComputedItem, Priority } from "./attention.service";

const DIA = 86_400_000;
const PRIO_RANK: Record<Priority, number> = { alta: 2, media: 1, baixa: 0 };
const spDay = (d: Date) => new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d)}T00:00:00Z`);
const limiter = createRateLimiter(TRACKING.mutationRate);
export function resetAttentionLimiterForTests(userId: string) { limiter.reset(`attention:${userId}`); }

export type Tracking = Awaited<ReturnType<typeof db.attentionItem.findUnique>> & {};
type Signature = { types: string[]; priority: Priority; at: string };

/** Registra as detecções do recorte de observação e aplica a regra de nova evidência. Idempotente no mesmo dia. */
export async function syncDetections(items: ComputedItem[], now = new Date()) {
  const out = new Map<string, NonNullable<Tracking>>();
  if (!items.length) return out;
  const existing = new Map((await db.attentionItem.findMany({ where: { attentionId: { in: items.map((i) => i.id) } } })).map((t) => [t.attentionId, t]));
  const hoje = spDay(now);
  for (const it of items) {
    const types = [...new Set(it.insights.map((x) => x.type))].sort();
    const t = existing.get(it.id);
    if (!t) {
      // criação atômica: numa corrida, só UMA sincronização cria e registra "detectado"; a outra lê o que já existe
      try {
        const created = await db.$transaction(async (tx) => {
          const row = await tx.attentionItem.create({ data: { attentionId: it.id, family: it.family, productId: it.product?.id ?? null, channel: it.channel ?? null, state: "aberto",
            firstDetectedAt: now, lastDetectedAt: now, lastObservedDay: hoje, observedDays: 1, signalTypes: types, lastPriority: it.priority } });
          await tx.attentionEvent.create({ data: { attentionId: it.id, type: "detectado", toState: "aberto" } });
          return row;
        });
        out.set(it.id, created);
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e;
        out.set(it.id, await db.attentionItem.findUniqueOrThrow({ where: { attentionId: it.id } }));
      }
      continue;
    }
    const novoDia = t.lastObservedDay.getTime() < hoje.getTime();
    const data: Record<string, unknown> = { lastDetectedAt: now, signalTypes: types, lastPriority: it.priority, ...(novoDia ? { lastObservedDay: hoje, observedDays: { increment: 1 } } : {}) };
    const events: { type: string; fromState?: string; toState?: string }[] = [];
    if ((t.state === "resolvido" || t.state === "ignorado") && !t.newEvidenceAt) {
      const sig = (t.resolutionSignature ?? null) as Signature | null;
      const tratadoEm = (t.state === "resolvido" ? t.resolvedAt : t.ignoredAt) ?? t.updatedAt;
      const novoTipo = !!sig && types.some((x) => !sig.types.includes(x));
      const subiu = !!sig && PRIO_RANK[it.priority] > PRIO_RANK[sig.priority];
      const persistiu = now.getTime() - tratadoEm.getTime() >= TRACKING.reopenGraceDays * DIA;
      if (novoTipo || subiu || persistiu) {
        data.newEvidenceAt = now;
        events.push({ type: "nova_evidencia", fromState: t.state, toState: t.state });
        if (t.state === "resolvido") { data.state = "aberto"; data.resolvedAt = null; data.version = { increment: 1 }; events.push({ type: "reaberto", fromState: "resolvido", toState: "aberto" }); }
      }
    }
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.attentionItem.update({ where: { attentionId: it.id }, data: data as never });
      for (const e of events) await tx.attentionEvent.create({ data: { attentionId: it.id, ...e } });
      if (events.length) await audit({ actorType: "system", action: "attention.new_evidence", entityType: "attention_item", entityId: it.id, after: { events: events.map((e) => e.type), state: row.state } }, tx);
      return row;
    });
    out.set(it.id, updated);
  }
  return out;
}

/** Duração observada: SÓ a partir de observações registradas; sem histórico, diz isso. */
export function durationOf(t: NonNullable<Tracking> | undefined, now = new Date()) {
  if (!t) return { known: false as const, text: "Sem histórico de observação registrado ainda." };
  const dias = Math.floor((now.getTime() - t.firstDetectedAt.getTime()) / DIA);
  return { known: true as const, observedDays: t.observedDays, sinceDays: dias, firstDetectedAt: t.firstDetectedAt,
    persistent: t.observedDays >= TRACKING.persistDays, reopened: !!t.newEvidenceAt,
    text: t.observedDays <= 1 ? "Detectado pela primeira vez agora." : `Detectado em ${t.observedDays} dia(s) de observação desde ${t.firstDetectedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.` };
}

// ------------------------------------------------------------------ mutações humanas
const changeSchema = z.object({
  attentionId: z.string().regex(/^atencao:[0-9a-f]{16}$/, "Item inválido."),
  to: z.enum(ATTENTION_STATES),
  version: z.coerce.number().int().min(1),
  note: z.string().max(TRACKING.noteMax, `Nota de até ${TRACKING.noteMax} caracteres.`).optional().nullable(),
}).strict();

/** Nota opcional: só texto (sem marcação, sem controle); nunca vai para a IA. */
export const cleanNote = (n: string | null | undefined) => (n ? n.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, TRACKING.noteMax) || null : null);

export async function changeAttentionState(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  requirePermission(user, "attention.write");
  const i = changeSchema.parse(raw);
  if (!limiter.hit(`attention:${user.id}`).allowed) throw new ValidationError("Muitas alterações seguidas. Aguarde alguns minutos.", "to");
  const note = cleanNote(i.note);
  return db.$transaction(async (tx) => {
    const cur = await tx.attentionItem.findUnique({ where: { attentionId: i.attentionId } });
    if (!cur) throw new NotFoundError("Item de atenção");
    const from = cur.state as AttentionState;
    // "Manter ignorado" (23D.3C): só quando há nova evidência pendente — reconhece a evidência sem reabrir
    const manterIgnorado = from === "ignorado" && i.to === "ignorado" && !!cur.newEvidenceAt;
    if (!manterIgnorado && !TRANSITIONS[from].includes(i.to)) throw new ValidationError(`Não é possível passar de “${from}” para “${i.to}”.`, "to");
    const now = new Date();
    const signature: Signature = { types: cur.signalTypes, priority: cur.lastPriority as Priority, at: now.toISOString() };
    const data = {
      state: i.to, updatedBy: user.id, updatedAt: now, version: { increment: 1 },
      ...(i.to === "resolvido" ? { resolvedAt: now, resolutionSignature: signature, newEvidenceAt: null } : {}),
      ...(i.to === "ignorado" ? { ignoredAt: now, resolutionSignature: signature, newEvidenceAt: null } : {}),
      ...(i.to === "aberto" ? { newEvidenceAt: null } : {}),
    };
    // concorrência otimista: só grava se ninguém mudou desde a versão que o usuário viu
    const r = await tx.attentionItem.updateMany({ where: { attentionId: i.attentionId, version: i.version }, data: data as never });
    if (r.count === 0) throw new ConflictError("Este item foi alterado por outra pessoa. Atualize a página e tente de novo.", "version");
    const type = i.to === "aberto" ? "reaberto" : i.to;
    await tx.attentionEvent.create({ data: { attentionId: i.attentionId, type, fromState: from, toState: i.to, actorId: user.id, note } });
    await audit({ actorType: "user", actorId: user.id, action: manterIgnorado ? "attention.new_evidence.dismissed" : "attention.state.changed", entityType: "attention_item", entityId: i.attentionId,
      before: { state: from, newEvidenceAt: cur.newEvidenceAt }, after: { state: i.to, hasNote: !!note } }, tx);
    return tx.attentionItem.findUniqueOrThrow({ where: { attentionId: i.attentionId } });
  });
}

/** Registro de visualização — NÃO é estado operacional. */
export async function markSeen(user: SessionUser, attentionId: string) {
  requirePermission(user, "finance.read");
  await db.attentionItem.updateMany({ where: { attentionId }, data: { seenAt: new Date(), seenBy: user.id } });
}

export async function getHistory(attentionId: string) {
  const events = await db.attentionEvent.findMany({ where: { attentionId }, orderBy: { createdAt: "asc" }, take: 200 });
  const actors = new Map((await db.user.findMany({ where: { id: { in: events.map((e) => e.actorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return events.map((e) => ({ id: e.id, type: e.type, fromState: e.fromState, toState: e.toState, at: e.createdAt, actor: e.actorId ? actors.get(e.actorId) ?? "Usuário removido" : "Sistema", note: e.note }));
}

/**
 * Detalhe de um item: registro de acompanhamento + item calculado agora (se ainda detectado) + histórico.
 * O id vem da URL mas só abre o que existe; evidências e prioridade são recalculadas no servidor para ESTE usuário.
 */
export async function getAttentionDetail(user: SessionUser, hex: string, getItems: (u: SessionUser, raw: unknown) => Promise<{ items: ComputedItem[] }>) {
  requirePermission(user, "finance.read");
  if (!/^[0-9a-f]{16}$/.test(hex)) throw new NotFoundError("Item de atenção");
  const attentionId = `atencao:${hex}`;
  const [tracking, current] = await Promise.all([
    db.attentionItem.findUnique({ where: { attentionId } }),
    getItems(user, { periodo: TRACKING.observationPeriod, estado: "todos" }).then((r) => r.items.find((i) => i.id === attentionId) ?? null),
  ]);
  if (!tracking && !current) throw new NotFoundError("Item de atenção");
  const product = tracking?.productId ? await db.product.findUnique({ where: { id: tracking.productId }, select: { id: true, name: true, sku: true } }) : null;
  if (tracking) await markSeen(user, attentionId);
  return { attentionId, tracking, current, product, history: tracking ? await getHistory(attentionId) : [] };
}
