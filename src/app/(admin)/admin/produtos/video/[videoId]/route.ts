import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { mediaFileResponse } from "@/lib/media-range";
import { privateNotFound } from "@/lib/private-file-response";
import { ForbiddenError } from "@/modules/auth/rbac";
import { readVideoForAdmin } from "@/modules/product-videos/product-videos.service";

export const dynamic = "force-dynamic";

/** Vídeo/capa de um produto no PAINEL (produto em rascunho também) — só `products.write`; tipo decidido no servidor, `nosniff`, sandbox, sem cache. `?v=capa` = capa. */
export async function GET(req: Request, { params }: { params: Promise<{ videoId: string }> }) {
  const user = await currentUser();
  if (!user) return privateNotFound();
  try {
    const m = await readVideoForAdmin(user, (await params).videoId, new URL(req.url).searchParams.get("v") === "capa" ? "poster" : "file");
    const src = await m.source();
    if (!src) return privateNotFound();
    return mediaFileResponse(src, { contentType: m.contentType, cacheControl: "private, no-store, max-age=0", range: req.headers.get("range") });
  } catch (e) {
    if (e instanceof DomainError || e instanceof ForbiddenError) return privateNotFound();
    throw e;
  }
}
