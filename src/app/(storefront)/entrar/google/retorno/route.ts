import { NextResponse, type NextRequest } from "next/server";
import { env } from "@config/env";
import { customerAccount } from "@config/customer-account";
import { trustedRequestIp } from "@/lib/request-ip";
import { sealGoogleCodeTicket } from "@/modules/customers/customer-auth.service";
import { finishGoogleSignIn } from "@/modules/customers/customer-oauth.service";

export const dynamic = "force-dynamic";

const G = customerAccount.google;

/**
 * "Entrar com o Google" — volta do Google (docs/05-seguranca/LOGIN_GOOGLE.md §2 e §5): confere o cookie e o state (uso
 * único: o cookie é apagado em qualquer resultado), troca o code no servidor e abre a sessão do cliente (token novo, como no
 * login com senha). Falha → /entrar com a mensagem neutra. Chave desligada → 404.
 * M-1 (§10): conta existente fora do Gmail → nenhuma sessão; o comprovante do código vai para um cookie httpOnly só das rotas do
 * Google (ASSINADO: forjado não vale) e a pessoa segue para a tela do código.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const r = await finishGoogleSignIn({ code: sp.get("code"), state: sp.get("state"), error: sp.get("error") },
    req.cookies.get(G.stateCookie)?.value, { ip: await trustedRequestIp() });
  if (!r.ok && r.reason === "disabled") return new NextResponse(null, { status: 404 });
  const to = r.ok ? r.back : r.reason === "code" ? `${G.codePath}?voltar=${encodeURIComponent(r.back)}` : "/entrar?google=erro";
  const res = NextResponse.redirect(new URL(to, env.NEXT_PUBLIC_SITE_URL), 303);
  res.cookies.delete({ name: G.stateCookie, path: "/entrar/google" });
  if (r.ok) {
    res.cookies.set(customerAccount.session.cookie, r.session.token, { httpOnly: true, sameSite: "lax", path: "/", expires: r.session.expiresAt, secure: process.env.NODE_ENV === "production" });
    res.cookies.delete(customerAccount.confirmation.cookie);   // confirmação de cadastro pendente neste navegador deixa de importar
  } else if (r.reason === "code") {
    res.cookies.set(G.codeCookie, sealGoogleCodeTicket(r.ticket), { httpOnly: true, sameSite: "lax", path: "/entrar/google", expires: r.ticket.expiresAt, secure: process.env.NODE_ENV === "production" });
  }
  return res;
}
