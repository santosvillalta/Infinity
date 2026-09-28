import { describe, expect, it } from "vitest";
import { safeAdminPath } from "../admin-redirect";

describe("26A.7 — redirecionamento seguro do painel", () => {
  it("aceita caminhos do próprio painel", () => {
    for (const ok of ["/admin", "/admin/pedidos", "/admin/pedidos?status=paid", "/admin?periodo=7d", "/admin/atendimento/12"]) expect(safeAdminPath(ok)).toBe(ok);
  });
  it("recusa externo, protocolo-relativo, barra invertida, controle, login e lixo", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/admin\\..\\evil", "/admin//evil.com", "/adminx", "/administrador",
      "/admin/login", "/admin/login?callbackUrl=/admin", "/admin/\u0000x", "/admin/\nx", " /admin", "javascript:alert(1)", "", null, 42, "/admin/" + "a".repeat(600)])
      expect(safeAdminPath(bad), String(bad)).toBe("/admin");
  });
  it("prefixo restringe a uma área", () => {
    expect(safeAdminPath("/admin/atencao/3", "/admin/atencao", { prefix: "/admin/atencao" })).toBe("/admin/atencao/3");
    expect(safeAdminPath("/admin/atencaoX", "/admin/atencao", { prefix: "/admin/atencao" })).toBe("/admin/atencao");
    expect(safeAdminPath("/admin/pedidos", "/admin/atencao", { prefix: "/admin/atencao" })).toBe("/admin/atencao");
  });
});
