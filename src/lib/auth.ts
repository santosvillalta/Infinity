/**
 * Auth.js v5 (NextAuth) — sessão JWT, provedor de credenciais para o painel.
 * Config comum (edge-safe) em auth.config.ts; aqui entram as dependências Node (argon2, Prisma).
 */
import NextAuth, { type DefaultSession, type User } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import { authConfig } from "./auth.config";
import type { SessionUser } from "@/modules/auth/rbac";
import { consumeLoginTicket, resolveAdminSession, type AdminSessionUser } from "@/modules/auth/admin-sessions.service";

declare module "next-auth" {
  interface Session { user: SessionUser & DefaultSession["user"] }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { ticket: {} },
      /**
       * B1 (R-02): só o BILHETE de uso único criado no fim do login em dois passos (`admin-login.service.ts`: senha com os
       * limites R-01 + código do celular). E-mail e senha não passam mais por aqui — o endpoint público
       * /api/auth/callback/credentials, sem um bilhete válido (256 bits, 2 min, uso único, nunca enviado ao navegador), não serve.
       */
      async authorize(credentials) {
        const t = await consumeLoginTicket(credentials?.ticket);
        return t ? ({ id: t.userId, sid: t.sessionId } as User & { sid: string }) : null;
      },
    }),
  ],
});

/**
 * Sessão atual (ou null). Use em Server Components / Server Actions do painel.
 * Etapa 23B: o JWT só identifica QUEM é; situação e permissões são relidas do banco a cada chamada.
 * B1 (R-02, R-125): a sessão é a do SERVIDOR (`admin_sessions`): vencida (30 min parada / 8 h), revogada (sair, troca de
 * senha, desativação, 2FA) ou sem `sid` → null. Traz também a reautenticação e a situação do 2FA.
 */
export async function currentUser(): Promise<AdminSessionUser | null> {
  const s = await auth();
  const u = s?.user as (SessionUser & { sessionId?: string }) | undefined;
  if (!u?.id) return null;
  return resolveAdminSession(u.id, u.sessionId ?? null);
}

/**
 * Usuário atual para as PÁGINAS do painel: sem usuário (sessão ausente, usuário desativado/removido ou sessão
 * invalidada) → /admin/login, como o middleware. O layout faz o mesmo, mas no App Router página e layout
 * renderizam em paralelo — sem isto a página lia `permissions` de null. Não substitui `requirePermission`.
 */
export async function requireCurrentUser(): Promise<AdminSessionUser> {
  const user = await currentUser();
  if (!user) redirect("/admin/login");
  return user;
}
