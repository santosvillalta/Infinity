import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sessão (JWT) ainda válida de um usuário que acabou de ser DESATIVADO acessando /admin (Visão geral).
 * Caminho real: `auth()` (JWT) → `currentUser` → `loadSessionUser` (banco: isActive=false → null) → `requireCurrentUser`.
 * Antes, a página fazia `(await currentUser())!` e quebrava com TypeError ao ler `permissions` de null.
 */
const h = vi.hoisted(() => ({
  redirects: [] as string[],
  dbUser: null as Record<string, unknown> | null,
  services: { getOverview: vi.fn(), getBusinessOverview: vi.fn(), getOperations: vi.fn(), getAttentionSummary: vi.fn(), findMany: vi.fn() },
}));

vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: async () => ({ user: { id: "u-desativado", issuedAt: 1_700_000_000 } }) }) }));
vi.mock("next-auth/providers/credentials", () => ({ default: () => ({}) }));
vi.mock("@/modules/auth/auth.service", () => ({ loginWithCredentials: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { h.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); },
}));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: async () => h.dbUser }, product: { findMany: h.services.findMany } } }));
vi.mock("@/modules/insights/insights.service", () => ({
  getOverview: h.services.getOverview, getOperations: h.services.getOperations,
  periodInput: { parse: () => ({ periodo: "30d", canal: "all" }) }, resolveRange: () => ({}), PRESETS: [], PRESET_LABEL: {},
}));
vi.mock("@/modules/insights/business-overview.service", () => ({ getBusinessOverview: h.services.getBusinessOverview }));
vi.mock("@/modules/attention/attention.service", () => ({ getAttentionSummary: h.services.getAttentionSummary, PRIORITY_LABEL: {} }));

const ativo = { id: "u-desativado", email: "x@exemplo.com", name: "X", isActive: true, mustChangePassword: false, passwordChangedAt: null,
  roles: [{ role: { code: "atendimento", permissions: [{ permission: { code: "orders.read" } }] } }] };

beforeEach(() => {
  h.redirects.length = 0;
  for (const fn of Object.values(h.services)) fn.mockReset();
});

describe("painel: sessão de usuário desativado", () => {
  it("requireCurrentUser devolve o usuário ativo, com as permissões do banco", async () => {
    h.dbUser = ativo;
    const { requireCurrentUser } = await import("../auth");
    await expect(requireCurrentUser()).resolves.toMatchObject({ id: "u-desativado", permissions: ["orders.read"] });
    expect(h.redirects).toEqual([]);
  });

  it("/admin (Visão geral) redireciona para /admin/login sem ler permissões de null nem consultar serviços", async () => {
    h.dbUser = { ...ativo, isActive: false };                               // acabou de ser desativado; o JWT continua válido
    const { default: AdminHome } = await import("@/app/(admin)/admin/page");
    const err = await AdminHome({ searchParams: Promise.resolve({}) }).then(() => null, (e: unknown) => e);
    expect(err).not.toBeInstanceOf(TypeError);
    expect(err).toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT;/) });
    expect(h.redirects).toEqual(["/admin/login"]);
    for (const fn of Object.values(h.services)) expect(fn).not.toHaveBeenCalled();
  });
});

describe("páginas do painel não presumem usuário presente", () => {
  const dir = path.resolve(__dirname, "../../app/(admin)/admin");
  const pages = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /(^|[\\/])page\.tsx$/.test(f));
  it("nenhuma página usa asserção não nula sobre currentUser()", () => {
    expect(pages.length).toBeGreaterThan(40);
    const offenders = pages.filter((f) => /currentUser\(\)\s*\)\s*!/.test(readFileSync(path.join(dir, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
