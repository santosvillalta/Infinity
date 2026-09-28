import { describe, expect, it } from "vitest";
import { roles } from "@config/roles";
import { hasPermission, requirePermission, ForbiddenError, type SessionUser } from "../rbac";

const mk = (role: keyof typeof roles): SessionUser => ({ id: "u", email: "e@x", name: "n", roles: [role], permissions: [...roles[role]] });

describe("RBAC (regras 2 e 29 — verificação no servidor)", () => {
  it("financeiro lê custos mas não escreve produto; estoque não lê financeiro; atendimento não vê custos", () => {
    expect(hasPermission(mk("financeiro"), "costs.read")).toBe(true);
    expect(hasPermission(mk("financeiro"), "products.write")).toBe(false);
    expect(hasPermission(mk("estoque"), "finance.read")).toBe(false);
    expect(hasPermission(mk("atendimento"), "costs.read")).toBe(false);
    expect(hasPermission(null, "products.read")).toBe(false);
  });
  it("requirePermission lança ForbiddenError", () => {
    expect(() => requirePermission(mk("estoque"), "finance.read")).toThrow(ForbiddenError);
    expect(() => requirePermission(mk("admin"), "finance.read")).not.toThrow();
  });
});
