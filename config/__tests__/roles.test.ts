import { describe, expect, it } from "vitest";
import { roles, permissions } from "../roles";

describe("config/roles", () => {
  it("admin tem todas as permissões; nenhum papel usa permissão inexistente", () => {
    expect(roles.admin).toEqual(permissions);
    for (const perms of Object.values(roles)) for (const p of perms) expect(permissions).toContain(p);
  });
  it("financeiro sem escrita de produto; estoque e atendimento sem finance.read (regra 2)", () => {
    expect(roles.financeiro).not.toContain("products.write");
    expect(roles.estoque).not.toContain("finance.read");
    expect(roles.atendimento).not.toContain("finance.read");
    expect(roles.atendimento).not.toContain("costs.read");
  });
  it("Etapa 26: atendimento trabalha suporte; financeiro e estoque não; suporte é separado de estorno/estoque", () => {
    for (const p of ["support.read", "support.reply", "support.manage"] as const) {
      expect(roles.atendimento).toContain(p);
      expect(roles.financeiro).not.toContain(p);
      expect(roles.estoque).not.toContain(p);
    }
    expect(roles.atendimento).not.toContain("inventory.write");
  });
});
