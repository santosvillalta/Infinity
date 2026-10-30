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
import { supportConfig } from "@config/support";
import { ALERT_KINDS, ALERT_TEMPLATES, alertConfig, alertTemplate, kindOfTemplate, type AlertKind } from "@config/security-alerts";
import { buildAlertEmail } from "./alert-email";
import { resolveAlertOrders } from "./alert-orders";
import { kindOfRow, selectAlertGroups, type AuditRow } from "./alert-rules";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// trava da varredura em si (duas varreduras ao mesmo tempo, fora do `runner`, nunca enfileiram duas vezes). NÃO é a do job (22_020):
// o `runner` segura aquela durante a execução, e esta é pedida de dentro dela.
const SCAN_LOCK = 22_021;
export const isAlertTemplate = (t: string) => kindOfTemplate(t) !== null;

const validEmail = (v: unknown): string | null => { const s = String(v ?? "").trim(); return s && !s.startsWith("[CONFIGURAR") && EMAIL.test(s) ? s.toLowerCase() : null; };

/**
 * Destino dos alertas: o campo PRÓPRIO (`notifications.alerts_email`) ou, vazio/marcador/inválido, o e-mail de avisos de venda do dono
 * (`notifications.owner_email`, PR #64). Os dois vazios = não envia o resto (a prontidão BLOQUEIA em produção); a troca/limpeza
 * do destino ainda avisa o destino efetivo ANTERIOR (A-2 da revisão do #70).
 */
export async function alertsDestination(): Promise<string | null> {
  for (const key of [alertConfig.settings.alertsEmail, alertConfig.settings.ownerEmail]) {
    const v = validEmail(await getSetting<unknown>(key, "").catch(() => ""));
    if (v) return v;
  }
  return null;
}

/** O campo PRÓPRIO dos alertas (válido), sem o plano B — para quem avisa os DOIS endereços e registra qual é qual (aviso da declaração fiscal, #98). */
export async function alertsOwnDestination(): Promise<string | null> {
  return validEmail(await getSetting<unknown>(alertConfig.settings.alertsEmail, "").catch(() => ""));
}

/** O e-mail de avisos de venda do dono (válido) — o "plano B" do destino dos alertas. */
export async function ownerDestination(): Promise<string | null> {
  return validEmail(await getSetting<unknown>(alertConfig.settings.ownerEmail, "").catch(() => ""));
}

const SELECT = { id: true, action: true, actorType: true, actorId: true, entityType: true, entityId: true, before: true, after: true, ip: true, userAgent: true, createdAt: true } as const;
const FILTERS = (() => {
  const c = alertConfig;
  return {
    login_failures: { action: { in: [...c.loginActions] } },
    new_device: { action: c.newDeviceAction },
    refunds: { action: c.refundAction },
    payment_anomaly: { OR: [{ action: { in: [...c.paymentActions] } }, { action: { startsWith: c.paymentExceptionPrefix } }] },
    role_change: { action: { in: [...c.roleActions] } },
    company_change: { action: c.settingAction, entityId: { in: [...c.companyKeys] } },
    mfa: { action: { in: [...c.mfaActions, c.secondFactorFailedAction] } },
    ops_failure: { OR: [{ action: { in: [...c.opsActions] } }, { action: { startsWith: c.opsPrefix } }] },
  } satisfies Record<AlertKind, object>;
})();

/**
 * Linhas de auditoria que PODEM ser sinal de alerta, entre `since` (exclusive) e `until` (inclusive), mais recentes primeiro. Uma
 * consulta POR TIPO, cada uma com o seu teto (M-3 da revisão do #70): uma enxurrada de login errado não empurra para fora do teto um
 * sinal raro (papéis, Empresa, dinheiro). `capped` diz em quais tipos a leitura bateu no teto (a contagem é "N ou mais").
 */
async function loadRows(since: Date, until: Date): Promise<{ rows: AuditRow[]; capped: Set<AlertKind> }> {
  const per = await Promise.all(ALERT_KINDS.map(async (kind) => ({ kind, rows: await db.auditLog.findMany({
    where: { createdAt: { gt: since, lte: until }, ...FILTERS[kind] }, orderBy: { createdAt: "desc" }, take: alertConfig.maxRows, select: SELECT }) })));
  return { rows: per.flatMap((p) => p.rows), capped: new Set(per.filter((p) => p.rows.length >= alertConfig.maxRows).map((p) => p.kind)) };
}

