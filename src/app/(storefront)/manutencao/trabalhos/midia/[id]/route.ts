import { mediaFileResponse } from "@/lib/media-range";
import { readPublishedMedia } from "@/modules/portfolio/portfolio.public-repo";

export const dynamic = "force-dynamic";

/** Cache curto: tirar do ar some da origem na hora e do Cloudflare em até 1 hora (TRABALHOS_E_MANUTENCAO.md §4.5). */
const PUBLIC_CACHE = "public, max-age=3600";
const notFound = () => new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" } });

/** Foto, vídeo ou capa (`?v=capa`) de um trabalho PUBLICADO. Tipo do banco, `nosniff`, sandbox, Range (Safari do iPhone). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const m = await readPublishedMedia((await params).id, new URL(req.url).searchParams.get("v") === "capa" ? "poster" : "file");
  const src = m && await m.source();
  if (!m || !src) return notFound();
  return mediaFileResponse(src, { contentType: m.contentType, cacheControl: PUBLIC_CACHE, range: req.headers.get("range") });
}
