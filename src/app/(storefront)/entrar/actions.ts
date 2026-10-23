"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { confirmEmail, logInWithPassword, requestPasswordReset, resendConfirmation, resetPassword, signUp } from "@/modules/customers/customer-auth.service";
import { confirmGoogleSignInCode } from "@/modules/customers/customer-oauth.service";
import { decodeConfirmationCookie } from "@/lib/confirmation-cookie";
import { clearBrowserAccess, clearConfirmationCookie, endCustomerSession, readConfirmationCookie, safeBack, setConfirmationCookie, setCustomerSessionCookie } from "@/lib/customer-session";
import { trustedRequestIp } from "@/lib/request-ip";
import { CODE_LOCKED_MESSAGE } from "@/lib/customer-messages";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";

/**
 * Ações de autenticação do cliente (24B.2). Todas são Server Actions (checagem de Origin do Next + cookie SameSite=Lax).
 * Mensagens NEUTRAS: nenhuma diz se o e-mail tem conta. Senha/código nunca voltam na resposta nem vão para log.
 */
export type ActionState = { ok: true; next?: string } | { ok: false; field?: string; error: string; unverified?: boolean };

const LIMITED = "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.";
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const track = async (type: "account_login_completed" | "account_created") => {
  try { await recordServerEvent(await analyticsContext({ create: false }), { type }); } catch { /* analytics não bloqueia */ }
};

export async function loginAction(email: string, password: string, back: string): Promise<ActionState> {
  // a confirmação pendente deste navegador (se houver) evita um código novo a cada login (R-88)
  const r = await logInWithPassword({ email: str(email, 254), password: str(password, 600) }, { ip: await trustedRequestIp(), ticket: await readConfirmationCookie() });
  if (r.status === "limited") return { ok: false, error: LIMITED };
  if (r.status === "locked") return { ok: false, error: CODE_LOCKED_MESSAGE };
  if (r.status === "invalid") return { ok: false, error: "E-mail ou senha inválidos." };
  if (r.status === "unverified") { await setConfirmationCookie(r.ticket); return { ok: false, unverified: true, error: "Falta confirmar seu e-mail. Enviamos um novo código." }; }
  await clearConfirmationCookie();
  await setCustomerSessionCookie(r.session.token, r.session.expiresAt);   // token novo a cada login (sem fixação de sessão)
  await track("account_login_completed");
  return { ok: true, next: safeBack(back) };
}

export async function signupAction(input: { name: string; email: string; password: string; confirm: string }): Promise<ActionState> {
  const r = await signUp({ name: str(input?.name, 120), email: str(input?.email, 254), password: str(input?.password, 600), confirm: str(input?.confirm, 600) }, { ip: await trustedRequestIp() });
  if (r.status === "limited") return { ok: false, error: LIMITED };
  if (r.status === "invalid") return { ok: false, field: r.field, error: r.message };
  await setConfirmationCookie(r.ticket);
  return { ok: true };
}

export async function confirmEmailAction(code: string, back: string): Promise<ActionState> {
  const r = await confirmEmail({ code: str(code, 12) }, await readConfirmationCookie(), { ip: await trustedRequestIp() });
  if (!r.ok) return { ok: false, error: r.reason === "limited" ? LIMITED : r.reason === "locked" ? CODE_LOCKED_MESSAGE : "Código inválido ou expirado." };
  await clearConfirmationCookie();
  await setCustomerSessionCookie(r.session.token, r.session.expiresAt);
  await track("account_created");
  return { ok: true, next: safeBack(back) };
}

export async function resendConfirmationAction(): Promise<ActionState> {
  const r = await resendConfirmation(await readConfirmationCookie());
  return r.status === "limited" ? { ok: false, error: "Você já pediu vários códigos. Aguarde alguns minutos para pedir outro." } : { ok: true };
}

export async function forgotPasswordAction(email: string): Promise<ActionState> {
  const r = await requestPasswordReset({ email: str(email, 254) }, { ip: await trustedRequestIp() });
  if (r.status === "invalid") return { ok: false, field: "email", error: "Informe um e-mail válido." };
  if (r.status === "limited") return { ok: false, error: LIMITED };
  return { ok: true };
}

export async function resetPasswordAction(input: { email: string; code: string; password: string; confirm: string }): Promise<ActionState> {
  const r = await resetPassword({ email: str(input?.email, 254), code: str(input?.code, 12), password: str(input?.password, 600), confirm: str(input?.confirm, 600) }, { ip: await trustedRequestIp() });
  if (r.ok) return { ok: true };
  if (r.reason === "limited") return { ok: false, error: LIMITED };
  if (r.reason === "locked") return { ok: false, field: "code", error: CODE_LOCKED_MESSAGE };
  if (r.reason === "password") return { ok: false, field: r.field, error: r.message };
  return { ok: false, field: "code", error: "Código inválido ou expirado. Confira o e-mail ou peça outro código." };
}

/**
 * M-1 do "Entrar com o Google" (LOGIN_GOOGLE.md §10): conta existente fora do Gmail — o código que foi ao e-mail + o comprovante
 * deste navegador (cookie httpOnly das rotas do Google). Acertou: sessão nova e o comprovante sai.
 */
export async function confirmGoogleCodeAction(code: string, back: string): Promise<ActionState> {
  const jar = await cookies();
  const r = await confirmGoogleSignInCode({ code: str(code, 12) }, decodeConfirmationCookie(jar.get(customerAccount.google.codeCookie)?.value ?? ""), { ip: await trustedRequestIp() });
  if (!r.ok) {
    if (r.reason === "disabled") return { ok: false, error: "Entrar com o Google não está disponível agora. Entre com seu e-mail e senha." };
    return { ok: false, error: r.reason === "limited" ? LIMITED : r.reason === "locked" ? CODE_LOCKED_MESSAGE : "Código inválido ou expirado." };
  }
  jar.delete({ name: customerAccount.google.codeCookie, path: "/entrar/google" });
  await setCustomerSessionCookie(r.session.token, r.session.expiresAt);
  await track("account_login_completed");
  return { ok: true, next: safeBack(back) };
}

export async function logoutAction() {
  await endCustomerSession();
  await clearBrowserAccess();   // R-96
  redirect("/");
}
