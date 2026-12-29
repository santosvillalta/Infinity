import type { SharedCartStatus } from "@/modules/shared-cart/shared-cart.service";

const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** Textos da situação aprovados pelo dono (29/12). */
export function situation(c: { status: SharedCartStatus; expiresAt: Date }) {
  if (c.status === "disabled") return { label: "Desligado", tone: "neutral" as const };
  if (c.status === "expired") return { label: "Vencido", tone: "neutral" as const };
  return { label: `Vale até ${day.format(c.expiresAt)}`, tone: "success" as const };
}
