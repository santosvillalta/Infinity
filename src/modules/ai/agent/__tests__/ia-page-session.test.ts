import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /admin/ia com a sessão (JWT) ainda válida de um usuário que acabou de ser DESATIVADO — mesmo cenário e mesmo caminho
 * real de `src/lib/__tests__/require-current-user.test.ts` (PR #14): `auth()` → `currentUser` → `loadSessionUser`
 * (banco: isActive=false → null) → `requireCurrentUser` → /admin/login. Nada do Infinity AI é consultado.
 */
const h = vi.hoisted(() => ({
  redirects: [] as string[],
  dbUser: null as Record<string, unknown> | null,
  services: { listConversations: vi.fn(), getConversation: vi.fn(), aiUsageSnapshot: vi.fn(), getSetting: vi.fn(), proposalsEnabled: vi.fn() },
}));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: async () => ({ user: { id: "u-desativado", issuedAt: 1_700_000_000 } }) }) }));
vi.mock("next-auth/providers/credentials", () => ({ default: () => ({}) }));
vi.mock("@/modules/auth/auth.service", () => ({ loginWithCredentials: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { h.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); },
}));
// `Prisma` real (módulos usam `Prisma.sql` ao carregar); o banco em si é falso: só o usuário da sessão existe
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: { user: { findUnique: async () => h.dbUser } } }));
vi.mock("@/modules/ai/agent/chat.service", () => ({ listConversations: h.services.listConversations, getConversation: h.services.getConversation }));
vi.mock("@/modules/ai/budget", () => ({ aiUsageSnapshot: h.services.aiUsageSnapshot }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: h.services.getSetting }));
vi.mock("@/modules/ai/agent/proposals.service", () => ({ proposalsEnabled: h.services.proposalsEnabled }));

beforeEach(() => { h.redirects.length = 0; for (const fn of Object.values(h.services)) fn.mockReset(); });

describe("/admin/ia: sessão de usuário desativado", () => {
  it("redireciona para /admin/login sem ler permissões de null nem consultar conversas, consumo ou propostas", async () => {
    h.dbUser = { id: "u-desativado", email: "x@exemplo.com", name: "X", isActive: false, mustChangePassword: false, passwordChangedAt: null,
      roles: [{ role: { code: "admin", permissions: [{ permission: { code: "ai.query" } }] } }] };
    const { default: InfinityAiPage } = await import("@/app/(admin)/admin/ia/page");
    const err = await InfinityAiPage({ searchParams: Promise.resolve({}) }).then(() => null, (e: unknown) => e);
    expect(err).not.toBeInstanceOf(TypeError);
    expect(err).toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT;/) });
    expect(h.redirects).toEqual(["/admin/login"]);
    for (const fn of Object.values(h.services)) expect(fn).not.toHaveBeenCalled();
  }, 60_000);   // a 1ª importação da página carrega a árvore de módulos do painel (lenta no Windows)
});
