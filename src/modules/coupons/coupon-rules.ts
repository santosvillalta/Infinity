/**
 * Regras da tela Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md §1). PURO (sem banco): converte o que a pessoa digitou e
 * recusa o que viraria prejuízo ou confusão. O desconto em si continua calculado SÓ por `validateCoupon` (coupons.service.ts).
 */
import { z } from "zod";
import { createHash } from "node:crypto";
import { couponsConfig as C } from "@config/coupons";
import { ValidationError } from "@/lib/errors";
import { formatBRL, fromDecimal } from "@/lib/money";

export type CouponType = "percent" | "fixed" | "free_shipping";
export type CouponDraft = {
  code: string; type: CouponType; value: number; minSubtotalCents: number;
  maxUses: number | null; maxUsesPerCustomer: number | null; startsAt: Date | null; endsAt: Date | null;
};

export const COUPON_TYPE_LABEL: Record<CouponType, string> = { percent: "Porcentagem", fixed: "Valor fixo (R$)", free_shipping: "Frete grátis" };

const text = z.union([z.string(), z.number()]).optional().nullable().transform((v) => (v == null ? "" : String(v).trim()));

/** O que chega do formulário (tudo texto). Datas no formato do campo `datetime-local`, no horário de Brasília. */
export const couponFormSchema = z.object({
  code: text, type: z.enum(["percent", "fixed", "free_shipping"], { message: "Escolha o tipo do desconto." }),
  value: text, minSubtotal: text, maxUses: text, maxUsesPerCustomer: text, startsAt: text, endsAt: text,
});

/** "AAAA-MM-DDTHH:MM" no horário de Brasília (sem horário de verão desde 2019, o mesmo do assistente de promoções) → Date */
export function spLocalToDate(local: string, field: string): Date | null {
  if (!local) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new ValidationError("Data inválida. Use o calendário do campo.", field);
  const d = new Date(`${local}:00-03:00`);
  if (Number.isNaN(d.getTime())) throw new ValidationError("Data inválida. Use o calendário do campo.", field);
  return d;
}

function wholeNumber(s: string, field: string, label: string): number | null {
  if (!s) return null;
  if (!/^\d+$/.test(s)) throw new ValidationError(`${label}: use só números inteiros (ou deixe vazio).`, field);
  const n = Number(s);
  if (n < 1 || n > C.maxUsesCeiling) throw new ValidationError(`${label}: de 1 a ${C.maxUsesCeiling.toLocaleString("pt-BR")} (ou deixe vazio para sem limite).`, field);
  return n;
}
function cents(s: string, field: string): number {
  try { return fromDecimal(s); } catch (e) { throw new ValidationError((e as Error).message, field); }
}

