/**
 * ALERTAS DE SEGURANÇA por e-mail ao dono (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md). Uma VARREDURA (job `security-alerts`,
 * a cada 60 s) LÊ a auditoria recente, aplica as regras puras (`alert-rules`) e ENFILEIRA na fila de avisos que já existe
 * (`notification_deliveries`: `event_key` único, claim atômico, retry) — nada nos fluxos de login, estorno, pagamento, usuários
 * ou configurações chama o alerta, e falha aqui nunca toca a operação. O e-mail é montado NA HORA do envio, lendo a auditoria.
 */
import { db } from "@/lib/db";
import { getNumberSetting, getSetting } from "@/modules/settings/settings.service";
import { publicBaseUrl, type RenderedEmail } from "@/modules/notifications/email-layout";
import { loadEmailBrand } from "@/modules/notifications/email-brand";
import { ALERT_TEMPLATES, alertConfig, alertTemplate, kindOfTemplate, type AlertKind } from "@config/security-alerts";
import { buildAlertEmail } from "./alert-email";
import { alertKindOf, selectAlertGroups, type AuditRow } from "./alert-rules";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// trava da varredura em si (duas varreduras ao mesmo tempo, fora do `runner`, nunca enfileiram duas vezes). NÃO é a do job (22_020):
// o `runner` segura aquela durante a execução, e esta é pedida de dentro dela.
const SCAN_LOCK = 22_021;
export const isAlertTemplate = (t: string) => kindOfTemplate(t) !== null;

const validEmail = (v: unknown): string | null => { const s = String(v ?? "").trim(); return s && !s.startsWith("[CONFIGURAR") && EMAIL.test(s) ? s.toLowerCase() : null; };

/**
 * Destino dos alertas: o campo PRÓPRIO (`notifications.alerts_email`) ou, vazio/marcador/inválido, o e-mail de avisos de venda do dono
 * (`notifications.owner_email`, PR #64). Os dois vazios = não envia nada (a prontidão avisa).
 */
export async function alertsDestination(): Promise<string | null> {
  for (const key of [alertConfig.settings.alertsEmail, alertConfig.settings.ownerEmail]) {
    const v = validEmail(await getSetting<unknown>(key, "").catch(() => ""));
    if (v) return v;
  }
  return null;
}

