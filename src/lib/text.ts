/**
 * Texto editável pelo painel exibido ao público (Etapa 23B).
 * - Marcadores de pendência ([CONFIGURAR_…], [CONFIRMAR…], [TITULO_INCOMPLETO]) nunca chegam ao cliente.
 * - Conteúdo vira parágrafos de TEXTO: o React escapa tudo, então nenhum HTML/script editado no painel executa.
 */
/** Marcadores de pendência — FONTE ÚNICA (loja, facetas, publicação e a fila de revisão do painel). */
export const PLACEHOLDER_MARKERS = ["CONFIGURAR", "CONFIRMAR", "TITULO_INCOMPLETO"] as const;
const PLACEHOLDER = new RegExp(`\\[(${PLACEHOLDER_MARKERS.join("|")})[^\\]]*\\]`);

/** O primeiro marcador de pendência no texto (ex.: "[CONFIRMAR_MARCA_DH]"), ou null. Colchete comum ("[100 un]") não conta. */
export function findPlaceholder(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = PLACEHOLDER.exec(v);
  return m ? m[0] : null;
}

export function isRealText(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "" && !PLACEHOLDER.test(v);
}
export function realOrNull(v: unknown): string | null {
  return isRealText(v) ? v : null;
}
/** Converte texto (ou HTML legado) em parágrafos de texto puro. */
export function toParagraphs(v: unknown): string[] {
  if (!isRealText(v)) return [];
  const plain = v
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return plain.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

/**
 * Caractere de controle (NUL, quebras, ESC…): nome digitado não pode ter (R-104, revisão do PR #46 — o banco recusa NUL). B-6 da
 * auditoria do Google (23/10/2026): também os invisíveis e os de direção (categorias Unicode Cc e Cf: U+200B, U+202E…), que
 * deixavam um nome aparecer trocado no painel e no Atendimento.
 */
const CONTROL = /[\p{Cc}\p{Cf}]/u;
export function hasControlChars(v: string): boolean {
  return CONTROL.test(v);
}
