/**
 * Auth.js v5 (NextAuth) — sessão JWT, provedor de credenciais para o painel.
 * Config comum (edge-safe) em auth.config.ts; aqui entram as dependências Node (argon2, Prisma).
 */
import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import { authConfig } from "./auth.config";
import { loginWithCredentials } from "@/modules/auth/auth.service";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { rateLimitIpKey, resolveClientIp } from "./client-ip";

declare module "next-auth" {
  interface Session { user: SessionUser & DefaultSession["user"] }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials, request) {
        // 26C.1 (R-01): IP só de origem CONFIÁVEL (política explícita); sem ela, null — nunca o 1º X-Forwarded-For
        // R-57: o LIMITE usa `rateLimitIpKey` (header recusado com política → balde `ip-indisponivel`, nunca pula a camada);
        // a auditoria continua com o IP resolvido (ou null)
        const { ip } = resolveClientIp(request.headers);
        const result = await loginWithCredentials(credentials, { ip, limitKey: rateLimitIpKey(request.headers), userAgent: request.headers.get("user-agent")?.slice(0, 300) ?? null });
        if (!result.ok) return null;
        return { id: result.user.id, email: result.user.email, name: result.user.name, roles: result.user.roles, permissions: result.user.permissions };
      },
    }),
  ],
});

/**
 * Sessão atual como SessionUser (ou null). Use em Server Components / Server Actions do painel.
 * Etapa 23B: o JWT só identifica QUEM é; situação e permissões são relidas do banco a cada chamada.
 * Assim, desativar um usuário ou trocar seu papel vale na próxima requisição — não depois de 8 h.
 */
export async function currentUser(): Promise<SessionUser | null> {
  const s = await auth();
  const u = s?.user as (SessionUser & { issuedAt?: number }) | undefined;
  if (!u?.id) return null;
  return loadSessionUser(u.id, u.issuedAt ?? null);
}

/**
 * Usuário atual para as PÁGINAS do painel: sem usuário (sessão ausente, usuário desativado/removido ou sessão
 * invalidada) → /admin/login, como o middleware. O layout faz o mesmo, mas no App Router página e layout
 * renderizam em paralelo — sem isto a página lia `permissions` de null. Não substitui `requirePermission`.
 */
export async function requireCurrentUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/admin/login");
  return user;
}
