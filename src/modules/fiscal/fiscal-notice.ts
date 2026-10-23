/**
 * Aviso ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md). Roda DEPOIS de o
 * registro da declaração estar gravado e FORA dele: nada aqui desfaz, atrasa ou muda a declaração. O resultado de cada tentativa vira uma linha de
 * auditoria `alert.fiscal_notice` (sem o e-mail do dono) ligada ao registro (`registro`) e com o remetente usado, e aparece no `pnpm ops:security-audit`
 * — que também destaca declaração ou revogação SEM aviso registrado (comando interrompido, ou registro feito sem o comando). Uma tentativa só (sem
 * retry): falhou → auditoria e mensagem na tela do comando. Usa o remetente, o destino e a marca que os alertas de segurança já usam; não toca a fila.
 */
import { db } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { getEmailSender } from "@/modules/notifications/notifications.service";
import { publicBaseUrl } from "@/modules/notifications/email-layout";
import { loadEmailBrand } from "@/modules/notifications/email-brand";
import { alertsDestination } from "@/modules/security-alerts/alerts.service";
import { buildFiscalNoticeEmail, type FiscalNoticeKind } from "./fiscal-notice-email";
import { FISCAL_DECLARED, FISCAL_REVOKED, type FiscalOrigin } from "./manual-invoice-declaration";

export const FISCAL_NOTICE_ACTION = "alert.fiscal_notice";
/** `unknown` = o envio não respondeu a tempo: o e-mail pode ter saído ou não (nunca vira "não saiu" por suposição). */
export type FiscalNoticeResult = "sent" | "failed" | "unknown" | "not_configured" | "no_destination" | "no_public_url";
/** O que o comando diz na tela quando o aviso NÃO foi confirmado. */
export const FISCAL_NOTICE_WHY: Record<Exclude<FiscalNoticeResult, "sent">, string> = {
  failed: "o envio falhou",
  unknown: "o envio demorou demais; o e-mail pode ter saído ou não",
  not_configured: "este ambiente não tem um provedor de e-mail de verdade configurado",
  no_destination: "nenhum e-mail de alertas ou de avisos de venda configurado",
  no_public_url: "o endereço público do site não está configurado",
};
export const FISCAL_NOTICE_TIMEOUT_MS = 20_000;
/** Remetentes que NÃO entregam a ninguém (arquivo local ou log): "enviado" por eles seria falso. */
const NOT_A_REAL_SENDER = new Set(["console", "outbox"]);

export type FiscalNoticeInput = { kind: FiscalNoticeKind; by: string; reason?: string; origem: FiscalOrigin; now?: Date };
export type FiscalNoticeOptions = { timeoutMs?: number; site?: string };

async function trySend(i: FiscalNoticeInput, o: FiscalNoticeOptions): Promise<{ result: FiscalNoticeResult; sender: string | null }> {
  const to = await alertsDestination();
  if (!to) return { result: "no_destination", sender: null };
  const base = o.site === undefined ? publicBaseUrl() : publicBaseUrl(o.site);
  if (!base) return { result: "no_public_url", sender: null };
  const sender = getEmailSender();
  if (NOT_A_REAL_SENDER.has(sender.id)) return { result: "not_configured", sender: sender.id };
  const mail = buildFiscalNoticeEmail({ kind: i.kind, by: i.by, reason: i.reason, origem: i.origem, at: i.now ?? new Date(), base, brand: await loadEmailBrand({ contacts: false }) });
  let timer: ReturnType<typeof setTimeout> | undefined; const TIMEOUT = Symbol("timeout");
  try {
    const r = await Promise.race([sender.send({ to, ...mail }), new Promise<typeof TIMEOUT>((resolve) => { timer = setTimeout(() => resolve(TIMEOUT), o.timeoutMs ?? FISCAL_NOTICE_TIMEOUT_MS); })]);
    return { result: r === TIMEOUT ? "unknown" : "sent", sender: sender.id };
  } catch { return { result: "failed", sender: sender.id }; } finally { if (timer) clearTimeout(timer); }
}

/** O registro (declaração ou revogação) mais recente: a linha do aviso aponta para ele, e o relatório de segurança confere o par. */
async function latestRecordId(kind: FiscalNoticeKind): Promise<string | null> {
  const row = await db.auditLog.findFirst({ where: { action: kind === "declared" ? FISCAL_DECLARED : FISCAL_REVOKED }, orderBy: { createdAt: "desc" }, select: { id: true } });
  return row?.id ?? null;
}

/** Avisa o dono e audita o resultado. NUNCA lança: o que falhar vira o resultado `failed`. */
export async function notifyOwnerFiscalChange(i: FiscalNoticeInput, o: FiscalNoticeOptions = {}): Promise<FiscalNoticeResult> {
  const registro = await latestRecordId(i.kind).catch(() => null);
  const { result, sender } = await trySend(i, o).catch((): { result: FiscalNoticeResult; sender: string | null } => ({ result: "failed", sender: null }));
  await audit({ actorType: "system", action: FISCAL_NOTICE_ACTION, entityType: "fiscal", entityId: "manual_invoice", after: { about: i.kind, result, sender, registro } })
    .catch(() => console.warn("[fiscal] o aviso ao dono foi tentado, mas a auditoria dele não gravou"));
  return result;
}
