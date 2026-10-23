"use server";
import { revalidatePath } from "next/cache";
import { currentSessionToken } from "@/lib/customer-session";
import { requestHasAllowedOrigin } from "@/lib/same-origin";
import { CODE_LOCKED_MESSAGE } from "@/lib/customer-messages";
import { cancelDeletionFromAccount, confirmDeletion, requestDataExportCode, requestDeletionCode } from "@/modules/privacy/privacy-account.service";
import { confirmEmailChange, requestEmailChange } from "@/modules/privacy/email-change.service";
import { privacyAccount } from "@config/privacy-account";

/**
 * "Seus dados e privacidade" (LGPD, PR-L3 — R-08 §15). O cliente vem SEMPRE do cookie da sessão (o serviço resolve o token); a origem
 * é conferida de forma estrita (SEC-01). Mensagens simples; nenhuma diz se um e-mail tem cadastro.
 */
export type PrivacyState = { ok: true; message?: string; step?: "code" | "done" } | { ok: false; error: string; field?: string };

const EXPIRED = "Sua sessão expirou. Entre novamente.";
const LIMITED = "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.";
const BAD_ORIGIN = "Não foi possível confirmar de onde veio o pedido. Recarregue a página e tente de novo.";
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
// R-08 §15.10: troca de e-mail ainda aberta (no prazo do "não fui eu" ou contestada) segura a exclusão
const RECENT_CHANGE = `O e-mail da sua conta foi trocado há pouco. Por segurança, a exclusão só pode ser pedida ${privacyAccount.emailChange.revertDays} dias depois da troca. Se precisar antes, fale com o nosso atendimento.`;
const BLOCKED = "Ainda há pedido, pagamento, devolução ou conversa em andamento na sua conta, então não dá para pedir a exclusão agora. Quando tudo terminar (e passados 7 dias da entrega), peça de novo aqui. Se tiver dúvida, fale com o nosso atendimento.";

async function session(): Promise<{ token: string; error?: undefined } | { token: null; error: string }> {
  if (!(await requestHasAllowedOrigin())) return { token: null, error: BAD_ORIGIN };
  const token = await currentSessionToken();
  return token ? { token } : { token: null, error: EXPIRED };
}

/** "Baixar meus dados", passo 1 (ALTA-1 da revisão do #103): o código vai ao e-mail da conta; o passo 2 é o formulário que baixa o arquivo. */
export async function requestDataExportCodeAction(): Promise<PrivacyState> {
  const s = await session(); if (s.token === null) return { ok: false, error: s.error };
  const r = await requestDataExportCode(s.token);
  if (r.status === "unauthorized") return { ok: false, error: EXPIRED };
  if (r.status === "limited") return { ok: false, error: `Você já baixou seus dados ${privacyAccount.download.perDay} vezes hoje. Tente de novo amanhã.` };
  return { ok: true, step: "code" };
}

export async function requestDeletionCodeAction(): Promise<PrivacyState> {
  const s = await session(); if (s.token === null) return { ok: false, error: s.error };
  const r = await requestDeletionCode(s.token);
  if (r.status === "unauthorized") return { ok: false, error: EXPIRED };
  if (r.status === "blocked") return { ok: false, error: BLOCKED };
  if (r.status === "recent_change") return { ok: false, error: RECENT_CHANGE };
  if (r.status === "pending") { revalidatePath(privacyAccount.paths.page); return { ok: false, error: "A exclusão da sua conta já está marcada." }; }
  return { ok: true, step: "code" };
}

export async function confirmDeletionAction(input: { code: string; confirm: string }): Promise<PrivacyState> {
  const s = await session(); if (s.token === null) return { ok: false, error: s.error };
  const r = await confirmDeletion(s.token, { code: str(input?.code, 12), confirm: str(input?.confirm, 40) });
  if (r.ok) { revalidatePath(privacyAccount.paths.page); return { ok: true, step: "done" }; }
  if (r.reason === "unauthorized") return { ok: false, error: EXPIRED };
  if (r.reason === "confirm") return { ok: false, field: "confirm", error: `Digite ${privacyAccount.deletion.confirmWord}, em letras maiúsculas, para confirmar.` };
  if (r.reason === "locked") return { ok: false, field: "code", error: CODE_LOCKED_MESSAGE };
  if (r.reason === "blocked") return { ok: false, error: BLOCKED };
  if (r.reason === "recent_change") return { ok: false, error: RECENT_CHANGE };
  if (r.reason === "pending") { revalidatePath(privacyAccount.paths.page); return { ok: false, error: "A exclusão da sua conta já está marcada." }; }
  return { ok: false, field: "code", error: "Código inválido ou expirado. Peça outro código." };
}

export async function cancelDeletionAction(): Promise<PrivacyState> {
  const s = await session(); if (s.token === null) return { ok: false, error: s.error };
  const r = await cancelDeletionFromAccount(s.token);
  revalidatePath(privacyAccount.paths.page);
  if (r.status === "unauthorized") return { ok: false, error: EXPIRED };
  return r.status === "cancelled" ? { ok: true, message: "Exclusão cancelada. Sua conta continua como estava." } : { ok: false, error: "Não há exclusão marcada para cancelar." };
}

export async function requestEmailChangeAction(input: { email: string }): Promise<PrivacyState> {
  const s = await session(); if (s.token === null) return { ok: false, error: s.error };
  const r = await requestEmailChange(s.token, str(input?.email, 254));
  if (r.status === "unauthorized") return { ok: false, error: EXPIRED };
  if (r.status === "invalid") return { ok: false, field: "email", error: r.message };
  if (r.status === "limited") return { ok: false, error: LIMITED };
  if (r.status === "blocked") return { ok: false, error: r.reason === "deletion"
    ? "A exclusão da sua conta está marcada. Para trocar o e-mail, cancele a exclusão primeiro."
    : `Você trocou o e-mail há pouco. Para sua segurança, espere ${privacyAccount.emailChange.cooldownHours} horas para trocar de novo.` };
  return { ok: true, step: "code" };
}

export async function confirmEmailChangeAction(input: { currentCode: string; newCode: string }): Promise<PrivacyState> {
  const s = await session(); if (s.token === null) return { ok: false, error: s.error };
  const r = await confirmEmailChange(s.token, { currentCode: str(input?.currentCode, 12), newCode: str(input?.newCode, 12) });
  if (r.ok) { revalidatePath("/minha-conta", "layout"); return { ok: true, step: "done", message: `Pronto: o e-mail da sua conta agora é ${r.email}. As sessões em outros aparelhos foram encerradas.` }; }
  if (r.reason === "unauthorized") return { ok: false, error: EXPIRED };
  if (r.reason === "locked") return { ok: false, error: CODE_LOCKED_MESSAGE };
  if (r.reason === "unavailable") return { ok: false, error: "Não foi possível trocar para esse e-mail. Peça a troca de novo." };
  return { ok: false, error: "Código inválido ou expirado. Confira os dois códigos ou peça a troca de novo." };
}
