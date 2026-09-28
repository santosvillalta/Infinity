"use server";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { requestQuote, respondToQuote } from "@/modules/quotes/quotes.service";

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

export async function respondQuoteAction(fd: FormData) {
  const numero = String(fd.get("numero")); const email = String(fd.get("email"));
  try { await respondToQuote({ quoteNumber: numero, email, accept: fd.get("accept") === "1" }); }
  catch { /* a página mostra o estado atual */ }
  revalidatePath("/orcamento");
}
