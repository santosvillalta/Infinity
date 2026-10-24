import { currentUser } from "@/lib/auth";
import { handlePortfolioUpload } from "@/lib/portfolio-upload-route";

export const dynamic = "force-dynamic";

/** Envio de UMA foto ou vídeo da tela Trabalhos (middleware: sessão + `portfolio.write`; as defesas estão em `handlePortfolioUpload`). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sua sessão terminou. Entre de novo e repita o envio." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  return handlePortfolioUpload(req, user, (await params).id);
}
