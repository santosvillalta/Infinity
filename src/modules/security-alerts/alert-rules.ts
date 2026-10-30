/**
 * REGRAS dos alertas de segurança (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §1): a partir de linhas de auditoria, QUANDO
 * avisar, o que agrupar e com que limite. Funções PURAS (sem banco): o serviço lê a auditoria e aplica estas regras.
 * Regra de ouro: no máximo UM e-mail por tipo por janela; o seguinte cobre TUDO desde o anterior (nada se perde).
 */
import { ALERT_KINDS, alertConfig, type AlertKind } from "@config/security-alerts";

export { ALERT_KINDS, type AlertKind };

export type AuditRow = {
  id: string; action: string; actorType: string; actorId: string | null; entityType: string; entityId: string | null;
  before: unknown; after: unknown; ip: string | null; userAgent: string | null; createdAt: Date;
};
export type AlertGroup = { kind: AlertKind; count: number; anchorId: string; /** mais recente primeiro */ events: AuditRow[] };

/** De qual alerta é esta linha de auditoria? (`entityId` = chave da configuração quando a ação é `setting.updated`.) */
export function alertKindOf(action: string, entityId: string | null): AlertKind | null {
  const c = alertConfig;
  if (action === c.secondFactorFailedAction) return "mfa";
  if ((c.loginActions as readonly string[]).includes(action)) return "login_failures";
  if (action === c.newDeviceAction) return "new_device";
  if ((c.mfaActions as readonly string[]).includes(action)) return "mfa";
  if (action === c.refundAction) return "refunds";
  if ((c.paymentActions as readonly string[]).includes(action) || action.startsWith(c.paymentExceptionPrefix)) return "payment_anomaly";
  if ((c.roleActions as readonly string[]).includes(action)) return "role_change";
  if (action === c.settingAction && entityId && (c.companyKeys as readonly string[]).includes(entityId)) return "company_change";
  if ((c.opsActions as readonly string[]).includes(action) || action.startsWith(c.opsPrefix)) return "ops_failure";
  return null;
}

