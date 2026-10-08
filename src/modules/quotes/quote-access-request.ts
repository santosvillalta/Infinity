/**
 * SEC-01B — acesso de QUEM ESTÁ PEDINDO, montado no servidor a partir dos cookies httpOnly e da sessão da conta.
 * Nada vem do formulário: a sessão de consulta por e-mail é resolvida no banco (revogável, com prazo); a permissão por
 * orçamento do SEC-01 segue aceita só por compatibilidade (até expirar); a conta vale só com e-mail comprovado.
 */
import { cookies } from "next/headers";
import { currentCustomer } from "@/lib/customer-session";
import { resolveQuoteViewerSession } from "@/modules/customers/customer-auth.service";
import { QUOTES_COOKIE, QUOTE_VIEWER_COOKIE, type QuoteAccess } from "./quote-access";

export async function quoteAccessFromRequest(): Promise<QuoteAccess & { viaViewer: boolean; viaAccount: boolean }> {
  const jar = await cookies();
  const [viewerEmail, me] = await Promise.all([resolveQuoteViewerSession(jar.get(QUOTE_VIEWER_COOKIE)?.value), currentCustomer().catch(() => null)]);
  return { viewerEmail, customerEmail: me?.email ?? null, grantCookie: jar.get(QUOTES_COOKIE)?.value ?? null, viaViewer: !!viewerEmail, viaAccount: !!me };
}
