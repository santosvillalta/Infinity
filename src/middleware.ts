import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";
import { permissionForAdminPath } from "@config/admin-menu";
import { adminRouteDecision } from "@/modules/auth/admin-route-guard";
import { loadSessionUser } from "@/modules/auth/session-user";

const { auth } = NextAuth(authConfig);

/**
 * Protege /admin/* (exceto /admin/login): exige sessão e, desde a Etapa 21, a permissão da rota
 * (mapa em `config/admin-menu.ts`). É a 2ª barreira — os serviços continuam checando `requirePermission`.
 *
 * Correção 26A (RBAC): as permissões vêm do BANCO (`loadSessionUser`, a MESMA fonte do menu, das páginas e dos
 * serviços), não de um snapshot gravado no JWT no login. Antes, uma sessão emitida antes de uma permissão nova
 * (ex.: `support.*` da Etapa 26) via o item no menu e era barrada aqui por até 8 h. Por isso o runtime Node.
 */
export default auth(async (req) => {
  const { pathname } = req.nextUrl;
  const u = req.auth?.user as { id?: string; issuedAt?: number } | undefined;
  // só consulta o banco quando a rota exige permissão; desativado/sessão invalidada → null → sem permissão
  const fresh = u?.id && permissionForAdminPath(pathname) ? await loadSessionUser(u.id, u.issuedAt ?? null) : null;
  const decision = adminRouteDecision(pathname, !!req.auth, fresh);
  if (decision === "login") {
    const url = new URL("/admin/login", req.nextUrl.origin);
    url.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(url);
  }
  if (decision === "forbidden") {
    const url = new URL("/admin", req.nextUrl.origin);
    url.searchParams.set("sem-permissao", "1");
    return NextResponse.redirect(url);
  }
  // rota atual para o layout decidir o redirecionamento da troca obrigatória de senha.
  // O valor vindo do navegador é SEMPRE sobrescrito aqui — não pode ser forjado para escapar do fluxo.
  const headers = new Headers(req.headers);
  headers.set("x-admin-pathname", pathname);
  return NextResponse.next({ request: { headers } });
});

export const config = { matcher: ["/admin/:path*"], runtime: "nodejs" };
