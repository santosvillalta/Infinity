import { currentUser } from "@/lib/auth";
import { revalidateStore } from "@/lib/store-revalidate";
import { handlePartnerLogoUpload } from "@/lib/partner-logo-upload-route";

export const dynamic = "force-dynamic";

/**
 * Envio da LOGO de um parceiro (Painel › Parceiros › editar). FORA de `/admin/*` de propósito, como a foto de produto: o middleware do painel
 * copia o corpo de todo POST antes de qualquer checagem. Sessão por `currentUser()`; o resto das defesas, em ordem, em `handlePartnerLogoUpload`.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sua sessão terminou. Entre de novo e repita o envio." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const res = await handlePartnerLogoUpload(req, user, (await params).id);
  if (res.ok) revalidateStore();                                             // a faixa de quem tem o link já mostra a logo nova
  return res;
}
