/**
 * Sessão do CLIENTE no Next (24B.2). Cookie próprio (`infinity_conta`), independente do Auth.js do painel.
 * httpOnly, SameSite=Lax, Secure em produção, path "/". O valor é um token aleatório; o banco guarda só o hash.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { resolveCustomerSession, revokeCustomerSession, type ConfirmationTicket, type CustomerIdentity } from "@/modules/customers/customer-auth.service";
import { decodeConfirmationCookie, encodeConfirmationCookie, type ConfirmationCookie } from "@/lib/confirmation-cookie";

const COOKIE = customerAccount.session.cookie;

export async function currentCustomer(): Promise<CustomerIdentity | null> {
  return resolveCustomerSession((await cookies()).get(COOKIE)?.value);
}

/** Página protegida: sem sessão válida → /entrar?voltar=<rota> (sessão expirada cai aqui também). */
export async function requireCustomer(back: string): Promise<CustomerIdentity> {
  const c = await currentCustomer();
  if (!c) redirect(`${customerAccount.paths.login}?voltar=${encodeURIComponent(safeBack(back))}`);
  return c;
}

export async function setCustomerSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", expires: expiresAt, secure: process.env.NODE_ENV === "production" });
}

export async function endCustomerSession() {
  const jar = await cookies();
  await revokeCustomerSession(jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
}

/** Token da sessão atual (para a troca de senha manter só esta sessão). */
export async function currentSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value;
}

// ---- confirmação de e-mail pendente: prende o código ao navegador que provou a senha (mesmos atributos do cookie de sessão)
const CONFIRM = customerAccount.confirmation.cookie;

export async function setConfirmationCookie(t: ConfirmationTicket) {
  const value = encodeConfirmationCookie(t);   // R-104: leva também o nome digitado no cadastro
  (await cookies()).set(CONFIRM, value, { httpOnly: true, sameSite: "lax", path: "/", expires: t.expiresAt, secure: process.env.NODE_ENV === "production" });
}

/** { token, email, name? } do cookie (ou null). O e-mail só serve para exibir e localizar o código: sem o token certo, nada vale. */
export async function readConfirmationCookie(): Promise<ConfirmationCookie | null> {
  return decodeConfirmationCookie((await cookies()).get(CONFIRM)?.value ?? "");
}

export async function clearConfirmationCookie() {
  (await cookies()).delete(CONFIRM);
}

/** Destino pós-login: só caminhos INTERNOS conhecidos (evita open redirect). */
export function safeBack(raw: unknown): string {
  const v = typeof raw === "string" ? raw : "";
  const ok = /^\/(minha-conta(\/[\w/-]*)?|checkout|meus-pedidos|pedido\/[0-9a-f-]{36})$/i.test(v) && !v.startsWith("//");
  return ok ? v : customerAccount.paths.home;
}
