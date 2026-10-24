import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { mediaFileResponse } from "@/lib/media-range";
import { privateNotFound } from "@/lib/private-file-response";
import { ForbiddenError } from "@/modules/auth/rbac";
import { readMediaForAdmin } from "@/modules/portfolio/portfolio.service";

export const dynamic = "force-dynamic";

/** Foto/vídeo/capa de um trabalho no PAINEL (rascunho também) — só `portfolio.write`; tipo do banco, `nosniff`, sandbox, sem cache. `?v=capa` = capa do vídeo. */
export async function GET(req: Request, { params }: { params: Promise<{ mediaId: string }> }) {
  const user = await currentUser();
  if (!user) return privateNotFound();
  try {
    const m = await readMediaForAdmin(user, (await params).mediaId, new URL(req.url).searchParams.get("v") === "capa" ? "poster" : "file");
    const src = await m.source();
    if (!src) return privateNotFound();
    return mediaFileResponse(src, { contentType: m.contentType, cacheControl: "private, no-store, max-age=0", range: req.headers.get("range") });
  } catch (e) {
    if (e instanceof DomainError || e instanceof ForbiddenError) return privateNotFound();
    throw e;
  }
}
