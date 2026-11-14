"use server";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { redirect } from "next/navigation";
import { createReviewByInvite, optOutReviewInvites } from "@/modules/product-feedback/review-invites.service";
import type { ReviewFormState } from "@/app/(storefront)/minha-conta/avaliacoes/actions";

/**
 * Avaliar pelo LINK do e-mail (R-218). Sem sessão: a prova é o token assinado (pedido + produto + validade, uso único). O produto e o pedido vêm SÓ do token;
 * do navegador vêm a nota, o texto, o nome e a chave de repetição. O serviço confere tudo de novo (moderação, limites, link gasto/vencido).
 */
export async function saveInviteReviewAction(_: ReviewFormState, fd: FormData): Promise<ReviewFormState> {
  const common = { rating: String(fd.get("rating") ?? ""), body: String(fd.get("body") ?? ""), ...(fd.get("anonymous") === "1" ? { anonymous: "1" as const } : {}) };
  try {
    await createReviewByInvite(String(fd.get("token") ?? ""), { createKey: String(fd.get("createKey") ?? ""), ...common });
  } catch (e) {
    if (e instanceof ZodError) return { error: "Escolha a nota de 1 a 5 estrelas (e o texto pode ter até 1.000 caracteres).", field: "rating" };
    if (e instanceof DomainError) return { error: e.message, field: e.field ?? "rating" };
    console.error("[avaliar-link] envio", (e as Error)?.name ?? "erro");
    return { error: "Não foi possível salvar agora. O que você escreveu continua aqui — tente de novo em instantes.", field: "rating" };
  }
  return { done: true };
}

/**
 * Confirmar o descadastro (r230 M-1): é o POST do botão da página `/avaliar/nao-quero/<token>` — o GET da página só LÊ. O token vem do formulário; só segue com o formato
 * que o link do e-mail tem (nunca monta endereço com texto livre). O serviço confere a assinatura.
 */
export async function confirmReviewOptOutAction(fd: FormData) {
  const token = String(fd.get("token") ?? "");
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(token)) redirect("/");
  await optOutReviewInvites(token);
  redirect(`/avaliar/nao-quero/${token}`);
}
