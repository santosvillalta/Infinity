import path from "node:path";
import { photoVariants } from "@config/photo-variants";

/**
 * Regras de CAMINHO da rota pública `/fotos/<largura>/<caminho>` (Arq 42b). Puras e sem disco: a rota lê arquivos pelo caminho que o visitante
 * escreve, então tudo aqui é recusa por padrão. Só entra caminho `products/<pasta>/<arquivo>.<png|jpg|jpeg|webp>` feito de letras, números,
 * `.`, `-` e `_` (nunca começando com `.` ou `_`, o que também deixa a pasta de variantes `_variantes` fora de alcance: não existe variante de variante).
 */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EXT = /\.(png|jpe?g|webp)$/i;
export const ORIGINAL_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

/** Largura pedida: só inteiros da lista fixa (texto exato, sem `+`, espaço, zero à esquerda ou decimal). */
/** Versão pedida na URL: só a atual (`photoVariants.version`); qualquer outra é 404. */
export function isCurrentVersion(raw: string): boolean { return raw === photoVariants.version; }

export function parseWidth(raw: string): number | null {
  if (!/^[1-9][0-9]{2,4}$/.test(raw)) return null;
  const w = Number(raw);
  return (photoVariants.widths as readonly number[]).includes(w) ? w : null;
}

/** Segmentos do caminho (já decodificados pelo Next) → caminho relativo seguro, ou null. */
export function safeOriginalRel(parts: string[]): string | null {
  if (parts.length !== 3 || parts[0] !== "products") return null;                // products/<produtoId>/<arquivo>: o formato do upload
  for (const p of parts) {
    if (p.length === 0 || p.length > 200 || !SEGMENT.test(p) || p.includes("..")) return null;   // barra invertida, "%2e%2e" decodificado, ":", NUL, espaço, "_variantes"… caem aqui
  }
  if (!EXT.test(parts[2])) return null;
  return parts.join("/");
}

/** Caminho absoluto do original e do arquivo de cache; null se (depois de resolvido) sair da pasta de uploads. */
export function originalAndCachePaths(root: string, rel: string, width: number): { original: string; cache: string } | null {
  const original = path.resolve(root, rel);
  const cacheRoot = path.resolve(root, photoVariants.cacheDir);
  const cache = path.resolve(cacheRoot, photoVariants.version, String(width), `${rel}.webp`);           // o nome inclui a extensão do original: a.png e a.jpg não colidem
  if (!original.startsWith(root + path.sep) || !cache.startsWith(cacheRoot + path.sep)) return null;
  if (original.startsWith(cacheRoot + path.sep)) return null;                    // nunca ler "original" de dentro da pasta de variantes
  return { original, cache };
}

export function originalContentType(rel: string): string { return ORIGINAL_TYPES[path.extname(rel).toLowerCase()] ?? "application/octet-stream"; }
