import { currentUser } from "@/lib/auth";
import { handlePortfolioPosterUpload } from "@/lib/portfolio-upload-route";

export const dynamic = "force-dynamic";

/**
 * "Trocar capa" de UM vídeo da tela Trabalhos (TRABALHOS_E_MANUTENCAO.md §12). Fora de `/admin/*` pelo mesmo motivo do envio
 * (`../route.ts`): sessão conferida por `currentUser()`; o resto das defesas, em ordem, por `handlePortfolioPosterUpload`.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; mediaId: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sua sessão terminou. Entre de novo e repita o envio." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const { id, mediaId } = await params;
  return handlePortfolioPosterUpload(req, user, id, mediaId);
}
