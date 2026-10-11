/**
 * Sessão do CLIENTE no Next (24B.2). Cookie próprio (`infinity_conta`), independente do Auth.js do painel.
 * httpOnly, SameSite=Lax, Secure em produção, path "/". O valor é um token aleatório; o banco guarda só o hash.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { resolveCustomerSession, revokeCustomerSession, revokeQuoteViewerSession, type ConfirmationTicket, type CustomerIdentity } from "@/modules/customers/customer-auth.service";
import { ORDERS_COOKIE } from "@/modules/orders/order-access";
import { QUOTE_VIEWER_COOKIE } from "@/modules/quotes/quote-access";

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

/**
 * R-96: "Sair" num computador compartilhado — apaga também a permissão de pedidos DESTE navegador (`infinity_orders`) e encerra a
 * sessão de consulta de orçamentos (revogada no banco). Quem comprou sem conta abre o pedido de novo pelo "Meus pedidos".
 */
export async function clearBrowserAccess() {
  const jar = await cookies();
  jar.delete(ORDERS_COOKIE);
  await revokeQuoteViewerSession(jar.get(QUOTE_VIEWER_COOKIE)?.value);
  jar.delete({ name: QUOTE_VIEWER_COOKIE, path: "/orcamento" });
}

/** Token da sessão atual (para a troca de senha manter só esta sessão). */
export async function currentSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value;
}

// ---- confirmação de e-mail pendente: prende o código ao navegador que provou a senha (mesmos atributos do cookie de sessão)
const CONFIRM = customerAccount.confirmation.cookie;

export async function setConfirmationCookie(t: ConfirmationTicket) {
  const value = `${t.token}.${Buffer.from(t.email).toString("base64url")}`;
  (await cookies()).set(CONFIRM, value, { httpOnly: true, sameSite: "lax", path: "/", expires: t.expiresAt, secure: process.env.NODE_ENV === "production" });
}

/** { token, email } do cookie (ou null). O e-mail só serve para exibir e localizar o código: sem o token certo, nada vale. */
export async function readConfirmationCookie(): Promise<{ token: string; email: string } | null> {
  const v = (await cookies()).get(CONFIRM)?.value ?? "";
  const [token, enc] = v.split(".");
  if (!token || !enc) return null;
  const email = Buffer.from(enc, "base64url").toString("utf8");
  return email.includes("@") && email.length <= 254 ? { token, email } : null;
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
