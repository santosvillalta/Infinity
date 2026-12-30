import type { SharedCartStatus } from "@/modules/shared-cart/shared-cart.service";

const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** Aviso do cartão de um link que vale e tem produto que não pode ser comprado agora. */
export const unavailableText = (n: number) => (n === 0 ? null : n === 1 ? "1 produto indisponível agora" : `${n} produtos indisponíveis agora`);

/** Textos da situação aprovados pelo dono (29/12). */
export function situation(c: { status: SharedCartStatus; expiresAt: Date }) {
  if (c.status === "disabled") return { label: "Desligado", tone: "neutral" as const };
  if (c.status === "expired") return { label: "Vencido", tone: "neutral" as const };
  return { label: `Vale até ${day.format(c.expiresAt)}`, tone: "success" as const };
}
