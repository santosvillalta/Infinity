/**
 * Regras PURAS de caminho/URL das fotos de produto (sem `node:*`, sem disco): servem ao servidor (rota `/fotos`, `paths.ts`) e também aos
 * componentes do navegador (`photo-srcset.ts`), por isso este arquivo não pode importar nada do Node. Recusa por padrão: só entra
 * `products/<pasta>/<arquivo>.<png|jpg|jpeg|webp>` (ou `partners/…`, a logo do parceiro — Arq 51 PR 2) feito de letras, números, `.`, `-` e `_` (nunca começando com `.` ou `_`, o que também deixa a
 * pasta de variantes `_variantes` fora de alcance: não existe variante de variante).
 */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EXT = /\.(png|jpe?g|webp)$/i;

/** Pastas de primeiro nível com variante leve: fotos de produto e logos de parceiro (o formato do envio de cada uma). Nenhuma outra. */
export const PHOTO_FOLDERS = ["products", "partners"] as const;

/** Segmentos do caminho (já decodificados pelo Next) → caminho relativo seguro, ou null. */
export function safeOriginalRel(parts: string[]): string | null {
  if (parts.length !== 3 || !(PHOTO_FOLDERS as readonly string[]).includes(parts[0])) return null;   // <pasta>/<id>/<arquivo>: o formato do upload
  for (const p of parts) {
    if (p.length === 0 || p.length > 200 || !SEGMENT.test(p) || p.includes("..")) return null;   // barra invertida, "%2e%2e" decodificado, ":", NUL, espaço, "_variantes"… caem aqui
  }
  if (!EXT.test(parts[2])) return null;
  return parts.join("/");
}

/** URL ORIGINAL de foto de produto no armazenamento local (`/uploads/products/<produtoId>/<arquivo>`) → `products/<produtoId>/<arquivo>`; qualquer outra coisa (CDN, S3, outra pasta) = null. */
const LOCAL_PRODUCT_PHOTO = /^\/uploads\/(products\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp))$/i;
export function localProductPhotoRel(url: string | null | undefined): string | null {
  const m = url ? LOCAL_PRODUCT_PHOTO.exec(url) : null;
  return m && safeOriginalRel(m[1].split("/")) ? m[1] : null;
}

/** O mesmo para a LOGO de parceiro (`/uploads/partners/<parceiroId>/<arquivo>` → `partners/<parceiroId>/<arquivo>`); S3/CDN = null (usa o original). */
const LOCAL_PARTNER_LOGO = /^\/uploads\/(partners\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp))$/i;
export function localPartnerLogoRel(url: string | null | undefined): string | null {
  const m = url ? LOCAL_PARTNER_LOGO.exec(url) : null;
  return m && safeOriginalRel(m[1].split("/")) ? m[1] : null;
}
