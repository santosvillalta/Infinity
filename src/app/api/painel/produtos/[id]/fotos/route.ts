import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { handleProductImageUpload } from "@/lib/product-image-upload-route";

export const dynamic = "force-dynamic";

/**
 * Envio de UMA foto de produto (aba Fotos do painel). FORA de `/admin/*` de propósito, como a rota da tela Trabalhos: o middleware
 * do painel copia o corpo de todo POST antes de qualquer checagem. A sessão do servidor é conferida por `currentUser()` (a mesma do
 * middleware: desativado, revogado ou vencido = sem usuário) e o resto das defesas, em ordem, por `handleProductImageUpload`.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sua sessão terminou. Entre de novo e repita o envio." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const res = await handleProductImageUpload(req, user, (await params).id);
  if (res.ok) revalidatePath("/", "layout");                                // a foto nova aparece na loja na hora (início e catálogo: 60 s)
  return res;
}
