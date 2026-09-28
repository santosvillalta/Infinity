/**
 * Auth.js v5 (NextAuth) — sessão JWT, provedor de credenciais para o painel.
 * Config comum (edge-safe) em auth.config.ts; aqui entram as dependências Node (argon2, Prisma).
 */
import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "./auth.config";
import { loginWithCredentials } from "@/modules/auth/auth.service";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";

declare module "next-auth" {
  interface Session { user: SessionUser & DefaultSession["user"] }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials, request) {
        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
        const result = await loginWithCredentials(credentials, { ip, userAgent: request.headers.get("user-agent") });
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