const SELECT = { id: true, action: true, actorType: true, actorId: true, entityType: true, entityId: true, before: true, after: true, ip: true, userAgent: true, createdAt: true } as const;
/** Linhas de auditoria que PODEM ser sinal de alerta, entre `since` (exclusive) e `until` (inclusive), mais recentes primeiro. */
async function loadRows(since: Date, until: Date): Promise<AuditRow[]> {
  const c = alertConfig;
  return db.auditLog.findMany({
    where: { createdAt: { gt: since, lte: until }, OR: [
      { action: { in: [...c.loginActions, c.newDeviceAction, c.refundAction, ...c.paymentActions, ...c.roleActions, ...c.mfaActions] } },
      { action: { startsWith: c.paymentExceptionPrefix } },
      { action: c.settingAction, entityId: { in: [...c.companyKeys] } },
    ] },
    orderBy: { createdAt: "desc" }, take: c.maxRows, select: SELECT });
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** E-mails ANTERIORES nas mudanças dos campos de destino (alertas e avisos de venda): distintos e diferentes do atual. */
function previousDestinations(events: AuditRow[], current: string): string[] {
  const out: string[] = [];
  for (const e of events) {
    if (e.entityId !== alertConfig.settings.alertsEmail && e.entityId !== alertConfig.settings.ownerEmail) continue;
    const a = validEmail(obj(e.before).value);
    if (a && a !== current && !out.includes(a)) out.push(a);
  }
  return out;
}

/**
 * Varredura: enfileira (e envia) os alertas devidos. Idempotente: `event_key` único por (tipo, evento âncora); uma só
 * varredura por vez (trava de sessão). Sem e-mail do dono, não enfileira nada. NUNCA lança por falha de envio.
 */
export async function scanSecurityAlerts(now: Date = new Date()): Promise<{ enqueued: number; reason?: "no_destination" | "busy" }> {
  const dest = await alertsDestination();
  if (!dest) return { enqueued: 0, reason: "no_destination" };
  const since = new Date(now.getTime() - alertConfig.lookbackMinutes * 60_000);
  const rows = await loadRows(since, now);
  const refundLimitCents = await getNumberSetting(alertConfig.settings.refundLimit, alertConfig.refunds.limitCents);
  const result = await db.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${SCAN_LOCK}) AS locked`;
    if (!locked) return null;
    // último aviso de cada tipo (as linhas ":old:" são cópias ao e-mail anterior; não contam como "o aviso")
    const last = await tx.notificationDelivery.groupBy({ by: ["template"], where: { entityType: "audit_log", template: { in: [...ALERT_TEMPLATES] }, NOT: { eventKey: { contains: ":old:" } } }, _max: { createdAt: true } });
    const lastSentAt: Partial<Record<AlertKind, Date>> = {};
    for (const l of last) { const k = kindOfTemplate(l.template); if (k && l._max.createdAt) lastSentAt[k] = l._max.createdAt; }
    const groups = selectAlertGroups(rows, { now, lastSentAt, refundLimitCents });
    const keys: string[] = [];
    for (const g of groups) {
      const base = `alert:${g.kind}:${g.anchorId}`;
      const targets = [base, ...(g.kind === "company_change" ? previousDestinations(g.events, dest).map((_, i) => `${base}:old:${i}`) : [])];
      await tx.notificationDelivery.createMany({ data: targets.map((eventKey) => ({ eventKey, template: alertTemplate(g.kind), entityType: "audit_log", entityId: g.anchorId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now })), skipDuplicates: true });
      keys.push(...targets);
    }
    return { groups: groups.length, keys };
  });
  if (!result) return { enqueued: 0, reason: "busy" };
  if (result.keys.length) {
    const { deliver } = await import("@/modules/notifications/deliveries.service");     // import tardio: deliveries ↔ alerts não se importam em ciclo
    const ds = await db.notificationDelivery.findMany({ where: { eventKey: { in: result.keys } }, select: { id: true } });
    for (const d of ds) await deliver(d.id, { now }).catch(() => undefined);              // claim atômico; falha vira `failed` e o job de reenvio tenta de novo
  }
  return { enqueued: result.groups };
}

type Rendered = { to: string; mail: RenderedEmail } | { error: "no_recipient" | "no_public_url" | "entity_missing" };

/** Monta o alerta na hora do envio (lendo a auditoria). `eventKey` termina em `:old:<i>` = cópia ao e-mail ANTERIOR de avisos. */
export async function renderAlertDelivery(template: string, auditId: string, eventKey: string): Promise<Rendered> {
  const kind = kindOfTemplate(template);
  if (!kind) return { error: "entity_missing" };
  const anchor = await db.auditLog.findUnique({ where: { id: auditId }, select: { id: true, createdAt: true } });
  if (!anchor) return { error: "entity_missing" };
  const dest = await alertsDestination();
  if (!dest) return { error: "no_recipient" };
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" };
  const self = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { createdAt: true } });
  const prev = await db.notificationDelivery.findFirst({ where: { entityType: "audit_log", template, createdAt: { lt: self?.createdAt ?? new Date() }, NOT: { eventKey: { contains: ":old:" } } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const lookbackStart = new Date(anchor.createdAt.getTime() - alertConfig.lookbackMinutes * 60_000);
  const boundary = prev && prev.createdAt > lookbackStart ? prev.createdAt : lookbackStart;
  const events = (await loadRows(boundary, anchor.createdAt)).filter((r) => alertKindOf(r.action, r.entityId) === kind);
  if (!events.length) return { error: "entity_missing" };
  let to = dest; let previousDestination = false;
  const old = /:old:(\d+)$/.exec(eventKey);
  if (old) { const p = previousDestinations(events, dest)[Number(old[1])]; if (!p) return { error: "no_recipient" }; to = p; previousDestination = true; }
  const ids = [...new Set(events.flatMap((e) => [e.actorId, e.action.startsWith("user.") || e.action.startsWith("auth.mfa.") ? e.entityId : null]).filter((x): x is string => !!x && UUID.test(x)))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const mail = buildAlertEmail({ kind, events, total: events.length, now: anchor.createdAt, base, names: Object.fromEntries(users.map((u) => [u.id, u.name])), brand: await loadEmailBrand({ contacts: false }), previousDestination });
  return { to, mail };
}
