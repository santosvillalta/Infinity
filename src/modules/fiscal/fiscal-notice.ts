/**
 * Aviso ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md). Roda DEPOIS de o
 * registro da declaração estar gravado e FORA dele: nada aqui desfaz, atrasa ou muda a declaração. O resultado de cada tentativa vira uma linha de
 * auditoria `alert.fiscal_notice` ligada ao registro CERTO (`registro`, o id que o `audit()` devolveu), com o remetente e, por destino, a chave
 * (campo de alertas ou de avisos de venda), o endereço MASCARADO, uma IMPRESSÃO (HMAC) do endereço — a máscara não distingue contas com a mesma inicial no
 * mesmo provedor; a impressão permite ao relatório dizer "confere / não confere" com o destino de agora — e o id da mensagem do provedor; nunca o endereço
 * inteiro. Vai a CADA endereço válido (alertas e avisos de venda), em PARALELO, cada um com o seu resultado. Uma tentativa só (sem retry), com UM prazo para
 * tudo (destino, marca e envios): quem não responde a tempo fica `unknown` e o progresso dos outros não se perde. Usa o remetente e a marca dos alertas.
 */
import { audit } from "@/modules/audit/audit.service";
import { auditEmailRef } from "@/modules/customers/customer-auth.service";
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
  failed: "o provedor recusou o envio ou houve um erro ao preparar o aviso",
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
type Destino = { chave: string; para: string; ref: string | null; resultado: "sent" | "failed" | "unknown"; mensagem: string | null };
/** O que o comando mostra: quantos endereços aceitaram, quais (mascarados) e quais NÃO foram confirmados. */
export type FiscalNoticeOutcome = { result: FiscalNoticeResult; aceitos: number; total: number; para: string[]; naoConfirmados: string[] };

/** Endereços válidos: o campo de alertas e o de avisos de venda (um só, com as duas chaves, se forem iguais). */
async function destinations(): Promise<{ chave: string; to: string }[]> {
  const own = await alertsOwnDestination(); const owner = await ownerDestination();
  if (own && owner && own === owner) return [{ chave: "alerts_email+owner_email", to: own }];
  return [...(own ? [{ chave: "alerts_email", to: own }] : []), ...(owner ? [{ chave: "owner_email", to: owner }] : [])];
}
const refOf = (to: string) => { try { return auditEmailRef("fiscal_notice", to); } catch { return null; } };
const messageId = (r: unknown) => String((r as { id?: string | null } | undefined)?.id ?? "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64) || null;

export async function notifyOwnerFiscalChange(i: FiscalNoticeInput, o: FiscalNoticeOptions = {}): Promise<FiscalNoticeOutcome> {
  const TIMEOUT = Symbol("timeout"); const timers: ReturnType<typeof setTimeout>[] = [];
  const deadline = Date.now() + (o.timeoutMs ?? FISCAL_NOTICE_TIMEOUT_MS);
  /** o que não termina até o prazo único vira TIMEOUT (o trabalho segue em segundo plano: pode ter saído) */
  const within = <T,>(p: Promise<T>) => Promise.race([p, new Promise<typeof TIMEOUT>((resolve) => { timers.push(setTimeout(() => resolve(TIMEOUT), Math.max(1, deadline - Date.now()))); })]);
  let result: FiscalNoticeResult = "failed"; let sender: string | null = null; let destinos: Destino[] = [];
  try {
    const prep = await within((async () => {
      const to = await destinations();
      if (!to.length) return { ok: false as const, result: "no_destination" as const, sender: null };
      const base = o.site === undefined ? publicBaseUrl() : publicBaseUrl(o.site);
      if (!base) return { ok: false as const, result: "no_public_url" as const, sender: null };
      const s = getEmailSender();
      if (NOT_A_REAL_SENDER.has(s.id)) return { ok: false as const, result: "not_configured" as const, sender: s.id };
      const mail = buildFiscalNoticeEmail({ kind: i.kind, by: i.by, reason: i.reason, origem: i.origem, at: i.now ?? new Date(), base, brand: await loadEmailBrand({ contacts: false }) });
      return { ok: true as const, to, s, mail };
    })());
    if (prep === TIMEOUT) result = "unknown";
    else if (!prep.ok) { result = prep.result; sender = prep.sender; }
    else {
      sender = prep.s.id;
      // em PARALELO, cada endereço com o seu resultado: quem não responde até o prazo fica `unknown` e o progresso dos outros fica registrado
      destinos = await Promise.all(prep.to.map(async (d): Promise<Destino> => {
        const base = { chave: d.chave, para: maskAccount(d.to), ref: refOf(d.to) };
        try {
          const r = await within(prep.s.send({ to: d.to, ...prep.mail }));
          return r === TIMEOUT ? { ...base, resultado: "unknown", mensagem: null } : { ...base, resultado: "sent", mensagem: messageId(r) };
        } catch (e) { return { ...base, resultado: REFUSED.test(String((e as Error)?.message ?? "")) ? "failed" : "unknown", mensagem: null }; }
      }));
      result = destinos.some((d) => d.resultado === "sent") ? "sent" : destinos.some((d) => d.resultado === "unknown") ? "unknown" : "failed";
    }
  } catch { result = "failed"; }
  finally { for (const t of timers) clearTimeout(t); }
  await audit({ actorType: "system", action: FISCAL_NOTICE_ACTION, entityType: "fiscal", entityId: "manual_invoice", after: { about: i.kind, result, sender, registro: i.registro, destinos } })
    .catch(() => console.warn("[fiscal] o aviso ao dono foi tentado, mas a auditoria dele não gravou"));
  const aceitos = destinos.filter((d) => d.resultado === "sent");
  return { result, aceitos: aceitos.length, total: destinos.length, para: aceitos.map((d) => d.para), naoConfirmados: destinos.filter((d) => d.resultado !== "sent").map((d) => d.para) };
}
