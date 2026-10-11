import { NextResponse, type NextRequest } from "next/server";
import { env } from "@config/env";
import { customerAccount } from "@config/customer-account";
import { trustedRequestIp } from "@/lib/request-ip";
import { finishGoogleSignIn } from "@/modules/customers/customer-oauth.service";

export const dynamic = "force-dynamic";

/**
 * "Entrar com o Google" — volta do Google (docs/05-seguranca/LOGIN_GOOGLE.md §2 e §5): confere o cookie e o state (uso
 * único: o cookie é apagado em qualquer resultado), troca o code no servidor e abre a sessão do cliente (token novo, como no
 * login com senha). Falha → /entrar com a mensagem neutra. Chave desligada → 404.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const r = await finishGoogleSignIn({ code: sp.get("code"), state: sp.get("state"), error: sp.get("error") },
    req.cookies.get(customerAccount.google.stateCookie)?.value, { ip: await trustedRequestIp() });
  if (!r.ok && r.reason === "disabled") return new NextResponse(null, { status: 404 });
  const res = NextResponse.redirect(new URL(r.ok ? r.back : "/entrar?google=erro", env.NEXT_PUBLIC_SITE_URL), 303);
  res.cookies.delete({ name: customerAccount.google.stateCookie, path: "/entrar/google" });
  if (r.ok) {
    res.cookies.set(customerAccount.session.cookie, r.session.token, { httpOnly: true, sameSite: "lax", path: "/", expires: r.session.expiresAt, secure: process.env.NODE_ENV === "production" });
    res.cookies.delete(customerAccount.confirmation.cookie);   // confirmação de cadastro pendente neste navegador deixa de importar
  }
  return res;
}
