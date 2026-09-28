/**
 * CALENDÁRIO COMERCIAL (Etapa 26A.4). Datas do SISTEMA calculadas em `config/promotions.ts` (sem scraping) + eventos
 * MANUAIS da loja (`commercial_events`). Só lembra: nenhuma data cria ou muda promoção sozinha. Ponto de extensão
 * futuro: outra fonte (calendário oficial de marketplace) entra como mais um provedor que devolve `CalendarEntry[]`.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { systemCalendar, type CalendarEntry, type CalendarKind } from "@config/promotions";

const DAY = 86_400_000;
const today = (now: Date) => new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);      // data em São Paulo
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

export type CalendarView = CalendarEntry & { phase: "preparar" | "em_andamento" | "futuro"; daysToStart: number; prepStartsOn: string };

/** Próximos ~12 meses (+ o que está em andamento), em ordem. `phase = preparar` = dentro da janela de preparação. */
export async function listCalendar(user: SessionUser, now = new Date(), horizonDays = 365): Promise<CalendarView[]> {
  requirePermission(user, "products.read");
  const t = today(now); const y = Number(t.slice(0, 4));
  const manual = await db.commercialEvent.findMany({ where: { isActive: true }, orderBy: { startsOn: "asc" }, take: 200 });
  const all: CalendarEntry[] = [...systemCalendar(y), ...systemCalendar(y + 1),
    ...manual.map((m) => ({ key: `manual-${m.id}`, id: m.id, name: m.name, kind: m.kind as CalendarKind, start: m.startsOn.toISOString().slice(0, 10), end: m.endsOn.toISOString().slice(0, 10), prepDays: m.prepDays, note: m.notes ?? undefined, source: "manual" as const }))];
  return all.filter((e) => e.end >= t && daysBetween(t, e.start) <= horizonDays)
    .map((e) => { const d = daysBetween(t, e.start); const prepStartsOn = new Date(Date.parse(`${e.start}T00:00:00Z`) - e.prepDays * DAY).toISOString().slice(0, 10);
      return { ...e, daysToStart: d, prepStartsOn, phase: e.start <= t ? "em_andamento" as const : prepStartsOn <= t ? "preparar" as const : "futuro" as const }; })
    .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, " ").replace(/\s+/g, " ").trim();
const eventSchema = z.object({
  name: z.string().max(400).transform(clean).pipe(z.string().min(2, "Dê um nome ao evento.").max(80)),
  kind: z.enum(["seasonal", "marketplace", "internal", "sector"]).default("internal"),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
  prepDays: z.coerce.number().int().min(0).max(90).default(14),
  notes: z.string().max(2000).transform(clean).pipe(z.string().max(500)).optional().nullable(),
}).strict();

/** Evento manual do calendário (ex.: "Feira do setor", "Campanha de aniversário da loja"). Não mexe em preço. */
export async function createCommercialEvent(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const i = eventSchema.parse(raw);
  if (i.endsOn < i.startsOn) throw new ValidationError("O fim precisa ser no mesmo dia ou depois do início.", "endsOn");
  if (daysBetween(i.startsOn, i.endsOn) > 120) throw new ValidationError("Um evento pode durar até 120 dias.", "endsOn");
  return db.$transaction(async (tx) => {
    const e = await tx.commercialEvent.create({ data: { id: randomUUID(), name: i.name, kind: i.kind, startsOn: new Date(`${i.startsOn}T00:00:00Z`), endsOn: new Date(`${i.endsOn}T00:00:00Z`), prepDays: i.prepDays, notes: i.notes || null, createdById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "calendar.event.created", entityType: "commercial_event", entityId: e.id, after: i }, tx);
    return e;
  });
}

/** Remover do calendário = desativar (histórico preservado; reversível pelo banco). */
export async function deactivateCommercialEvent(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const { id } = z.object({ id: z.string().uuid() }).strict().parse(raw);
  return db.$transaction(async (tx) => {
    const e = await tx.commercialEvent.findUnique({ where: { id } });
    if (!e || !e.isActive) throw new NotFoundError("Evento");
    await tx.commercialEvent.update({ where: { id }, data: { isActive: false, updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "calendar.event.deactivated", entityType: "commercial_event", entityId: id, before: { name: e.name }, after: { isActive: false } }, tx);
  });
}
