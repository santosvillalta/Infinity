"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { currentCustomer, requireCustomer } from "@/lib/customer-session";
import { DomainError } from "@/lib/errors";
import { createReview, editMyReview, removeMyReview } from "@/modules/product-feedback/reviews.service";

export type ReviewFormState = { error?: string; field?: string; /** R-218: avaliação pelo link publicada (a tela mostra o agradecimento) */ done?: boolean };

/**
 * Avaliar / editar (PR 3 — desenho §2.1). Só com a conta; o serviço confere a prova da compra, a nota (1 a 5), o texto público, o dono e
 * os limites. Sucesso volta para "Avaliações" com a mensagem; erro fica na tela, junto ao botão, com o que a pessoa escreveu.
 */
export async function saveReviewAction(_: ReviewFormState, fd: FormData): Promise<ReviewFormState> {
  const me = await currentCustomer();
  if (!me) return { error: "Sua sessão expirou. Entre de novo — o que você escreveu continua aqui.", field: "rating" };
  const number = String(fd.get("number") ?? "");
  const slug = String(fd.get("productSlug") ?? "");
  const common = { rating: String(fd.get("rating") ?? ""), body: String(fd.get("body") ?? ""), ...(fd.get("anonymous") === "1" ? { anonymous: "1" as const } : {}) };
  try {
    if (number) await editMyReview(me.id, { number, version: String(fd.get("version") ?? ""), ...common });
    else await createReview(me.id, { productSlug: slug, createKey: String(fd.get("createKey") ?? ""), ...common });
  } catch (e) {
    if (e instanceof ZodError) return { error: "Escolha a nota de 1 a 5 estrelas (e o texto pode ter até 1.000 caracteres).", field: "rating" };
    if (e instanceof DomainError) return { error: e.code === "not_found" ? "Não encontramos este produto ou esta avaliação na sua conta." : e.message, field: e.field ?? "rating" };
    console.error("[avaliacoes] envio", (e as Error)?.name ?? "erro");
    return { error: "Não foi possível salvar agora. O que você escreveu continua aqui — tente de novo em instantes.", field: "rating" };
  }
  revalidatePath("/minha-conta/avaliacoes"); if (/^[a-z0-9-]{2,120}$/.test(slug)) revalidatePath(`/p/${slug}`);
  redirect(`/minha-conta/avaliacoes?msg=${number ? "editada" : "publicada"}`);
}

export async function removeReviewAction(fd: FormData) {
  const me = await requireCustomer("/minha-conta/avaliacoes");
  let msg = "apagada";
  try { await removeMyReview(me.id, String(fd.get("numero") ?? "")); } catch { msg = "erro"; }
  revalidatePath("/minha-conta/avaliacoes");
  redirect(`/minha-conta/avaliacoes?msg=${msg}`);
}