const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Tipo de alerta de uma linha COMPLETA. Igual a `alertKindOf`, mas "salvar" uma configuração SEM mudar nada (valor antes = valor
 * depois, B-3 da revisão do #70: o formulário do Frete regrava o CEP e a retirada a cada salvamento) não é alerta — e não gasta a janela.
 */
export function kindOfRow(r: Pick<AuditRow, "action" | "entityId" | "before" | "after">): AlertKind | null {
  const kind = alertKindOf(r.action, r.entityId);
  if (kind === "company_change" && r.action === alertConfig.settingAction) {
    const b = asObj(r.before).value; const a = asObj(r.after).value;
    if (b !== undefined && b === a) return null;
  }
  return kind;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Só um UUID de verdade passa (nada de texto livre num link ou numa consulta); qualquer outra coisa → `null`. */
export const asUuid = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v : null);

/** De onde sai o pedido de uma ocorrência de dinheiro: o próprio pedido, um pagamento ou uma sessão de checkout (o serviço troca o id pelo pedido). */
export type OrderRef = { orderId: string } | { payment: string } | { session: string };
/**
 * Pedido que a linha de auditoria de dinheiro cita (M-2 da revisão do #86, para o e-mail dizer QUAL pedido), ou `null` quando não há pedido ligado:
 * cobrança órfã e cobrança retida por conflito (a sessão não é o pedido certo) nunca viram pedido. Ids que não são UUID também não.
 */
export function orderRefOf(r: Pick<AuditRow, "action" | "entityType" | "entityId" | "after">): OrderRef | null {
  if (r.action === "checkout_charge.orphan") return null;
  const after = asObj(r.after);
  if (r.action === "checkout_charge.held" && after.verdict === "held_conflict") return null;
  // a ENTIDADE manda: o pedido que a linha de auditoria diz ser o alvo vence qualquer `orderId` solto no detalhe (um gravador futuro não troca o pedido)
  const id = asUuid(r.entityId);
  if (id && r.entityType === "order") return { orderId: id };
  const direct = asUuid(after.orderId);
  if (direct) return { orderId: direct };
  if (!id) return null;
  if (r.entityType === "payment") return { payment: id };
  if (r.entityType === "checkout_session") return { session: id };
  return null;
}
/** Valor do estorno na auditoria (`after.amountCents`), ou `null` se ausente/estranho. */
export const refundCents = (r: AuditRow): number | null => { const v = asObj(r.after).amountCents; return typeof v === "number" && Number.isFinite(v) ? v : null; };
/** Conta (e-mail) de uma tentativa de login na auditoria, minúscula; ausente → "?". */
export const accountOf = (r: AuditRow): string => { const v = asObj(r.after).email; return typeof v === "string" && v ? v.trim().toLowerCase() : "?"; };

/**
 * Quantas ocorrências uma linha representa: os sinais `ops.*` gravam uma linha a cada 5 min com a contagem do meio (`after.count`,
 * ALERTAS_SEGURANCA_EMAIL.md §9); as outras linhas valem 1. Contagem estranha → 1.
 */
export const occurrencesOf = (r: Pick<AuditRow, "after">): number => {
  const n = asObj(r.after).count;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : 1;
};

/** Maior quantidade de itens dentro de UMA janela deslizante de `spanMs` (tempos em ms, qualquer ordem). */
export function maxInSpan(times: number[], spanMs: number): number {
  const t = [...times].sort((a, b) => a - b); let best = 0; let lo = 0;
  for (let hi = 0; hi < t.length; hi++) { while (t[hi]! - t[lo]! > spanMs) lo++; best = Math.max(best, hi - lo + 1); }
  return best;
}

/** O conjunto de eventos (desde o último aviso) justifica um aviso? */
function triggered(kind: AlertKind, events: AuditRow[], refundLimitCents: number): boolean {
  if (kind === "login_failures") {
    if (events.some((e) => e.action === "auth.login.rate_limited")) return true;
    const failed = events.filter((e) => e.action === "auth.login.failed"); const span = alertConfig.login.spanMinutes * 60_000;
    if (maxInSpan(failed.map((e) => e.createdAt.getTime()), span) >= alertConfig.login.total) return true;
    const byAccount = new Map<string, number[]>();
    for (const e of failed) byAccount.set(accountOf(e), [...(byAccount.get(accountOf(e)) ?? []), e.createdAt.getTime()]);
    return [...byAccount.values()].some((t) => maxInSpan(t, span) >= alertConfig.login.perAccount);
  }
  if (kind === "refunds") {
    if (events.some((e) => (refundCents(e) ?? -1) >= refundLimitCents)) return true;
    return maxInSpan(events.map((e) => e.createdAt.getTime()), alertConfig.refunds.burstMinutes * 60_000) >= alertConfig.refunds.burstCount;
  }
  // código do 2FA errado na entrada: um erro é engano; N erros (ou qualquer outro sinal do 2FA junto) é sinal
  if (kind === "mfa") return events.some((e) => e.action !== alertConfig.secondFactorFailedAction) || events.length >= alertConfig.secondFactorFailedMin;
  // operação: qualquer sinal alerta, menos o webhook recusado por assinatura sozinho, que precisa de N (soma das contagens) — robô isolado
  if (kind === "ops_failure") {
    const rejected = `${alertConfig.opsPrefix}webhook_rejected`;
    return events.some((e) => e.action !== rejected) || events.reduce((s, e) => s + occurrencesOf(e), 0) >= alertConfig.webhookRejectedMin;
  }
  return events.length > 0;
}

/**
 * Grupos a avisar AGORA. Por tipo: se já houve aviso há menos de uma janela, espera; senão junta tudo o que veio depois do
 * último aviso (ou, sem aviso anterior, das últimas 2 h) e, se justifica, devolve UM grupo (âncora = o evento mais recente).
 */
export function selectAlertGroups(rows: AuditRow[], o: { now: Date; lastSentAt: Partial<Record<AlertKind, Date>>; refundLimitCents?: number }): AlertGroup[] {
  const now = o.now.getTime(); const lookbackStart = now - alertConfig.lookbackMinutes * 60_000;
  const refundLimit = o.refundLimitCents ?? alertConfig.refunds.limitCents;
  const out: AlertGroup[] = [];
  for (const kind of ALERT_KINDS) {
    const last = o.lastSentAt[kind]?.getTime();
    if (last !== undefined && now - last < alertConfig.windowMinutes[kind] * 60_000) continue;           // dentro da janela: segura
    const boundary = last !== undefined && last > lookbackStart ? last : lookbackStart;
    const events = rows.filter((r) => { const t = r.createdAt.getTime(); return t > boundary && t <= now && kindOfRow(r) === kind; })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (events.length && triggered(kind, events, refundLimit)) out.push({ kind, count: events.length, anchorId: events[0]!.id, events });
  }
  return out;
}
