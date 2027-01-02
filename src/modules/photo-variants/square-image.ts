import { photoVariants } from "@config/photo-variants";
import { localProductPhotoRel } from "./photo-url";

/**
 * Foto QUADRADA do produto para o Google (Arq 43; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md): do URL ORIGINAL guardado no cadastro monta o endereço do JPEG 1200×1200
 * (`/fotos/<versão>/sq/products/…`) que vai em PRIMEIRO na lista de imagens do JSON-LD e do mapa do site. O endereço vem do nome do arquivo original (único, nunca reescrito):
 * trocar a foto principal troca o endereço. Devolve `undefined` (= só as originais, como antes) quando o interruptor está desligado ou a foto não está no armazenamento local
 * (CDN/S3, outra pasta, logo de parceiro). Nada aqui lê disco. Fora do escopo: feed do Google Shopping, og:image e prévia do WhatsApp (continuam como estão).
 */
export const SQUARE_WIDTH = photoVariants.square.size;
export const SQUARE_HEIGHT = photoVariants.square.size;
export const SQUARE_TYPE = photoVariants.square.type;

export function squareImageUrl(url: string | null | undefined): string | undefined {
  if (!photoVariants.enabled || !photoVariants.square.enabled) return undefined;
  const rel = localProductPhotoRel(url);
  return rel ? `/fotos/${photoVariants.version}/${photoVariants.square.token}/${rel}` : undefined;
}
