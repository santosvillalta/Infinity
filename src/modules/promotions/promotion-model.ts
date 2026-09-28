/**
 * PROMOÇÕES — regras PURAS (Etapa 26A.4). Sem banco: estado derivado, preço promocional (mesma conta do resolvedor de
 * preço), limite de desconto pela margem, validação da janela e recomendação de desempenho. Testado em
 * `__tests__/promotion-model.test.ts`.
 */
import { percentOf } from "@/lib/money";
import { promotionLimits as L, type PromotionStatus } from "@config/promotions";

export type PromoCore = { type: "percent" | "fixed"; value: number; startsAt: Date; endsAt: Date | null; isActive: boolean; publishedAt: Date | null };

/** Estado derivado — não existe coluna de estado. Rascunho nunca vale para o cliente. */
export function statusOf(p: PromoCore, now: Date): PromotionStatus {
  if (!p.publishedAt) return "draft";
  if (p.endsAt && p.endsAt <= now) return "ended";
  if (!p.isActive) return "paused";
  return p.startsAt > now ? "scheduled" : "active";
}

/** Preço promocional de UMA unidade de venda — mesma fórmula de `resolveUnitPrice` (sobre o REGULAR, nunca acumulada). */
export function promoUnitPrice(regularCents: number, type: "percent" | "fixed", value: number) {
  return type === "percent" ? regularCents - percentOf(regularCents, value) : Math.max(0, regularCents - value);
}
export const discountRatio = (regular: number, price: number) => (regular > 0 ? (regular - price) / regular : 0);

/**
 * Maior desconto (%) que mantém a margem ≥ mínima. margem(preço) = (preço − custo − imposto% × preço − taxa% × preço) / preço.
 * Resolve preço mínimo: preço × (1 − imposto − taxa − margemMín) ≥ custo. Sem custo → null (margem desconhecida).
 */
export function maxPercentForMargin(regularCents: number, costCents: number | null, taxRate: number, feeRate: number, minMargin: number): number | null {
  if (costCents == null || regularCents <= 0) return null;
  const k = 1 - taxRate - feeRate - minMargin;
  if (k <= 0) return 0;
  const minPrice = costCents / k;
  if (minPrice >= regularCents) return 0;
  return Math.floor(((regularCents - minPrice) / regularCents) * 100);
}

export type WindowIssue = { field: string; message: string };
/** Regras de janela e valor (o banco repete as principais em CHECK). */
export function validateWindow(i: { type: "percent" | "fixed"; value: number; startsAt: Date; endsAt?: Date | null }, now: Date, publishing: boolean): WindowIssue[] {
  const out: WindowIssue[] = [];
  if (!Number.isInteger(i.value) || i.value <= 0) out.push({ field: "value", message: "O desconto precisa ser maior que zero." });
  if (i.type === "percent" && (i.value < L.percentMin || i.value > L.percentMax)) out.push({ field: "value", message: `Desconto percentual entre ${L.percentMin}% e ${L.percentMax}%.` });
  if (i.endsAt && i.endsAt <= i.startsAt) out.push({ field: "endsAt", message: "O fim precisa ser depois do início." });
  if (i.endsAt && (i.endsAt.getTime() - i.startsAt.getTime()) / 86_400_000 > L.maxDurationDays) out.push({ field: "endsAt", message: `Uma promoção pode durar até ${L.maxDurationDays} dias. Para mais tempo, ajuste o preço em Preços.` });
  if (!i.endsAt && publishing) out.push({ field: "endsAt", message: "Defina quando a promoção termina (promoção sem fim vira preço permanente — use Preços)." });
  if (publishing && i.endsAt && i.endsAt <= now) out.push({ field: "endsAt", message: "Essa janela já terminou." });
  return out;
}

/** Recomendação DETERMINÍSTICA sobre o desempenho (janela × base de mesma duração). Linguagem de associação, não causa. */
export type PerfInput = { days: number; viewSessions: number; baseViewSessions: number; units: number; baseUnits: number; marginRatio: number | null; minMargin: number; status: PromotionStatus };
export type Recommendation = { code: "insufficient" | "continue" | "adjust" | "stop" | "watch"; label: string; reason: string };
export function recommend(p: PerfInput): Recommendation {
  if (p.status === "draft" || p.status === "scheduled") return { code: "watch", label: "Ainda não começou", reason: "Não há período de promoção para comparar." };
  if (p.days < 3 || p.viewSessions < 30) return { code: "insufficient", label: "Dados insuficientes", reason: `Menos de 3 dias ou de 30 sessões de visita (${p.days} dia(s), ${p.viewSessions} sessão(ões)) — cedo para concluir.` };
  const lift = p.baseUnits > 0 ? (p.units - p.baseUnits) / p.baseUnits : p.units > 0 ? 1 : 0;
  const lowMargin = p.marginRatio != null && p.marginRatio < p.minMargin;
  if (p.marginRatio != null && p.marginRatio < 0) return { code: "stop", label: "Parar", reason: "A margem do período ficou negativa: a promoção está vendendo com prejuízo." };
  if (lift >= 0.2 && !lowMargin) return { code: "continue", label: "Continuar / repetir", reason: `Unidades ${Math.round(lift * 100)}% acima do período anterior de mesma duração, com margem dentro do mínimo.` };
  if (lift >= 0.2 && lowMargin) return { code: "adjust", label: "Ajustar o desconto", reason: "Vendeu mais, mas a margem ficou abaixo do mínimo — um desconto menor pode manter o volume com margem." };
  if (lift <= 0) return { code: "stop", label: "Parar ou rever", reason: "As vendas não subiram em relação ao período anterior: o desconto está custando sem trazer volume." };
  return { code: "adjust", label: "Ajustar", reason: `Aumento pequeno (${Math.round(lift * 100)}%): vale rever o desconto, o período ou a divulgação.` };
}
