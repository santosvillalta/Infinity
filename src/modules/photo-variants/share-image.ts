import { photoVariants } from "@config/photo-variants";
import { localProductPhotoRel } from "./photo-url";

/**
 * Imagem de COMPARTILHAMENTO do produto (Arq 50; docs/03-funcionalidades/FOTO_NO_COMPARTILHAMENTO.md): do URL ORIGINAL guardado no cadastro monta o endereço do JPEG leve
 * 1200×630 (`/fotos/<versão>/og/products/…`) que vai em `og:image`/`twitter:image` — o WhatsApp ignora o PNG original de ~2 MB. SÓ para a prévia: o feed do Google continua no
 * original (o JSON-LD e o mapa do site levam a foto quadrada `square-image.ts`, Arq 43). Devolve `undefined` (= ficar com o original, como antes) quando o interruptor está desligado ou a foto não está no
 * armazenamento local (URL de CDN/S3, outra pasta).
 */
export const SHARE_WIDTH = photoVariants.share.width;
export const SHARE_HEIGHT = photoVariants.share.height;
export const SHARE_TYPE = photoVariants.share.type;   // o MESMO valor que a rota manda no Content-Type (r249 B8)

export function shareImageUrl(url: string | null | undefined): string | undefined {
  if (!photoVariants.enabled) return undefined;
  const rel = localProductPhotoRel(url);
  return rel ? `/fotos/${photoVariants.version}/${photoVariants.share.token}/${rel}` : undefined;
}
