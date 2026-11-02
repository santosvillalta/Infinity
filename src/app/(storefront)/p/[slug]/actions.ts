"use server";
import { ZodError } from "zod";
import { quoteOfferPrice } from "@/modules/catalog/catalog.service";
import { quoteOfferShipping } from "@/modules/shipping/shipping.service";
import { DomainError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { trustedRequestIp } from "@/lib/request-ip";

/** Preço sempre calculado no servidor; o navegador só informa oferta e quantidade. */
export async function priceForAction(offerId: string, quantity: number) {
  if (!/^[0-9a-f-]{36}$/i.test(offerId) || !Number.isInteger(quantity) || quantity <= 0 || quantity > 100000) return { ok: false as const, reason: "Quantidade inválida" };
  return quoteOfferPrice(offerId, quantity);
}

export type ShippingEstimate =
  | { ok: true; options: { id: string; name: string; priceCents: number; priceStatus: "quoted" | "free" | "not_quoted"; etaDays: number | null; estimated: boolean; note: string | null; priceLabel: string | null }[]; unavailableReason: string | null }
  | { ok: false; field: "zip" | "offer" | "limit"; message: string };

/** Cada estimativa pode chamar a transportadora: limite por IP (instância única — ver lib/rate-limit). */
const shippingLimiter = createRateLimiter({ max: 20, windowMs: 60_000 });

/** Frete estimado na página do produto. Entrada: CEP + oferta + quantidade; preço e prazo vêm do servidor. */
export async function shippingForAction(zip: string, offerId: string, quantity: number): Promise<ShippingEstimate> {
  const ip = await trustedRequestIp();   // R-33: só origem confiável; null = sem política (limite por IP pulado)
  if (ip && !shippingLimiter.hit(`frete-produto:${ip}`).allowed) return { ok: false, field: "limit", message: "Muitas consultas seguidas. Aguarde um minuto e tente de novo." };
  try {
    const r = await quoteOfferShipping(zip, offerId, quantity);
    return { ok: true, unavailableReason: r.unavailableReason,
      options: r.options.map((o) => ({ id: `${o.providerId}:${o.serviceCode}`, name: o.displayName, priceCents: o.priceCents, priceStatus: o.priceStatus, etaDays: o.etaDays, estimated: o.estimated, note: o.note ?? null, priceLabel: o.priceLabel ?? null })) };
  } catch (e) {
    if (e instanceof ZodError) {
      const zipIssue = e.issues.some((i) => /CEP/.test(i.message));
      return zipIssue ? { ok: false, field: "zip", message: "Informe um CEP com 8 dígitos." } : { ok: false, field: "offer", message: "Quantidade ou opção inválida." };
    }
    if (e instanceof DomainError) return { ok: false, field: "offer", message: e.message };
    console.error(e); return { ok: false, field: "offer", message: "Não foi possível calcular o frete agora." };
  }
}

export type AskQuestionState = { ok?: boolean; error?: string; field?: string; key?: number };

/**
 * Pergunta PÚBLICA (PR 2 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.1): só com a conta (D-4). O serviço confere
 * tudo (interruptor, produto publicado, texto público sem dado pessoal, limites, idempotência); aqui só a sessão e a resposta da tela.
 * Nunca registra o texto em log.
 */
export async function askQuestionAction(_: AskQuestionState, fd: FormData): Promise<AskQuestionState> {
  const { currentCustomer } = await import("@/lib/customer-session");
  const me = await currentCustomer();
  if (!me) return { error: "Sua sessão expirou. Entre na sua conta para perguntar — seu texto continua aqui.", field: "body" };
  try {
    const { askProductQuestion } = await import("@/modules/product-feedback/questions.service");
    await askProductQuestion(me.id, { productSlug: String(fd.get("productSlug") ?? ""), body: String(fd.get("body") ?? ""), createKey: String(fd.get("createKey") ?? "") });
    return { ok: true, key: Date.now() };
  } catch (e) {
    if (e instanceof ZodError) { const { askErrorMessage } = await import("@/modules/product-feedback/ask-errors"); return { error: askErrorMessage(e), field: "body" }; }
    if (e instanceof DomainError) return { error: e.code === "not_found" ? "Este produto não está mais à venda." : e.message, field: e.field ?? "body" };
    console.error("[perguntas] envio", (e as Error)?.name ?? "erro");
    return { error: "Não foi possível enviar agora. Sua pergunta continua aqui — tente de novo em instantes.", field: "body" };
  }
}
