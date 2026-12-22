import { currentUser } from "@/lib/auth";
import { revalidateStore } from "@/lib/store-revalidate";
import { handleProductVideoUpload } from "@/lib/product-video-upload-route";

export const dynamic = "force-dynamic";

/**
 * Envio de UM vídeo de produto (aba Fotos do painel). FORA de `/admin/*` de propósito, como a rota das fotos e a da tela Projetos: o middleware
 * do painel copia o corpo de todo POST (teto de 10 MB) antes de qualquer checagem e entregaria o vídeo de 10–20 MB CORTADO. A sessão do servidor é
 * conferida por `currentUser()` (a mesma do middleware) e o resto das defesas, em ordem, por `handleProductVideoUpload`.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sua sessão terminou. Entre de novo e repita o envio." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const res = await handleProductVideoUpload(req, user, (await params).id);
  if (res.ok) revalidateStore();                                             // o vídeo novo aparece na loja na hora
  return res;
}
