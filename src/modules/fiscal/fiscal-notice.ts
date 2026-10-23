/**
 * Aviso ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md). Roda DEPOIS de o
 * registro da declaração estar gravado e FORA dele: nada aqui desfaz, atrasa ou muda a declaração. O resultado de cada tentativa vira uma linha de
 * auditoria `alert.fiscal_notice` ligada ao registro CERTO (`registro`, o id que o `audit()` devolveu), com o remetente e, por destino, a chave
 * (campo de alertas ou de avisos de venda), o endereço MASCARADO e o id da mensagem do provedor — nunca o endereço inteiro. O `pnpm ops:security-audit`
 * mostra tudo isso e destaca declaração ou revogação SEM aviso. Vai a CADA endereço válido (alertas e avisos de venda). Uma tentativa só (sem retry), com
 * UM prazo para tudo (destino, marca e envio): sem resposta a tempo = `unknown`, nunca "não saiu". Usa o remetente e a marca dos alertas de segurança.
 */
import { audit } from "@/modules/audit/audit.service";
import { getEmailSender } from "@/modules/notifications/notifications.service";
import { publicBaseUrl } from "@/modules/notifications/email-layout";
import { loadEmailBrand } from "@/modules/notifications/email-brand";
import { alertsOwnDestination, ownerDestination } from "@/modules/security-alerts/alerts.service";
import { maskAccount } from "@/modules/security-alerts/mask";
import { buildFiscalNoticeEmail, type FiscalNoticeKind } from "./fiscal-notice-email";
import type { FiscalOrigin } from "./manual-invoice-declaration";

export const FISCAL_NOTICE_ACTION = "alert.fiscal_notice";
/** `unknown` = o provedor não respondeu a tempo ou a rede/5xx caiu: o e-mail pode ter saído ou não (nunca vira "não saiu" por suposição). */
export type FiscalNoticeResult = "sent" | "failed" | "unknown" | "not_configured" | "no_destination" | "no_public_url";
/** O que o comando diz na tela quando o aviso NÃO foi confirmado. */
export const FISCAL_NOTICE_WHY: Record<Exclude<FiscalNoticeResult, "sent">, string> = {
  failed: "o provedor recusou o envio",
  unknown: "o envio não foi confirmado a tempo (ou a rede caiu); o e-mail pode ter saído ou não",
  not_configured: "este ambiente não tem um provedor de e-mail de verdade configurado",
  no_destination: "nenhum e-mail de alertas ou de avisos de venda configurado",
  no_public_url: "o endereço público do site não está configurado",
};
export const FISCAL_NOTICE_TIMEOUT_MS = 20_000;
/** Remetentes que NÃO entregam a ninguém (arquivo local ou log): "enviado" por eles seria falso. */
const NOT_A_REAL_SENDER = new Set(["console", "outbox"]);
/** O provedor RECUSOU (4xx, não configurado): nada saiu. Qualquer outra falha (rede, 5xx, resposta perdida) é desconhecida: pode ter saído. */
const REFUSED = /^Resend 4\d\d\b|não configurado/i;

export type FiscalNoticeInput = { kind: FiscalNoticeKind; by: string; reason?: string; origem: FiscalOrigin; /** id do registro que acabou de ser gravado */ registro: string | null; now?: Date };
export type FiscalNoticeOptions = { timeoutMs?: number; site?: string };
type Destino = { chave: string; para: string; resultado: "sent" | "failed" | "unknown"; mensagem: string | null };

/** Endereços válidos: o campo de alertas e o de avisos de venda (um só, com as duas chaves, se forem iguais). */
async function destinations(): Promise<{ chave: string; to: string }[]> {
  const own = await alertsOwnDestination(); const owner = await ownerDestination();
  if (own && owner && own === owner) return [{ chave: "alerts_email+owner_email", to: own }];
  return [...(own ? [{ chave: "alerts_email", to: own }] : []), ...(owner ? [{ chave: "owner_email", to: owner }] : [])];
}

async function trySend(i: FiscalNoticeInput, o: FiscalNoticeOptions): Promise<{ result: FiscalNoticeResult; sender: string | null; destinos: Destino[] }> {
  const to = await destinations();
  if (!to.length) return { result: "no_destination", sender: null, destinos: [] };
  const base = o.site === undefined ? publicBaseUrl() : publicBaseUrl(o.site);
  if (!base) return { result: "no_public_url", sender: null, destinos: [] };
  const sender = getEmailSender();
  if (NOT_A_REAL_SENDER.has(sender.id)) return { result: "not_configured", sender: sender.id, destinos: [] };
  const mail = buildFiscalNoticeEmail({ kind: i.kind, by: i.by, reason: i.reason, origem: i.origem, at: i.now ?? new Date(), base, brand: await loadEmailBrand({ contacts: false }) });
  const destinos: Destino[] = [];
  for (const d of to) {
    try {
      const r = await sender.send({ to: d.to, ...mail }) as { id?: string | null } | undefined;
      destinos.push({ chave: d.chave, para: maskAccount(d.to), resultado: "sent", mensagem: String(r?.id ?? "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64) || null });
    } catch (e) {
      destinos.push({ chave: d.chave, para: maskAccount(d.to), resultado: REFUSED.test(String((e as Error)?.message ?? "")) ? "failed" : "unknown", mensagem: null });
    }
  }
  const result = destinos.some((d) => d.resultado === "sent") ? "sent" : destinos.some((d) => d.resultado === "unknown") ? "unknown" : "failed";
  return { result, sender: sender.id, destinos };
}

/** Avisa o dono e audita o resultado. NUNCA lança: o que falhar vira `failed` e o que não responder a tempo, `unknown`. */
export async function notifyOwnerFiscalChange(i: FiscalNoticeInput, o: FiscalNoticeOptions = {}): Promise<FiscalNoticeResult> {
  let timer: ReturnType<typeof setTimeout> | undefined; const TIMEOUT = Symbol("timeout");
  const r = await Promise.race([
    trySend(i, o).catch((): { result: FiscalNoticeResult; sender: string | null; destinos: Destino[] } => ({ result: "failed", sender: null, destinos: [] })),
    new Promise<typeof TIMEOUT>((resolve) => { timer = setTimeout(() => resolve(TIMEOUT), o.timeoutMs ?? FISCAL_NOTICE_TIMEOUT_MS); }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
  const out = r === TIMEOUT ? { result: "unknown" as const, sender: null, destinos: [] as Destino[] } : r;
  await audit({ actorType: "system", action: FISCAL_NOTICE_ACTION, entityType: "fiscal", entityId: "manual_invoice",
    after: { about: i.kind, result: out.result, sender: out.sender, registro: i.registro, destinos: out.destinos } })
    .catch(() => console.warn("[fiscal] o aviso ao dono foi tentado, mas a auditoria dele não gravou"));
  return out.result;
}
