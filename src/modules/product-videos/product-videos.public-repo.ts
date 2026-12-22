/**
 * VÍDEOS DE PRODUTO — leitura PÚBLICA (loja). Regra única: só vídeo de produto PUBLICADO (`publicWhere`: ativo e não excluído — a mesma da
 * página do produto) aparece e só ele tem arquivo servido; arquivar o produto tira o vídeo do ar na hora. A tela recebe endereços da rota
 * pública (`/produto-video/<id>`), nunca a chave do arquivo. Fica FORA de `productPageView`/`catalog.service` de propósito: preço, feed,
 * JSON-LD e vitrines não leem esta tabela.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import type { RangeSource } from "@/lib/media-range";
import { publicWhere } from "@/modules/products/products.public-repo";
import { mediaSource, posterRev, posterType } from "@/modules/portfolio/portfolio-files";

const ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120);

/** `rev` (só na capa): endereço novo quando a capa muda, para o cache de 1 hora não segurar a antiga. */
export const productVideoUrl = (id: string, poster = false, rev?: string) => `/produto-video/${id}${poster ? `?v=capa${rev ? `&c=${rev}` : ""}` : ""}`;
export type PublicProductVideo = { id: string; src: string; poster: string; width: number; height: number; durationMs: number; alt: string };

/** Vídeos do produto na ordem do painel; produto que não é público, slug inventado ou sem vídeo = lista vazia (nunca erro). */
export async function publicProductVideos(slug: string): Promise<PublicProductVideo[]> {
  if (!slugSchema.safeParse(slug).success) return [];
  const rows = await db.productVideo.findMany({ where: { product: { slug, ...publicWhere } }, orderBy: ORDER,
    select: { id: true, posterKey: true, width: true, height: true, durationMs: true, alt: true } });
  return rows.map((v) => ({ id: v.id, src: productVideoUrl(v.id), poster: productVideoUrl(v.id, true, posterRev(v.posterKey)), width: v.width, height: v.height, durationMs: v.durationMs, alt: v.alt }));
}

/** Arquivo para a rota PÚBLICA: só de produto publicado. Qualquer outro caso = null (404). */
export async function readPublicProductVideo(videoId: string, variant: "file" | "poster"): Promise<{ contentType: string; source: () => Promise<RangeSource | null> } | null> {
  if (!z.string().uuid().safeParse(videoId).success) return null;
  const m = await db.productVideo.findFirst({ where: { id: videoId, product: publicWhere }, select: { storageKey: true, posterKey: true } });
  if (!m) return null;
  const key = variant === "poster" ? m.posterKey : m.storageKey;
  return { contentType: variant === "poster" ? posterType(key) : "video/mp4", source: () => mediaSource(key) };
}
