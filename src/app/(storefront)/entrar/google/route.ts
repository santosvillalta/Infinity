import { NextResponse, type NextRequest } from "next/server";
import { env } from "@config/env";
import { customerAccount } from "@config/customer-account";
import { trustedRequestIp } from "@/lib/request-ip";
import { startGoogleSignIn } from "@/modules/customers/customer-oauth.service";

export const dynamic = "force-dynamic";

/**
 * "Entrar com o Google" — início (docs/05-seguranca/LOGIN_GOOGLE.md §2): cookie assinado do state/nonce/PKCE (só nas rotas
 * do login com o Google, httpOnly, SameSite=Lax, minutos) e redirecionamento ao Google. Chave desligada → 404.
 */
export async function GET(req: NextRequest) {
  const r = await startGoogleSignIn(req.nextUrl.searchParams.get("voltar"), { ip: await trustedRequestIp() });
  if (!r.ok && r.reason === "disabled") return new NextResponse(null, { status: 404 });
  if (!r.ok) return NextResponse.redirect(new URL("/entrar?google=erro", env.NEXT_PUBLIC_SITE_URL), 303);
  const res = NextResponse.redirect(r.url, 303);
  res.cookies.set(customerAccount.google.stateCookie, r.cookie.value, { httpOnly: true, sameSite: "lax", path: "/entrar/google", expires: r.cookie.expires, secure: process.env.NODE_ENV === "production" });
  return res;
}
