import path from "node:path";
import { photoVariants } from "@config/photo-variants";
export { localProductPhotoRel, safeOriginalRel } from "./photo-url";

/**
 * Regras de CAMINHO da rota pública `/fotos/<largura>/<caminho>` (Arq 42b). Puras e sem disco: a rota lê arquivos pelo caminho que o visitante
 * escreve, então tudo aqui é recusa por padrão. As regras do caminho em si (`safeOriginalRel`, `localProductPhotoRel`) ficam em `photo-url.ts`, sem `node:*`,
 * porque também rodam no navegador (`photo-srcset.ts`).
 */
export const ORIGINAL_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

/** Largura pedida: só inteiros da lista fixa (texto exato, sem `+`, espaço, zero à esquerda ou decimal). */
/** Versão pedida na URL: só a atual (`photoVariants.version`); qualquer outra é 404. */
export function isCurrentVersion(raw: string): boolean { return raw === photoVariants.version; }

/** Tamanho pedido na URL: uma largura da lista OU o texto exato `og` (imagem de compartilhamento 1200×630 JPEG, Arq 50). Qualquer outra coisa = null (404). */
export type VariantSpec = number | typeof photoVariants.share.token;
export function parseVariant(raw: string): VariantSpec | null {
  return raw === photoVariants.share.token ? photoVariants.share.token : parseWidth(raw);
}

export function parseWidth(raw: string): number | null {
  if (!/^[1-9][0-9]{2,4}$/.test(raw)) return null;
  const w = Number(raw);
  return (photoVariants.widths as readonly number[]).includes(w) ? w : null;
}

/** Caminho absoluto do original e do arquivo de cache; null se (depois de resolvido) sair da pasta de uploads. */
export function originalAndCachePaths(root: string, rel: string, spec: VariantSpec): { original: string; cache: string } | null {
  const original = path.resolve(root, rel);
  const cacheRoot = path.resolve(root, photoVariants.cacheDir);
  const cache = path.resolve(cacheRoot, photoVariants.version, String(spec), `${rel}${spec === photoVariants.share.token ? ".jpg" : ".webp"}`);   // o nome inclui a extensão do original: a.png e a.jpg não colidem; `og` = JPEG de compartilhamento
  if (!original.startsWith(root + path.sep) || !cache.startsWith(cacheRoot + path.sep)) return null;
  if (original.startsWith(cacheRoot + path.sep)) return null;                    // nunca ler "original" de dentro da pasta de variantes
  return { original, cache };
}

export function originalContentType(rel: string): string { return ORIGINAL_TYPES[path.extname(rel).toLowerCase()] ?? "application/octet-stream"; }
