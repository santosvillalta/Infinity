import { photoVariants } from "@config/photo-variants";
import { localProductPhotoRel } from "@/modules/photo-variants/photo-url";   // puro (sem node:*): este arquivo roda no navegador

/**
 * Fotos leves (Arq 42b): do URL ORIGINAL guardado no cadastro (`/uploads/products/<produtoId>/<arquivo>`) monta o endereço da variante
 * (`/fotos/<largura>/products/...`) e o `srcset`. SÓ para a EXIBIÇÃO na loja: feed do Google, JSON-LD, OG e sitemap continuam usando o original.
 * Devolve `undefined` (= usar só o original) quando o interruptor está desligado ou o URL não tem o formato do armazenamento local
 * (ex.: S3/R2, URL absoluta, outra pasta) — nesse caso nada muda.
 */
export function photoVariantUrl(url: string | null | undefined, width: number): string | undefined {
  if (!photoVariants.enabled || !url) return undefined;
  const rel = localProductPhotoRel(url);
  if (!rel || !(photoVariants.widths as readonly number[]).includes(width)) return undefined;
  return `/fotos/${photoVariants.version}/${width}/${rel}`;
}

/** `srcset` com as larguras da lista entre `min` e `max` (inclusive). */
export function photoSrcSet(url: string | null | undefined, max: number, min = 0): string | undefined {
  const parts = (photoVariants.widths as readonly number[]).filter((w) => w >= min && w <= max).map((w) => { const u = photoVariantUrl(url, w); return u ? `${u} ${w}w` : null; });
  const ok = parts.filter((p): p is string => p !== null);
  return ok.length ? ok.join(", ") : undefined;
}
