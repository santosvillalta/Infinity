/**
 * O que a PRÉVIA do editor do parceiro mostra (Arq 49 — docs/03-funcionalidades/LINK_PARCEIRO.md §19). Puro: do que está digitado na tela ao que os
 * componentes da loja recebem, pelas MESMAS funções da loja (`partnerLook`, `partnerPrice`, `partnerLines`). Nenhuma conta nova aqui, nada é
 * gravado, e os produtos são inventados (nome "de exemplo", preço redondo): nunca um produto real.
 */
import { couponsConfig } from "@config/coupons";
import { partnersConfig } from "@config/partners";
import { BANNER_PRESETS, TEXT_COLORS, normalizeHex, type BannerColor } from "./partner-color";
import { PARTNER_POSITIONS, type PartnerLogo, type PartnerPositions, type PartnerTexts } from "./partner-display";
import { partnerLook, type LookFormValues, type PartnerLook } from "./partner-look";
import { partnerLines, partnerPrice, type PartnerPrice } from "./partner-price";
import { TEXT_SPECS, parseTemplate } from "./partner-text";

export const PREVIEW_PRODUCTS = [{ name: "Produto de exemplo", priceCents: 10_000 }, { name: "Outro produto de exemplo", priceCents: 24_990 }] as const;

export type PreviewInput = { name: string; percent: string; cookieDays: string; positions: PartnerPositions; look: LookFormValues; logo: PartnerLogo | null };
export type PartnerPreviewModel = {
  name: string; percent: number;
  /** o % digitado não vale: a prévia usa o último que valia, e a tela avisa */
  percentInvalid: boolean;
  positions: PartnerPositions; look: PartnerLook;
  cart: { subtotalCents: number; discountCents: number; totalCents: number; deals: (PartnerPrice | null)[] };
};

/** A cor escolhida na tela (null = a da loja). Cor livre ainda incompleta = null, só para a prévia. */
export function chosenColor(v: Pick<LookFormValues, "color" | "colorBg" | "colorFg">): BannerColor | null {
  if (v.color === "padrao") return null;
  const preset = BANNER_PRESETS.find((p) => p.id === v.color);
  if (preset) return { bg: preset.bg, fg: preset.fg };
  const bg = normalizeHex(v.colorBg);
  return bg ? { bg, fg: TEXT_COLORS[v.colorFg] } : null;
}

/** O % digitado, se o servidor o aceitaria (inteiro, de 1 ao teto); senão null. */
export function typedPercent(t: string): number | null {
  const n = /^\d{1,3}$/.test(t.trim()) ? Number(t) : NaN;
  return n >= 1 && n <= couponsConfig.maxPercent ? n : null;
}

/** Texto vazio, igual ao padrão ou com erro → null: vale o padrão da posição, como na loja. */
function previewTexts(texts: LookFormValues["texts"]): PartnerTexts {
  return Object.fromEntries(PARTNER_POSITIONS.map((pos) => {
    const t = texts[pos].trim();
    if (!t || t === TEXT_SPECS[pos].def) return [pos, null];
    try { parseTemplate(pos, t); return [pos, t]; } catch { return [pos, null]; }
  })) as PartnerTexts;
}

export function partnerPreview(input: PreviewInput, lastPercent: number, now: Date): PartnerPreviewModel {
  const typed = typedPercent(input.percent); const percent = typed ?? lastPercent;
  const days = Math.min(partnersConfig.maxCookieDays, Math.max(1, Number(input.cookieDays) || partnersConfig.defaultCookieDays));
  const until = new Date(now.getTime() + days * 86_400_000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
  const look = partnerLook({ texts: previewTexts(input.look.texts), color: chosenColor(input.look), logo: input.logo, logoOptions: input.look.logo, positions: input.positions }, until);
  const lines = PREVIEW_PRODUCTS.map((p) => p.priceCents); const subtotalCents = lines.reduce((s, v) => s + v, 0);
  const discountCents = partnerPrice(subtotalCents, percent)?.discountCents ?? 0;
  return { name: input.name.trim() || "Parceiro", percent, percentInvalid: typed == null, positions: input.positions, look,
    cart: { subtotalCents, discountCents, totalCents: subtotalCents - discountCents, deals: partnerLines(lines, { partnerDiscount: input.positions.carrinho, discountCents }) } };
}
