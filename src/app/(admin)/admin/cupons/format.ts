/** Formatação da tela Cupons (datas em São Paulo). Puro, sem banco — reaproveita o da central de promoções. */
import type { CouponFormValues } from "@/components/admin/coupon-form";
import { brl, fmtDateTime, spLocalInput } from "../promocoes/format";

export { brl, fmtDateTime };

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });

/** cupom do banco → valores do formulário (texto) */
export function couponToForm(c: { code: string; type: "percent" | "fixed" | "free_shipping"; value: number; minSubtotalCents: number; maxUses: number | null;
  maxUsesPerCustomer: number | null; startsAt: Date | null; endsAt: Date | null }): CouponFormValues {
  return { code: c.code, type: c.type, value: c.type === "percent" ? String(c.value) : c.type === "fixed" ? reais(c.value) : "",
    minSubtotal: c.minSubtotalCents ? reais(c.minSubtotalCents) : "", maxUses: c.maxUses == null ? "" : String(c.maxUses),
    maxUsesPerCustomer: c.maxUsesPerCustomer == null ? "" : String(c.maxUsesPerCustomer),
    startsAt: c.startsAt ? spLocalInput(c.startsAt) : "", endsAt: c.endsAt ? spLocalInput(c.endsAt) : "" };
}

/** "qualquer valor · 1 por cliente (só com conta) · sem limite total" */
export const limitsLabel = (c: { minSubtotalCents: number; maxUsesPerCustomer: number | null; maxUses: number | null }) => [
  c.minSubtotalCents ? `compra mínima ${brl(c.minSubtotalCents)}` : "qualquer valor",
  c.maxUsesPerCustomer ? `${c.maxUsesPerCustomer} por cliente (só com conta)` : "sem limite por cliente",
  c.maxUses ? `até ${c.maxUses} pedidos no total` : "sem limite total",
].join(" · ");