/** Texto do formulário → cupom, já com todas as regras conferidas. `now` decide "no futuro". */
/** `keepEndsAt` (editar): o fim que o cupom JÁ tem — se o formulário manda o mesmo minuto, ele não precisa estar no futuro (r221, B-2). */
export function parseCouponForm(raw: unknown, now = new Date(), opts: { keepEndsAt?: Date | null } = {}): CouponDraft {
  const f = couponFormSchema.parse(raw);
  const code = f.code.toUpperCase();
  if (!code) throw new ValidationError("Digite o código do cupom.", "code");
  if (/\s/.test(code)) throw new ValidationError("O código não pode ter espaços. Use só letras, números e hífen (ex.: VOLTEI10).", "code");
  if (!/^[A-Z0-9-]{3,30}$/.test(code)) throw new ValidationError("O código precisa ter de 3 a 30 caracteres: só letras sem acento, números e hífen.", "code");

  let value = 0;
  if (f.type === "percent") {
    if (!/^\d+$/.test(f.value)) throw new ValidationError(`Digite a porcentagem em número inteiro, de 1 a ${C.maxPercent}.`, "value");
    value = Number(f.value);
    if (value < 1 || value > C.maxPercent) throw new ValidationError(`A porcentagem vai de 1% a ${C.maxPercent}%.`, "value");
  } else if (f.type === "fixed") {
    if (!f.value) throw new ValidationError("Digite o valor do desconto em reais (ex.: 20,00).", "value");
    value = cents(f.value, "value");
    if (value < C.minFixedCents || value > C.maxFixedCents) throw new ValidationError(`O valor fixo vai de R$ ${(C.minFixedCents / 100).toFixed(2).replace(".", ",")} a R$ ${(C.maxFixedCents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}.`, "value");
  } else if (f.value && f.value !== "0") throw new ValidationError("Frete grátis não tem valor: deixe o campo vazio.", "value");

  const minSubtotalCents = f.minSubtotal ? cents(f.minSubtotal, "minSubtotal") : 0;
  if (minSubtotalCents < 0) throw new ValidationError("A compra mínima não pode ser negativa.", "minSubtotal");
  // "valor fixo nunca maior que o pedido": sempre sobra algo a pagar nos produtos (no checkout ainda há o Math.min e o R-181)
  if (f.type === "fixed" && minSubtotalCents <= value) throw new ValidationError("Com valor fixo, a compra mínima precisa ser MAIOR que o desconto (ex.: desconto de R$ 20,00 → compra mínima a partir de R$ 20,01).", "minSubtotal");

  const maxUses = wholeNumber(f.maxUses, "maxUses", "Limite total de usos");
  const maxUsesPerCustomer = wholeNumber(f.maxUsesPerCustomer, "maxUsesPerCustomer", "Usos por cliente");
  if (maxUses != null && maxUsesPerCustomer != null && maxUsesPerCustomer > maxUses) throw new ValidationError("Usos por cliente não pode ser maior que o limite total.", "maxUsesPerCustomer");

  const startsAt = spLocalToDate(f.startsAt, "startsAt");
  const endsAt = spLocalToDate(f.endsAt, "endsAt");
  if (startsAt && endsAt && endsAt <= startsAt) throw new ValidationError("O fim precisa ser depois do começo.", "endsAt");
  const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
  const untouched = !!endsAt && opts.keepEndsAt != null && minute(endsAt) === minute(opts.keepEndsAt);
  if (endsAt && endsAt <= now && !untouched) throw new ValidationError("O fim já passou. Escolha uma data futura (para parar o cupom agora, use Pausar).", "endsAt");
  const limit = new Date(now.getTime() + C.maxDaysAhead * 86_400_000);
  if (endsAt && endsAt > limit) throw new ValidationError("O fim está longe demais (mais de 3 anos). Confira o ano.", "endsAt");
  if (startsAt && startsAt > limit) throw new ValidationError("O começo está longe demais (mais de 3 anos). Confira o ano.", "startsAt");

  return { code, type: f.type, value, minSubtotalCents, maxUses, maxUsesPerCustomer, startsAt, endsAt };
}

/** O que foi GRAVADO, na mensagem de criar e salvar (R-222): quem criou confere tipo, valor e situação. */
export function couponSummary(c: { type: CouponType; value: number; isActive: boolean }): string {
  const what = c.type === "percent" ? `${c.value}% de desconto` : c.type === "fixed" ? `${formatBRL(c.value)} de desconto` : "frete grátis";
  return `${what}, ${c.isActive ? "ativo" : "pausado"}`;
}

/** "Foto" do cupom que a tela mostrou: o servidor recusa salvar por cima de uma mudança feita em outra aba. */
export function couponFingerprint(c: CouponDraft & { isActive: boolean }): string {
  const v = [c.code, c.type, c.value, c.minSubtotalCents, c.maxUses, c.maxUsesPerCustomer, c.startsAt?.toISOString() ?? null, c.endsAt?.toISOString() ?? null, c.isActive];
  return createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);
}

export type CouponState = "active" | "paused" | "scheduled" | "expired" | "exhausted";
export const COUPON_STATE: Record<CouponState, { label: string; tone: "success" | "neutral" | "info" | "warning" | "danger"; hint: string }> = {
  active: { label: "Ativo", tone: "success", hint: "Vale agora no carrinho." },
  scheduled: { label: "Agendado", tone: "info", hint: "Começa a valer na data de início." },
  paused: { label: "Pausado", tone: "neutral", hint: "Não vale no carrinho até você reativar." },
  expired: { label: "Vencido", tone: "warning", hint: "Passou da data de fim." },
  exhausted: { label: "Esgotado", tone: "warning", hint: "Chegou ao limite total de usos." },
};
export function couponState(c: { isActive: boolean; startsAt: Date | null; endsAt: Date | null; maxUses: number | null }, heldUses: number, now = new Date()): CouponState {
  if (!c.isActive) return "paused";
  if (c.endsAt && c.endsAt <= now) return "expired";
  if (c.maxUses != null && heldUses >= c.maxUses) return "exhausted";
  if (c.startsAt && c.startsAt > now) return "scheduled";
  return "active";
}

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export function couponDiscountLabel(c: { type: CouponType; value: number }) {
  return c.type === "percent" ? `${c.value}% nos produtos` : c.type === "fixed" ? `${brl(c.value)} nos produtos` : "Frete grátis";
}
