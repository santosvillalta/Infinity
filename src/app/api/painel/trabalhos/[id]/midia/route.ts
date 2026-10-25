import { currentUser } from "@/lib/auth";
import { handlePortfolioUpload } from "@/lib/portfolio-upload-route";

export const dynamic = "force-dynamic";

/**
 * Envio de UMA foto ou vídeo da tela Trabalhos. FORA de `/admin/*` de propósito: o middleware do painel (runtime Node) copia o corpo de
 * todo POST com teto de 10 MB (`middlewareClientMaxBodySize` do Next) e entregaria o vídeo de 10–20 MB CORTADO — e ainda leria o corpo
 * antes de qualquer checagem (revisão do PR 1, achado 1). Aqui a sessão do servidor é conferida por `currentUser()` (a mesma do
 * middleware: desativado, revogado ou vencido = sem usuário) e o resto das defesas, em ordem, por `handlePortfolioUpload`.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sua sessão terminou. Entre de novo e repita o envio." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  return handlePortfolioUpload(req, user, (await params).id);
}
