import { mediaFileResponse } from "@/lib/media-range";
import { readPublicProductVideo } from "@/modules/product-videos/product-videos.public-repo";

export const dynamic = "force-dynamic";

/** Capa: cache curto — arquivar o produto some da origem na hora e do Cloudflare em até 1 hora (mesma regra da tela Projetos). */
const POSTER_CACHE = "public, max-age=3600";
/**
 * VÍDEO: o endereço leva o id do vídeo, que é NOVO a cada envio (trocar o vídeo = outro endereço); o arquivo de um endereço nunca muda.
 * 1 dia no navegador (decisão 21/12/2026, a mesma de `/manutencao/trabalhos/midia`; vigilância V-video-cache).
 */
const VIDEO_CACHE = "public, max-age=86400";
const notFound = () => new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" } });

/** Vídeo ou capa (`?v=capa`) de um produto PUBLICADO. Tipo decidido aqui, `nosniff`, sandbox, Range (Safari do iPhone). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const poster = new URL(req.url).searchParams.get("v") === "capa";
  const m = await readPublicProductVideo((await params).id, poster ? "poster" : "file");
  const src = m && await m.source();
  if (!m || !src) return notFound();
  return mediaFileResponse(src, { contentType: m.contentType, cacheControl: poster ? POSTER_CACHE : VIDEO_CACHE, range: req.headers.get("range") });
}
