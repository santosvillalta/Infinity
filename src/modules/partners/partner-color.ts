/**
 * Cor da faixa do parceiro (Arq 51, PR 2 — docs/03-funcionalidades/LINK_PARCEIRO.md §14). Puro (sem banco, sem React): roda no servidor, que
 * RECUSA salvar cor ilegível, e no navegador, que avisa ao vivo. Contraste pela fórmula da WCAG 2.1 (luminância relativa do sRGB).
 */

/** AA para texto normal (WCAG 2.1, 1.4.3). A faixa usa texto de 14 px: não vale o 3:1 de texto grande. */
export const MIN_CONTRAST = 4.5;

/** Cor do texto da faixa: clara ou escura (as duas da loja). Nada de terceira cor livre: o contraste fica previsível. */
export const TEXT_COLORS = { claro: "#ffffff", escuro: "#16181d" } as const;
export type TextTone = keyof typeof TEXT_COLORS;

/** Cores da marca prontas para escolher (todas passam no AA com o texto indicado — há teste). */
export const BANNER_PRESETS = [
  { id: "grafite", label: "Grafite", bg: "#16181d", fg: TEXT_COLORS.claro },
  { id: "azul", label: "Azul RGB", bg: "#2559e6", fg: TEXT_COLORS.claro },
  { id: "verde", label: "Verde", bg: "#0f7a4f", fg: TEXT_COLORS.claro },
  { id: "verde-vivo", label: "Verde RGB", bg: "#1fe07a", fg: TEXT_COLORS.escuro },
  { id: "vermelho", label: "Vermelho RGB", bg: "#ff3355", fg: TEXT_COLORS.escuro },
] as const;
export type BannerPresetId = (typeof BANNER_PRESETS)[number]["id"];

export const HEX = /^#[0-9a-f]{6}$/;
export type BannerColor = { bg: string; fg: string };

const channel = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** Luminância relativa de `#rrggbb` (0 = preto, 1 = branco). */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
/** Razão de contraste entre duas cores `#rrggbb` (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `#RGB`, `#rrggbb`, com ou sem `#`, maiúsculas → `#rrggbb`; qualquer outra coisa → null. */
export function normalizeHex(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/.test(s)) return `#${s.split("").map((c) => c + c).join("")}`;
  return /^[0-9a-f]{6}$/.test(s) ? `#${s}` : null;
}

/** Contraste arredondado para baixo, com vírgula (4,49 nunca vira "4,5"). */
export const contrastLabel = (r: number) => (Math.floor(r * 100) / 100).toFixed(2).replace(".", ",");

/** A cor é legível? `ok` decide o salvar; `ratio` vai para o aviso da tela. */
export function checkContrast(c: BannerColor): { ok: boolean; ratio: number } {
  const ratio = contrastRatio(c.bg, c.fg);
  return { ok: ratio >= MIN_CONTRAST, ratio };
}

/** A cor salva é uma das prontas? (para a tela reabrir com a escolha certa) */
export function presetOf(c: BannerColor | null): BannerPresetId | null {
  return c ? BANNER_PRESETS.find((p) => p.bg === c.bg && p.fg === c.fg)?.id ?? null : null;
}