/**
 * Entregas que contam como "o último aviso deste tipo" (a janela). Aviso que FALHOU DE VEZ (sem destinatário, sem endereço do site,
 * 4 tentativas do provedor) NÃO gasta a janela (M-2 da revisão do #70): os eventos dele entram no aviso seguinte.
 */
const COUNTS_AS_ALERT = { OR: [{ status: "sent" as const }, { status: "pending" as const },
  { status: "failed" as const, lastError: { in: ["send_failed", "not_configured"] }, attempts: { lt: supportConfig.emailRetry.maxAttempts } }] };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * E-mails que RECEBIAM os alertas antes das trocas dos campos de destino (A-1 e A-2 da revisão do #70): o destino EFETIVO anterior
 * — o próprio campo de alertas ou, se estava vazio, o de avisos de venda — e não só o valor cru da chave trocada. Assim, quem grava
 * o endereço dele no campo vazio (ou esvazia o campo) não desvia nem cala o alarme sem que o dono antigo seja avisado. O valor da
 * OUTRA chave no momento da troca é o "antes" da próxima troca dela dentro do grupo; sem troca depois, o valor atual. Distintos e
 * diferentes do destino atual (`current`, que pode ser `null`).
 */
async function previousDestinations(events: AuditRow[], current: string | null): Promise<string[]> {
  const [alertsKey, ownerKey] = [alertConfig.settings.alertsEmail, alertConfig.settings.ownerEmail];
  const dest = events.filter((e) => (alertConfig.destinationKeys as readonly string[]).includes(e.entityId ?? "")).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (!dest.length) return [];
  const now = { [alertsKey]: validEmail(await getSetting<unknown>(alertsKey, "").catch(() => "")), [ownerKey]: validEmail(await getSetting<unknown>(ownerKey, "").catch(() => "")) };
  const out: string[] = [];
  const push = (v: string | null) => { if (v && v !== current && !out.includes(v)) out.push(v); };
  for (const e of dest) {
    const key = e.entityId as string; const otherKey = key === alertsKey ? ownerKey : alertsKey;
    const before = validEmail(obj(e.before).value);
    const next = dest.find((x) => x.entityId === otherKey && x.createdAt.getTime() > e.createdAt.getTime());
    const other = next ? validEmail(obj(next.before).value) : now[otherKey] ?? null;
    if (key === alertsKey) push(before ?? other);          // antes valia o campo de alertas; vazio, o de avisos de venda
    else { push(before); push(other); }                    // troca do e-mail de avisos: o antigo dele e o de alertas que valia
  }
  return out;
}

/**
 * Varredura: enfileira (e envia) os alertas devidos. Idempotente: `event_key` único por (tipo, evento âncora); uma só
 * varredura por vez (trava de sessão). Sem destino atual só sai o aviso de que o destino mudou ou foi esvaziado (para o destino
 * anterior); o resto espera um destino. NUNCA lança por falha de envio.
 */
export async function scanSecurityAlerts(now: Date = new Date()): Promise<{ enqueued: number; reason?: "no_destination" | "busy" }> {
  const dest = await alertsDestination();
  const since = new Date(now.getTime() - alertConfig.lookbackMinutes * 60_000);
  const { rows } = await loadRows(since, now);
  const refundLimitCents = await getNumberSetting(alertConfig.settings.refundLimit, alertConfig.refunds.limitCents);
  const result = await db.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${SCAN_LOCK}) AS locked`;
    if (!locked) return null;
    // último aviso de cada tipo (as linhas ":old:" são cópias ao e-mail anterior; não contam como "o aviso"; falha definitiva não conta)
    const last = await tx.notificationDelivery.groupBy({ by: ["template"], where: { entityType: "audit_log", template: { in: [...ALERT_TEMPLATES] }, NOT: { eventKey: { contains: ":old:" } }, ...COUNTS_AS_ALERT }, _max: { createdAt: true } });
    const lastSentAt: Partial<Record<AlertKind, Date>> = {};
    for (const l of last) { const k = kindOfTemplate(l.template); if (k && l._max.createdAt) lastSentAt[k] = l._max.createdAt; }
    const groups = selectAlertGroups(rows, { now, lastSentAt, refundLimitCents });
    const keys: string[] = []; let enqueued = 0;
    for (const g of groups) {
      const base = `alert:${g.kind}:${g.anchorId}`;
      const previous = g.kind === "company_change" ? await previousDestinations(g.events, dest) : [];
      if (!dest && !previous.length) continue;                                 // sem destino e ninguém a quem avisar: espera
      const targets = [...(dest ? [base] : []), ...previous.map((_, i) => `${base}:old:${i}`)];
      await tx.notificationDelivery.createMany({ data: targets.map((eventKey) => ({ eventKey, template: alertTemplate(g.kind), entityType: "audit_log", entityId: g.anchorId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now })), skipDuplicates: true });
      keys.push(...targets); enqueued++;
    }
    return { groups: enqueued, keys };
  });
  if (!result) return { enqueued: 0, reason: "busy" };
  if (result.keys.length) {
    const { deliver } = await import("@/modules/notifications/deliveries.service");     // import tardio: deliveries ↔ alerts não se importam em ciclo
    const ds = await db.notificationDelivery.findMany({ where: { eventKey: { in: result.keys } }, select: { id: true } });
    for (const d of ds) await deliver(d.id, { now }).catch(() => undefined);              // claim atômico; falha vira `failed` e o job de reenvio tenta de novo
  }
  return result.groups === 0 && !dest ? { enqueued: 0, reason: "no_destination" } : { enqueued: result.groups };
}

type Rendered = { to: string; mail: RenderedEmail } | { error: "no_recipient" | "no_public_url" | "entity_missing" };

/** Monta o alerta na hora do envio (lendo a auditoria). `eventKey` termina em `:old:<i>` = cópia ao destino ANTERIOR (vale mesmo sem destino atual). */
export async function renderAlertDelivery(template: string, auditId: string, eventKey: string): Promise<Rendered> {
  const kind = kindOfTemplate(template);
  if (!kind) return { error: "entity_missing" };
  const anchor = await db.auditLog.findUnique({ where: { id: auditId }, select: { id: true, createdAt: true } });
  if (!anchor) return { error: "entity_missing" };
  const dest = await alertsDestination();
  const old = /:old:(\d+)$/.exec(eventKey);
  if (!dest && !old) return { error: "no_recipient" };
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" };
  const self = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { createdAt: true } });
  const prev = await db.notificationDelivery.findFirst({ where: { entityType: "audit_log", template, createdAt: { lt: self?.createdAt ?? new Date() }, NOT: { eventKey: { contains: ":old:" } }, ...COUNTS_AS_ALERT }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const lookbackStart = new Date(anchor.createdAt.getTime() - alertConfig.lookbackMinutes * 60_000);
  const boundary = prev && prev.createdAt > lookbackStart ? prev.createdAt : lookbackStart;
  const loaded = await loadRows(boundary, anchor.createdAt);
  const events = loaded.rows.filter((r) => kindOfRow(r) === kind);
  if (!events.length) return { error: "entity_missing" };
  let to = dest ?? ""; let previousDestination = false;
  if (old) { const p = (await previousDestinations(events, dest))[Number(old[1])]; if (!p) return { error: "no_recipient" }; to = p; previousDestination = true; }
  const userId = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  const ids = [...new Set(events.flatMap((e) => [e.actorId, e.action.startsWith("user.") || e.action.startsWith("auth.mfa.") || e.action.startsWith("auth.login.second_factor") ? e.entityId : null,
    e.action === "auth.stepup.session_revoked" ? userId(obj(e.after).userId) : null]).filter((x): x is string => !!x && UUID.test(x)))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  // alerta de dinheiro: o número do pedido de cada ocorrência (M-2 da revisão do #86). Falha ao achar NUNCA derruba o alerta: o e-mail sai sem o número
  const orders = kind === "payment_anomaly" ? await resolveAlertOrders(events).catch((): Record<string, { id: string; number: string }> => ({})) : undefined;
  const mail = buildAlertEmail({ kind, events, total: events.length, capped: loaded.capped.has(kind), now: anchor.createdAt, base, names: Object.fromEntries(users.map((u) => [u.id, u.name])), orders, brand: await loadEmailBrand({ contacts: false }), previousDestination });
  return { to, mail };
}
