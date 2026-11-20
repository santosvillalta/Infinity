import { photoVariants } from "@config/photo-variants";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { parseWidth } from "@/modules/photo-variants/paths";
import { variantService, type VariantResult } from "@/modules/photo-variants/service";

export const dynamic = "force-dynamic";

/**
 * `GET /fotos/<largura>/products/<produtoId>/<arquivo>` — versão leve (WebP) de uma foto de produto (Arq 42b; docs/03-funcionalidades/FOTOS_LEVES.md).
 * Pública e lê do disco: largura só da lista fixa, caminho só `products/<pasta>/<arquivo>.png|jpg|jpeg|webp` (ver `paths.ts`), nunca URL externa.
 *
 * Cache-Control (Cloudflare na frente): a URL é derivada do arquivo original, que tem nome único (uuid) e nunca é reescrito → a variante pronta é
 * `immutable` por 1 ano, como `/uploads`. O FALLBACK (original devolvido porque a conversão falhou/estourou o tempo) NÃO pode ficar preso 1 ano sob esta
 * URL: `max-age=60`. Erro 404 = `no-store`. Sem `Vary` (o formato não depende do navegador: sempre WebP; o `src` do HTML segue sendo o original).
 */
const IMMUTABLE = "public, max-age=31536000, immutable";
const FALLBACK = "public, max-age=60";
const COMMON = { "X-Content-Type-Options": "nosniff" } as const;

function reply(r: VariantResult): Response {
  if (r.kind === "notfound") return new Response("Not found", { status: 404, headers: { ...COMMON, "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(r.data), { headers: { ...COMMON, "Content-Type": r.contentType, "Cache-Control": r.kind === "variant" ? IMMUTABLE : FALLBACK } });
}

export async function GET(_req: Request, { params }: { params: Promise<{ w: string; path: string[] }> }) {
  const { w, path: parts = [] } = await params;
  const width = parseWidth(w);
  if (!width) return reply({ kind: "notfound" });
  const service = variantService(uploadRoot());
  return reply(photoVariants.enabled ? await service.serve(parts, width) : await service.serveOriginal(parts));
}
