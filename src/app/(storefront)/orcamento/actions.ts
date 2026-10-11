"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { requestPublicQuote, respondToQuote } from "@/modules/quotes/quotes.service";
import { QUOTE_VIEWER_COOKIE, quoteViewerCookieOptions } from "@/modules/quotes/quote-access";
import { quoteAccessFromRequest } from "@/modules/quotes/quote-access-request";
import { requestQuoteListCode, revokeQuoteViewerSession, verifyQuoteListCode } from "@/modules/customers/customer-auth.service";
import { trustedRequestIp } from "@/lib/request-ip";
import { CODE_LOCKED_MESSAGE } from "@/lib/customer-messages";
import { requestHasAllowedOrigin } from "@/lib/same-origin";
import { seenValuesFrom } from "@/modules/quotes/quote-response-input";

export type QuoteState = { error?: string; field?: string; quoteNumber?: string };
const BAD_ORIGIN = "Não foi possível confirmar a origem do pedido. Recarregue a página e tente de novo.";

/**
 * Pedido de orçamento da loja: itens (produto do catálogo ou descrição livre), quantidades e contato. Nenhum valor
 * monetário vem do navegador. O fluxo guiado manda tudo em `payload` (JSON); o schema do service valida de novo.
 * A mesma `idempotencyKey` é reenviada numa nova tentativa — o service devolve o orçamento já criado.
 * Revisão do trilho (A2): Origin obrigatório (CSRF) e limite por IP confiável e por e-mail (`requestPublicQuote`).
 */
export async function requestQuoteAction(_prev: QuoteState, fd: FormData): Promise<QuoteState> {
  if (!(await requestHasAllowedOrigin())) return { error: BAD_ORIGIN };
  try {
    const raw = String(fd.get("payload") ?? "");
    let payload: Record<string, unknown> = {};
    try { payload = raw.length <= 200_000 ? JSON.parse(raw) : {}; } catch { payload = {}; }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = {};
    const r = await requestPublicQuote({ ...payload, idempotencyKey: String(fd.get("idempotencyKey") || "") || undefined }, { ip: await trustedRequestIp() });
    return { quoteNumber: r.quoteNumber };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message, field: e.field };
    if (e instanceof ZodError) { const i = e.issues[0]; return { error: i?.message && !/^(Required|Invalid|Expected)/i.test(i.message) ? i.message : "Confira os dados informados.", field: i ? String(i.path[0] ?? "") : undefined }; }
    console.error(`[orcamento] falha ao registrar: ${(e as Error)?.name ?? "erro"}`); return { error: "Não foi possível enviar o pedido de orçamento." };
  }
}

// ------------------------------------------------------------------ acompanhamento SÓ pelo e-mail (SEC-01B)
export type QuoteLookupState = { ok: true } | { ok: false; error: string };
const CLOSED = "A consulta de orçamentos está temporariamente indisponível. Fale conosco pelo WhatsApp ou e-mail.";

/** Passo 1: resposta NEUTRA (não revela se há orçamentos para o e-mail). */
export async function requestQuoteListCodeAction(email: string): Promise<QuoteLookupState> {
  const r = await requestQuoteListCode({ email: String(email ?? "").slice(0, 254) }, { ip: await trustedRequestIp() });
  if (r.status === "invalid") return { ok: false, error: "Informe um e-mail válido." };
  if (r.status === "limited") return { ok: false, error: "Muitas consultas seguidas. Aguarde alguns minutos e tente de novo." };
  if (r.status === "closed") return { ok: false, error: CLOSED };
  return { ok: true };
}

/** Passo 2: código certo → sessão de consulta (no banco, revogável) neste navegador, por cookie httpOnly. */
export async function verifyQuoteListCodeAction(email: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await requestHasAllowedOrigin())) return { ok: false, error: BAD_ORIGIN };
  const r = await verifyQuoteListCode({ email: String(email ?? "").slice(0, 254), code: String(code ?? "").slice(0, 12) }, { ip: await trustedRequestIp() });
  if (!r.ok) return { ok: false, error: r.reason === "limited" ? "Muitas tentativas. Aguarde alguns minutos e tente de novo." : r.reason === "closed" ? CLOSED : r.reason === "locked" ? CODE_LOCKED_MESSAGE : "Código inválido ou expirado." };
  (await cookies()).set(QUOTE_VIEWER_COOKIE, r.token, quoteViewerCookieOptions());
  return { ok: true };
}

/** "Sair desta consulta": revoga a sessão no banco e apaga o cookie. */
export async function leaveQuoteViewerAction(): Promise<void> {
  if (!(await requestHasAllowedOrigin())) return;
  const jar = await cookies();
  await revokeQuoteViewerSession(jar.get(QUOTE_VIEWER_COOKIE)?.value);
  jar.delete({ name: QUOTE_VIEWER_COOKIE, path: "/orcamento" });
  revalidatePath("/orcamento");
}

export type RespondState = { ok?: string; error?: string; conflict?: boolean };

/**
 * Aceitar/recusar: o formulário só manda o id e a escolha. A autorização é do servidor (sessão de consulta por e-mail,
 * conta com e-mail comprovado ou permissão por orçamento do SEC-01 ainda no prazo). CSRF: Origin obrigatório e igual à origem pública (além da checagem do Next) + cookie
 * SameSite=Lax restrito a /orcamento.
 */
export async function respondQuoteAction(_prev: RespondState, fd: FormData): Promise<RespondState> {
  const accept = fd.get("accept") === "1";
  if (!(await requestHasAllowedOrigin())) return { error: BAD_ORIGIN };
  // R-102: o cliente aprova os valores que a página MOSTROU (impressão digital); sem ela (página antiga em cache), recusa
  const seen = seenValuesFrom(fd.get("seenValues"));
  if (accept && seen == null) return { error: "Esta página está desatualizada. Veja a situação atual do orçamento e aprove de novo.", conflict: true };
  try {
    const r = await respondToQuote({ quoteId: String(fd.get("quoteId") ?? "").slice(0, 40), accept, seenValues: seen }, await quoteAccessFromRequest(), { ip: await trustedRequestIp() });
    revalidatePath("/orcamento"); revalidatePath("/minha-conta/orcamentos");
    return { ok: r.status === "accepted" ? "Orçamento aprovado. A equipe da Infinity vai entrar em contato para combinar os próximos passos." : "Orçamento recusado. Se quiser outra proposta, fale com a equipe." };
  } catch (e) {
    // sem revalidar: a mensagem precisa continuar visível (ex.: outra aba já respondeu); o cliente recarrega para ver o estado
    if (e instanceof DomainError) return { error: e.code === "not_found" ? "Sua consulta expirou. Peça um novo código para continuar."
      : e.code === "conflict" ? `${e.message} Veja a situação atual do orçamento.` : e.message, conflict: e.code === "conflict" || undefined };
    console.error(`[orcamento] falha ao responder: ${(e as Error)?.name ?? "erro"}`);
    return { error: "Não foi possível registrar sua resposta. Tente de novo." };
  }
}
