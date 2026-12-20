import { photoVariants } from "@config/photo-variants";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { isCurrentVersion, parseVariant } from "@/modules/photo-variants/paths";
import { variantService, type VariantResult } from "@/modules/photo-variants/service";

export const dynamic = "force-dynamic";

/**
 * `GET /fotos/<versão>/<largura>/products/<produtoId>/<arquivo>` (ex.: `/fotos/v1/480/products/…`) — versão leve (WebP) de uma foto de produto (Arq 42b; docs/03-funcionalidades/FOTOS_LEVES.md).
 * `/fotos/<versão>/og/products/…` (Arq 50) = JPEG 1200×630 ≤ 300 KB para a prévia de compartilhamento (WhatsApp etc.): docs/03-funcionalidades/FOTO_NO_COMPARTILHAMENTO.md.
 * Pública e lê do disco: largura só da lista fixa, caminho só `products/<pasta>/<arquivo>.png|jpg|jpeg|webp` (ver `paths.ts`), nunca URL externa.
 *
 * Cache-Control (Cloudflare na frente): a URL é derivada do arquivo original, que tem nome único (uuid) e nunca é reescrito → a variante pronta é
 * `immutable` por 1 ano, como `/uploads`. O FALLBACK (original devolvido porque a conversão falhou/estourou o tempo) NÃO pode ficar preso 1 ano sob esta
 * URL: `max-age=60`. Erro 404 = `no-store`. A versão (`v1`) está no caminho para poder trocar as variantes (qualidade, larguras, sharp) sem esperar 1 ano: subir `photoVariants.version` gera URLs novas (não use query string: o robots bloqueia `/*?*`). Sem `Vary` (o formato depende só da URL, nunca do navegador: WebP nas larguras, JPEG no `og`; o `src` do HTML segue sendo o original).
 * `Content-Length` sempre (r249 M1): robôs de prévia decidem pelo tamanho (WhatsApp ~300 KB) e o `curl -sI` do roteiro confere o peso; o HEAD responde os mesmos cabeçalhos sem corpo.
 */
const IMMUTABLE = "public, max-age=31536000, immutable";
const FALLBACK = "public, max-age=60";
const COMMON = { "X-Content-Type-Options": "nosniff" } as const;

function reply(r: VariantResult): Response {
  if (r.kind === "notfound") return new Response("Not found", { status: 404, headers: { ...COMMON, "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(r.data), { headers: { ...COMMON, "Content-Type": r.contentType, "Content-Length": String(r.data.length), "Cache-Control": r.kind === "variant" ? IMMUTABLE : FALLBACK } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ v: string; w: string; path: string[] }> }) {
  const { v, w, path: parts = [] } = await params;
  const spec = parseVariant(w);
  if (!isCurrentVersion(v) || !spec) return reply({ kind: "notfound" });
  const service = variantService(uploadRoot());
  return reply(photoVariants.enabled ? await service.serve(parts, spec) : await service.serveOriginal(parts));
}

/** HEAD: os mesmos status e cabeçalhos do GET (inclusive `Content-Length`), sem corpo. Gera/lê a variante como o GET (mesma fila e cache). */
export async function HEAD(req: Request, ctx: { params: Promise<{ v: string; w: string; path: string[] }> }) {
  const r = await GET(req, ctx);
  return new Response(null, { status: r.status, headers: r.headers });
}
