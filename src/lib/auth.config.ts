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
     * O JWT só IDENTIFICA (id + iat). Papéis e permissões NÃO entram no token: são relidos do banco a cada
     * requisição (`loadSessionUser` — middleware, layout, páginas e serviços). Correção 26A: o snapshot antigo
     * divergia do banco após mudanças de RBAC e barrava rotas que o menu mostrava.
     */
    jwt({ token, user }) {
      if (user) Object.assign(token, { id: user.id });
      delete (token as Record<string, unknown>).roles; delete (token as Record<string, unknown>).permissions; // tokens antigos
      return token;
    },
    session({ session, token }) {
      Object.assign(session.user, { id: token.id as string, roles: [] as string[], permissions: [] as SessionUser["permissions"], issuedAt: token.iat as number | undefined });
      return session;
    },
  },
} satisfies NextAuthConfig;
