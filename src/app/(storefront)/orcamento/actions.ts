"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { requestQuote, respondToQuote } from "@/modules/quotes/quotes.service";
import { QUOTES_COOKIE, addQuoteGrant, quoteCookieOptions } from "@/modules/quotes/quote-access";
import { requestQuoteAccessCode, verifyQuoteAccessCode } from "@/modules/customers/customer-auth.service";
import { currentCustomer } from "@/lib/customer-session";
import { trustedRequestIp } from "@/lib/request-ip";
import { requestHasAllowedOrigin } from "@/lib/same-origin";

export type QuoteState = { error?: string; quoteNumber?: string };

/** Pedido de orçamento da loja: contato, itens e quantidades. Nenhum valor monetário. */
export async function requestQuoteAction(_prev: QuoteState, fd: FormData): Promise<QuoteState> {
  try {
    const offerId = String(fd.get("offerId") || "") || null;
    const r = await requestQuote({
      name: fd.get("name"), email: fd.get("email"), phone: fd.get("phone"), company: fd.get("company") || null,
      zip: fd.get("zip") || undefined, message: fd.get("message") || null, idempotencyKey: String(fd.get("idempotencyKey") || "") || undefined,
      items: [{ offerId, description: offerId ? null : String(fd.get("description") || ""), quantity: Number(fd.get("quantity") || 1) }],
    });
    return { quoteNumber: r.quoteNumber };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Confira os dados informados." };
    console.error(e); return { error: "Não foi possível enviar o pedido de orçamento." };
  }
}

// ------------------------------------------------------------------ acompanhamento (SEC-01)
export type QuoteLookupState = { ok: true } | { ok: false; field?: "email" | "quote"; error: string };
const CLOSED = "A consulta de orçamentos está temporariamente indisponível. Fale conosco pelo WhatsApp ou e-mail.";
const BAD_ORIGIN = "Não foi possível confirmar a origem do pedido. Recarregue a página e tente de novo.";

/** Passo 1: resposta NEUTRA (não revela se o número existe nem se o e-mail confere). */
export async function requestQuoteCodeAction(quoteNumber: string, email: string): Promise<QuoteLookupState> {
  const r = await requestQuoteAccessCode({ quoteNumber: String(quoteNumber ?? "").slice(0, 20), email: String(email ?? "").slice(0, 254) }, { ip: await trustedRequestIp() });
  if (r.status === "invalid") return { ok: false, field: r.field, error: r.field === "quote" ? "Informe o número do orçamento (só números)." : "Informe um e-mail válido." };
  if (r.status === "limited") return { ok: false, error: "Muitas consultas seguidas. Aguarde alguns minutos e tente de novo." };
  if (r.status === "closed") return { ok: false, error: CLOSED };
  return { ok: true };
}

/** Passo 2: código certo → ESTE navegador recebe a permissão assinada, com prazo, presa ao orçamento e ao destinatário. */
export async function verifyQuoteCodeAction(quoteNumber: string, email: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await requestHasAllowedOrigin())) return { ok: false, error: BAD_ORIGIN };
  const r = await verifyQuoteAccessCode({ quoteNumber: String(quoteNumber ?? "").slice(0, 20), email: String(email ?? "").slice(0, 254), code: String(code ?? "").slice(0, 12) }, { ip: await trustedRequestIp() });
  if (!r.ok) return { ok: false, error: r.reason === "limited" ? "Muitas tentativas. Aguarde alguns minutos e tente de novo." : r.reason === "closed" ? CLOSED : "Código inválido ou expirado." };
  const jar = await cookies();
  jar.set(QUOTES_COOKIE, addQuoteGrant(jar.get(QUOTES_COOKIE)?.value, r.quoteId, r.recipient), quoteCookieOptions());
  return { ok: true };
}

export type RespondState = { ok?: string; error?: string };

/**
 * Aceitar/recusar: o formulário só manda o id e a escolha. A autorização é do servidor (cookie assinado deste navegador
 * ou conta com e-mail comprovado). CSRF: Origin obrigatório e igual à origem pública (além da checagem do Next) + cookie
 * SameSite=Lax restrito a /orcamento.
 */
export async function respondQuoteAction(_prev: RespondState, fd: FormData): Promise<RespondState> {
  const accept = fd.get("accept") === "1";
  if (!(await requestHasAllowedOrigin())) return { error: BAD_ORIGIN };
  try {
    const me = await currentCustomer();
    const r = await respondToQuote({ quoteId: String(fd.get("quoteId") ?? "").slice(0, 40), accept },
      { grantCookie: (await cookies()).get(QUOTES_COOKIE)?.value ?? null, customerEmail: me?.email ?? null }, { ip: await trustedRequestIp() });
    revalidatePath("/orcamento");
    return { ok: r.status === "accepted" ? "Orçamento aceito. Vamos gerar seu pedido e entrar em contato." : "Orçamento recusado. Se mudar de ideia, fale conosco." };
  } catch (e) {
    // sem revalidar: a mensagem precisa continuar visível (ex.: outra aba já respondeu); o cliente recarrega para ver o estado
    if (e instanceof DomainError) return { error: e.code === "not_found" ? "Sua consulta expirou. Peça um novo código para continuar."
      : e.code === "conflict" ? `${e.message} Recarregue a página para ver a situação atual.` : e.message };
    console.error(`[orcamento] falha ao responder: ${(e as Error)?.name ?? "erro"}`);
    return { error: "Não foi possível registrar sua resposta. Tente de novo." };
  }
}
