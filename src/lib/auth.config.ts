/** Parte do Auth.js segura para o Edge (middleware): sem Prisma, sem argon2. */
import type { NextAuthConfig } from "next-auth";
import type { SessionUser } from "@/modules/auth/rbac";

export const authConfig = {
  /** Confia no Host da requisição (necessário atrás de proxy/Vercel/Docker). Fixe AUTH_URL em produção. */
  trustHost: true,
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/admin/login" },
  providers: [],
  callbacks: {
    /**
     * O JWT só IDENTIFICA: id da pessoa + id da SESSÃO DO SERVIDOR (`sid`, B1 — R-125). Papéis e permissões NÃO entram no
     * token: são relidos do banco a cada requisição (`resolveAdminSession` — middleware, layout, páginas e serviços).
     * Correção 26A: o snapshot antigo divergia do banco após mudanças de RBAC. B1: o `sid` não muda quando o Auth.js reemite
     * o token (o `iat` muda — por isso a revogação é no servidor, não pelo `iat`).
     */
    jwt({ token, user }) {
      if (user) Object.assign(token, { id: user.id, sid: (user as { sid?: string }).sid });
      delete (token as Record<string, unknown>).roles; delete (token as Record<string, unknown>).permissions; // tokens antigos
      return token;
    },
    session({ session, token }) {
      Object.assign(session.user, { id: token.id as string, sessionId: token.sid as string | undefined, roles: [] as string[], permissions: [] as SessionUser["permissions"] });
      return session;
    },
  },
} satisfies NextAuthConfig;
