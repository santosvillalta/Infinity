import { NextResponse, type NextRequest } from "next/server";
import { env } from "@config/env";
import { currentUser } from "@/lib/auth";
import { ForbiddenError } from "@/modules/auth/rbac";
import { finishMercadoLivreConnect, mercadoLivreAuth } from "@/modules/marketplace/ml-connection.service";

export const dynamic = "force-dynamic";

/**
 * Volta do "Conectar com o Mercado Livre" (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.1 e §19): exige a sessão do painel
 * que começou (sem sessão → login, e o `state` NÃO é gasto); o serviço confere o `state` de uso único, troca o `code` com o PKCE e
 * confere a conta. A tela recebe só o RESULTADO (nunca token, code ou state). Sem a chave do app no servidor → 404.
 */
export async function GET(req: NextRequest) {
  if (!mercadoLivreAuth().isConfigured()) return new NextResponse(null, { status: 404 });
  const site = env.NEXT_PUBLIC_SITE_URL;
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/admin/login", site), 303);
  const sp = req.nextUrl.searchParams;
  let result: string;
  try {
    result = (await finishMercadoLivreConnect(user, { code: sp.get("code"), state: sp.get("state"), error: sp.get("error") })).result;
  } catch (e) {
    result = e instanceof ForbiddenError ? "forbidden" : "failed";
    if (result === "failed") console.error("ml.callback.failed", (e as Error)?.name ?? "erro");
  }
  const res = NextResponse.redirect(new URL(`/admin/integracoes?ml=${encodeURIComponent(result)}`, site), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
