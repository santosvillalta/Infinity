/**
 * r250 B-11 (R-221): o middleware ganhou o ramo do `?parceiro=`. O painel continua protegido COM ou SEM o parâmetro (o caminho do painel
 * nunca passa pelo ramo novo) e as regras do `matcher` continuam cobrindo `/admin`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const h = vi.hoisted(() => ({ user: null as null | { id: string; sessionId: string }, resolve: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ auth: (fn: (r: unknown) => unknown) => (req: object) => fn(Object.assign(req, { auth: h.user ? { user: h.user } : null })) }) }));
vi.mock("@/lib/auth.config", () => ({ authConfig: {} }));
vi.mock("@/modules/auth/admin-sessions.service", () => ({ resolveAdminSession: h.resolve }));
import middleware, { config } from "@/middleware";

const go = async (path: string) => (await middleware(new NextRequest(`https://loja.test${path}`), {} as never)) as Response;
const loc = (r: Response) => r.headers.get("location");
beforeEach(() => { h.user = null; h.resolve.mockReset().mockResolvedValue(null); });

describe("middleware: painel protegido com o ramo do link de parceiro", () => {
  it.each(["/admin", "/admin/pedidos", "/admin/parceiros", "/admin?parceiro=rgbtech", "/admin/pedidos?parceiro=rgbtech", "/admin/pedidos?parceiro=!!"])("%s sem sessão → login do painel, nunca o link", async (p) => {
    const r = await go(p);
    expect(r.status).toBe(307);
    expect(new URL(loc(r)!).pathname).toBe("/admin/login");
  });
  it("cookie de login com a sessão do servidor encerrada, com ?parceiro= → login (a sessão é conferida)", async () => {
    h.user = { id: "u1", sessionId: "s1" };
    const r = await go("/admin/pedidos?parceiro=rgbtech");
    expect(h.resolve).toHaveBeenCalledWith("u1", "s1");
    expect(loc(r)).toContain("/admin/login?");
    expect(loc(r)).toContain("sessao=encerrada");
  });
  it("sessão válida sem a permissão da rota, com ?parceiro= → barrada", async () => {
    h.user = { id: "u1", sessionId: "s1" };
    h.resolve.mockResolvedValue({ id: "u1", email: "e@x", name: "n", roles: ["estoque"], permissions: [] });
    expect(loc(await go("/admin/parceiros?parceiro=rgbtech"))).toContain("/admin?sem-permissao=1");
  });
  it("página da loja com ?parceiro= → a rota do link; sem ele, segue (e a sessão do painel nem é lida)", async () => {
    expect(loc(await go("/p/fita?parceiro=rgbtech"))).toBe("https://loja.test/parceiro/rgbtech?para=%2Fp%2Ffita");
    const r = await go("/p/fita"); expect(loc(r)).toBeNull(); expect(r.headers.get("x-middleware-next")).toBe("1");
    expect(h.resolve).not.toHaveBeenCalled();
  });
  it("o matcher cobre todo o /admin, sem condição de parâmetro", () => {
    expect(config.matcher[0]).toBe("/admin/:path*");
  });
});
