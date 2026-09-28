import { describe, expect, it } from "vitest";
import { roles, type Permission } from "@config/roles";
import { adminMenu, visibleNav } from "@config/admin-menu";
import { authConfig } from "@/lib/auth.config";
import { hasPermission, type SessionUser } from "../rbac";
import { adminRouteDecision } from "../admin-route-guard";

const mk = (role: keyof typeof roles): SessionUser => ({ id: "u", email: "e@x", name: "n", roles: [role], permissions: [...roles[role]] });

describe("Correção 26A — guard de rota do painel (mesma política do menu)", () => {
  it("Atendimento: admin e atendimento entram (fila e detalhe); financeiro e estoque são barrados", () => {
    for (const p of ["/admin/atendimento", "/admin/atendimento/12", "/admin/atendimento/anexos/x"]) {
      expect(adminRouteDecision(p, true, mk("admin"))).toBe("allow");
      expect(adminRouteDecision(p, true, mk("atendimento"))).toBe("allow");
      expect(adminRouteDecision(p, true, mk("financeiro"))).toBe("forbidden");
      expect(adminRouteDecision(p, true, mk("estoque"))).toBe("forbidden");
      expect(adminRouteDecision(p, true, null)).toBe("forbidden");         // usuário desativado / sessão invalidada
      expect(adminRouteDecision(p, false, null)).toBe("login");
    }
    expect(adminRouteDecision("/admin/login", false, null)).toBe("public");
  });
  it("sem bypass por papel: o que vale é a permissão explícita (papel 'admin' sem support.read é barrado)", () => {
    const semSuporte: SessionUser = { ...mk("admin"), permissions: mk("admin").permissions.filter((p) => !p.startsWith("support.")) };
    expect(adminRouteDecision("/admin/atendimento", true, semSuporte)).toBe("forbidden");
  });
  it("menu × rota: para TODO papel, item visível ⇔ rota liberada (nunca 'aparece no menu e dá sem acesso')", () => {
    for (const role of Object.keys(roles) as (keyof typeof roles)[]) {
      const u = mk(role);
      const visible = new Set(visibleNav((p: Permission) => hasPermission(u, p)).flatMap((g) => g.items.map((i) => i.href)));
      for (const item of adminMenu.filter((i) => i.implemented !== false)) {
        expect([role, item.href, adminRouteDecision(item.href, true, u) === "allow"]).toEqual([role, item.href, visible.has(item.href)]);
      }
    }
  });
  it("JWT não carrega papéis/permissões (só identifica); token antigo com snapshot é limpo", () => {
    const jwt = authConfig.callbacks.jwt as (a: { token: Record<string, unknown>; user?: unknown }) => Record<string, unknown>;
    const novo = jwt({ token: {}, user: { id: "u1", roles: ["admin"], permissions: ["support.read"] } });
    expect(novo).toEqual({ id: "u1" });
    const antigo = jwt({ token: { id: "u1", iat: 1, roles: ["admin"], permissions: ["orders.read"] } });
    expect(antigo).toEqual({ id: "u1", iat: 1 });
  });
});
