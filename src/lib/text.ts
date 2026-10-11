/**
 * Texto editável pelo painel exibido ao público (Etapa 23B).
 * - Marcadores de pendência ([CONFIGURAR_…], [CONFIRMAR…], [TITULO_INCOMPLETO]) nunca chegam ao cliente.
 * - Conteúdo vira parágrafos de TEXTO: o React escapa tudo, então nenhum HTML/script editado no painel executa.
 */
const PLACEHOLDER = /\[(CONFIGURAR|CONFIRMAR|TITULO_INCOMPLETO)[^\]]*\]/;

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

/** Caractere de controle (NUL, quebras, ESC…): nome digitado não pode ter (R-104, revisão do PR #46 — o banco recusa NUL). */
const CONTROL = new RegExp("[\u0000-\u001f\u007f]");
export function hasControlChars(v: string): boolean {
  return CONTROL.test(v);
}
