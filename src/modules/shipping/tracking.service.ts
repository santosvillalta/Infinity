/**
 * RASTREAMENTO (Etapa 25) — sincronização EXPLÍCITA (job ou botão do painel), nunca no render de página.
 *  - claim atômico com cooldown (`tracking_attempted_at`): clique duplo / job + botão simultâneos → uma chamada só;
 *  - provider validado (existe? rastreia? configurado?) — senão grava só o CÓDIGO do motivo, sem chamar nada;
 *  - timeout cortado no serviço; erro → mantém eventos e último estado válido, grava só o código do erro;
 *  - eventos normalizados, saneados e DEDUPLICADOS no banco (índice único por envio + dedupe_key); nada é apagado;
 *  - atualiza o ENVIO só para frente (postado → em trânsito → entregue). O PEDIDO não é tocado, salvo o reconciliador
 *    explícito `autoDeliverOrderFromTracking` (desligado — NEEDS_REVIEW). Envio reverso: devolução vai a "em retorno",
 *    nunca a "recebida" (recebimento é ação humana).
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { recordServerEvent } from "@/modules/analytics/collect";
import { logisticsConfig, TRACKING_EVENT_STATUSES, type TrackingErrorCode, type TrackingEventStatus } from "@config/logistics";
import { canTransition } from "@config/order-status";
import { getLogisticsProvider, safeTrackingUrl } from "./logistics.registry";
import type { NormalizedTrackingEvent, TrackingResult } from "./ports/logistics-provider";

export type TrackingTarget = { kind: "shipment" | "return"; id: string };
export type SyncOutcome =
  | { status: "synced"; added: number; total: number }
  | { status: "cooldown" | "no_code" | "no_provider" }
  | { status: "failed"; error: TrackingErrorCode };

const adminLimiter = createRateLimiter(logisticsConfig.adminRefreshRate);
export function resetTrackingLimiterForTests(userId: string) { adminLimiter.reset(`tracking:${userId}`); }

/** Texto de evento que pode ir ao cliente: sem controle, marcação, URL ou excesso. */
export function publicTrackingText(s: string | null | undefined, max: number): string | null {
  if (!s) return null;
  const t = s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

const eventSchema = z.object({
  status: z.enum(TRACKING_EVENT_STATUSES),
  occurredAt: z.date().refine((d) => !Number.isNaN(d.getTime()), "data inválida"),
  description: z.string().nullish(), location: z.string().nullish(), providerEventId: z.string().max(120).nullish(),
});

/** Normaliza + valida o que o adapter devolveu. Evento inválido é DESCARTADO (nunca "consertado"); data no futuro distante também. */
export function normalizeEvents(events: NormalizedTrackingEvent[], now = new Date()) {
  const out: { status: TrackingEventStatus; occurredAt: Date; description: string | null; location: string | null; providerEventId: string | null; dedupeKey: string }[] = [];
  for (const raw of events) {
    const p = eventSchema.safeParse(raw);
    if (!p.success) continue;
    if (p.data.occurredAt.getTime() > now.getTime() + 24 * 3_600_000) continue;   // relógio do provider muito adiante: não confia
    const description = publicTrackingText(p.data.description, 200); const location = publicTrackingText(p.data.location, 120);
    const providerEventId = p.data.providerEventId ?? null;
    const dedupeKey = providerEventId ? `id:${providerEventId}`
      : `fp:${createHash("sha256").update([p.data.status, p.data.occurredAt.toISOString(), description ?? "", location ?? ""].join("|")).digest("hex").slice(0, 40)}`;
    out.push({ status: p.data.status, occurredAt: p.data.occurredAt, description, location, providerEventId, dedupeKey });
  }
  return out.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
}

const SHIPMENT_RANK: Record<string, number> = { pending: 0, label_created: 1, posted: 2, in_transit: 3, delivered: 4 };
/** Maior situação sustentada pelos eventos (só postado/em trânsito/entregue; ocorrência/devolução ao remetente = revisão humana). */
function shipmentStatusFromEvents(evs: { status: TrackingEventStatus; occurredAt: Date }[]) {
  let best: { status: "posted" | "in_transit" | "delivered"; at: Date } | null = null;
  for (const e of evs) {
    const s = e.status === "posted" ? "posted" : e.status === "in_transit" || e.status === "out_for_delivery" ? "in_transit" : e.status === "delivered" ? "delivered" : null;
    if (s && (!best || SHIPMENT_RANK[s] > SHIPMENT_RANK[best.status])) best = { status: s, at: e.occurredAt };
  }
  return best;
}

let timeoutMs: number = logisticsConfig.providerTimeoutMs;
/** Só testes: encurta o corte de tempo do provider. */
export function setTrackingTimeoutForTests(ms: number | null) { timeoutMs = ms ?? logisticsConfig.providerTimeoutMs; }

async function callWithTimeout(fn: (signal: AbortSignal) => Promise<TrackingResult>): Promise<TrackingResult> {
  const ctl = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<TrackingResult>((resolve) => { timer = setTimeout(() => { ctl.abort(); resolve({ ok: false, error: "timeout" }); }, timeoutMs); });
  try { return await Promise.race([fn(ctl.signal).catch((): TrackingResult => ({ ok: false, error: ctl.signal.aborted ? "timeout" : "unavailable" })), timeout]); }
  finally { clearTimeout(timer); }
}

/**
 * Sincroniza UM envio. `force` só ignora o cooldown (testes/job de reprocessamento) — nunca a validação do provider.
 * Nunca lança por falha do provider: devolve o resultado e deixa o último estado válido intacto.
 */
export async function syncTracking(target: TrackingTarget, opts: { force?: boolean; now?: Date } = {}): Promise<SyncOutcome> {
  const now = opts.now ?? new Date();
  const table = target.kind === "shipment" ? Prisma.sql`shipments` : Prisma.sql`return_shipments`;
  const r: { trackingCode: string | null; trackingProvider: string | null; postedAt?: Date | null; externalId?: string | null; createdAt?: Date } | null = target.kind === "shipment"
    ? await db.shipment.findUnique({ where: { id: target.id }, select: { trackingCode: true, trackingProvider: true, postedAt: true } })
    : await db.returnShipment.findUnique({ where: { id: target.id }, select: { trackingCode: true, trackingProvider: true, externalId: true, createdAt: true } });
  if (!r) throw new NotFoundError("Envio");
  if (!r.trackingCode) return { status: "no_code" };
  if (!r.trackingProvider) return { status: "no_provider" };

  // claim atômico: só UMA sincronização por janela de cooldown, mesmo com chamadas simultâneas
  const cooldownStart = new Date(now.getTime() - (opts.force ? 0 : logisticsConfig.trackingCooldownMs));
  const claimed = await db.$queryRaw<{ id: string }[]>`
    UPDATE ${table} SET tracking_attempted_at = ${now} WHERE id = ${target.id}::uuid
      AND (tracking_attempted_at IS NULL OR tracking_attempted_at ${opts.force ? Prisma.sql`<=` : Prisma.sql`<`} ${cooldownStart}) RETURNING id`;
  if (!claimed.length) return { status: "cooldown" };

  const provider = getLogisticsProvider(r.trackingProvider);
  const fail = async (error: TrackingErrorCode): Promise<SyncOutcome> => {
    await db.$executeRaw`UPDATE ${table} SET tracking_error = ${error}, updated_at = now() WHERE id = ${target.id}::uuid`;
    return { status: "failed", error };
  };
  if (!provider) return fail("not_configured");
  if (!provider.capabilities.track || !provider.track) return fail("unsupported");
  if (!provider.isConfigured()) return fail("not_configured");

  const result = await callWithTimeout((signal) => provider.track!({ trackingCode: r.trackingCode!, externalId: r.externalId ?? null, postedAt: r.postedAt ?? r.createdAt ?? null }, signal));
  if (!result.ok) return fail(result.error);

  const events = normalizeEvents(result.events, now);
  const url = safeTrackingUrl(result.trackingUrl ?? null, provider.id);
  const source = provider.isFixture ? "test_fixture" : "provider";
  const added = await db.$transaction(async (tx) => {
    const parent = target.kind === "shipment" ? { shipmentId: target.id } : { returnShipmentId: target.id };
    const ins = events.length ? await tx.shipmentTrackingEvent.createMany({ skipDuplicates: true,
      data: events.map((e) => ({ ...parent, status: e.status, occurredAt: e.occurredAt, description: e.description, location: e.location, providerEventId: e.providerEventId, dedupeKey: e.dedupeKey, source })) }) : { count: 0 };
    const best = shipmentStatusFromEvents(events);
    if (target.kind === "shipment") {
      const cur = await tx.shipment.findUniqueOrThrow({ where: { id: target.id }, select: { status: true, orderId: true, postedAt: true, deliveredAt: true } });
      const forward = best && SHIPMENT_RANK[best.status] > (SHIPMENT_RANK[cur.status] ?? 99);   // returned/lost (99) nunca são sobrescritos
      await tx.shipment.update({ where: { id: target.id }, data: { trackingSyncedAt: now, trackingError: null, trackingUrl: url,
        ...(forward ? { status: best!.status, ...(best!.status === "delivered" ? { deliveredAt: cur.deliveredAt ?? best!.at } : {}), ...(!cur.postedAt ? { postedAt: events[0]?.occurredAt ?? null } : {}) } : {}) } });
      if (forward) await audit({ actorType: "system", action: "shipment.tracking.status", entityType: "order", entityId: cur.orderId, before: { status: cur.status }, after: { status: best!.status, source } }, tx);
    } else {
      const cur = await tx.returnShipment.findUniqueOrThrow({ where: { id: target.id }, select: { status: true, returnCaseId: true } });
      const RANK: Record<string, number> = { label_created: 1, posted: 2, in_transit: 3, delivered: 4, cancelled: 99 };
      const forward = best && RANK[best.status] > (RANK[cur.status] ?? 99);
      await tx.returnShipment.update({ where: { id: target.id }, data: { trackingSyncedAt: now, trackingError: null, trackingUrl: url, updatedAt: now, ...(forward ? { status: best!.status } : {}) } });
      // devolução autorizada → "em retorno" quando o objeto foi postado; NUNCA "recebida" (recebimento é humano)
      if (best) {
        const moved = await tx.returnCase.updateMany({ where: { id: cur.returnCaseId, status: "authorized" }, data: { status: "in_transit", updatedAt: now, version: { increment: 1 } } });
        if (moved.count) await audit({ actorType: "system", action: "return.status.in_transit", entityType: "return_case", entityId: cur.returnCaseId, before: { status: "authorized" }, after: { status: "in_transit", source } }, tx);
      }
    }
    return ins.count;
  });
  if (target.kind === "shipment" && logisticsConfig.autoDeliverOrderFromTracking) await reconcileOrderDelivery(target.id);
  const total = await db.shipmentTrackingEvent.count({ where: target.kind === "shipment" ? { shipmentId: target.id } : { returnShipmentId: target.id } });
  if (added > 0) await recordServerEvent({}, { type: "tracking_synced", meta: { kind: target.kind, added, provider: provider.isFixture ? "fixture" : provider.id } });
  return { status: "synced", added, total };
}

/**
 * Reconciliador EXPLÍCITO (desligado por padrão): envio com evento "entregue" do provider → pedido "entregue",
 * sob FOR UPDATE do pedido e só se a máquina de estados permitir (shipped → delivered). Nunca por evento ambíguo.
 */
export async function reconcileOrderDelivery(shipmentId: string) {
  const s = await db.shipment.findUnique({ where: { id: shipmentId }, select: { orderId: true, status: true, deliveredAt: true } });
  if (!s || s.status !== "delivered" || !s.deliveredAt) return { changed: false };
  return db.$transaction(async (tx) => {
    const [o] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM orders WHERE id = ${s.orderId}::uuid FOR UPDATE`;
    if (!o || o.status !== "shipped" || !canTransition("shipped", "delivered")) return { changed: false };
    await tx.order.update({ where: { id: s.orderId }, data: { status: "delivered", deliveredAt: s.deliveredAt } });
    await audit({ actorType: "system", action: "order.status.delivered", entityType: "order", entityId: s.orderId, before: { status: "shipped" }, after: { status: "delivered", source: "tracking" } }, tx);
    return { changed: true };
  });
}

/** Botão "Atualizar rastreio" do painel: permissão + limite por usuário + auditoria. O cooldown do envio vale igual. */
export async function refreshTrackingAsAdmin(user: SessionUser, target: TrackingTarget) {
  requirePermission(user, "orders.status");
  if (!z.string().uuid().safeParse(target.id).success) throw new NotFoundError("Envio");
  if (!adminLimiter.hit(`tracking:${user.id}`).allowed) throw new ValidationError("Muitas atualizações seguidas. Aguarde alguns minutos.", "tracking");
  const r = await syncTracking(target);
  await audit({ actorType: "user", actorId: user.id, action: "shipment.tracking.refresh", entityType: target.kind === "shipment" ? "shipment" : "return_shipment", entityId: target.id,
    after: { result: r.status, ...(r.status === "failed" ? { error: r.error } : {}), ...(r.status === "synced" ? { added: r.added } : {}) } });
  return r;
}

/** Job `sync-tracking`: envios vivos com código + provider, fora do cooldown. Idempotente (claim + dedupe). */
export async function syncPendingTracking(now = new Date()) {
  const cutoff = new Date(now.getTime() - logisticsConfig.trackingCooldownMs);
  const due = { trackingProvider: { not: null }, trackingCode: { not: null }, OR: [{ trackingAttemptedAt: null }, { trackingAttemptedAt: { lt: cutoff } }] };
  const [ships, rets] = await Promise.all([
    db.shipment.findMany({ where: { ...due, status: { in: ["posted", "in_transit"] } }, select: { id: true }, take: logisticsConfig.trackingJobBatch }),
    db.returnShipment.findMany({ where: { ...due, status: { in: ["label_created", "posted", "in_transit"] } }, select: { id: true }, take: logisticsConfig.trackingJobBatch }),
  ]);
  const counts = { synced: 0, failed: 0, skipped: 0 };
  for (const t of [...ships.map((s) => ({ kind: "shipment" as const, id: s.id })), ...rets.map((s) => ({ kind: "return" as const, id: s.id }))]) {
    const r = await syncTracking(t, { now }).catch(() => ({ status: "failed" as const, error: "unavailable" as const }));
    if (r.status === "synced") counts.synced += 1; else if (r.status === "failed") counts.failed += 1; else counts.skipped += 1;
  }
  return counts;
}

/** Eventos para exibição (mais recente primeiro), limitados. Sem provider_event_id nem dedupe (dados internos). */
export async function trackingEventsFor(target: TrackingTarget, take = 30) {
  return db.shipmentTrackingEvent.findMany({ where: target.kind === "shipment" ? { shipmentId: target.id } : { returnShipmentId: target.id },
    orderBy: { occurredAt: "desc" }, take, select: { status: true, occurredAt: true, description: true, location: true, source: true } });
}
