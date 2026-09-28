/**
 * Correção 26A — RBAC do Atendimento (banco `_test`). Prova com as permissões REAIS do banco (as mesmas que o
 * middleware passa a usar): admin/atendimento entram e trabalham; estoque não entra nem recebe dados; e uma sessão
 * emitida ANTES de uma permissão nova passa a valer sem novo login (e perde o acesso quando a permissão sai).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import { loadSessionUser } from "@/modules/auth/session-user";
import { adminRouteDecision } from "@/modules/auth/admin-route-guard";
import { ForbiddenError, hasPermission } from "@/modules/auth/rbac";
import { visibleNav } from "@config/admin-menu";
import * as S from "@/modules/support/support.service";
import { randomUUID } from "node:crypto";

const ids = { admin: "", atendimento: "", estoque: "", financeiro: "", custom: "" };
let caseNumber = ""; let customRoleId = "";
const fresh = async (id: string, iat?: number) => (await loadSessionUser(id, iat ?? null));
const menuHas = (u: Awaited<ReturnType<typeof fresh>>, href: string) => visibleNav((p) => hasPermission(u, p)).some((g) => g.items.some((i) => i.href === href));

beforeAll(async () => {
  await truncateAll(); await setupStore();
  ids.admin = (await staffUser("admin", "adm26a@x.test", "Admin 26A")).id;
  ids.atendimento = (await staffUser("atendimento", "at26a@x.test", "Atend 26A")).id;
  ids.estoque = (await staffUser("estoque", "est26a@x.test", "Estoque 26A")).id;
  ids.financeiro = (await staffUser("financeiro", "fin26a@x.test", "Fin 26A")).id;
  const cid = await customer("cli26a@exemplo.com");
  caseNumber = (await S.createSupportCase(cid, { intent: "question", category: "other", message: "Dúvida de teste da correção 26A.", createKey: randomUUID() }, [])).number;
}, 180_000);
afterAll(async () => {
  if (customRoleId) await db.role.delete({ where: { id: customRoleId } }).catch(() => undefined);
  await truncateAll(); await db.$disconnect();
});

describe("26A — admin e atendimento trabalham o Atendimento (permissões do banco)", () => {
  it("admin: menu mostra, fila e detalhe liberados, lista, abre e responde", async () => {
    const u = (await fresh(ids.admin))!;
    for (const p of ["support.read", "support.reply", "support.manage"] as const) expect(u.permissions).toContain(p);
    expect(menuHas(u, "/admin/atendimento")).toBe(true);
    expect(adminRouteDecision("/admin/atendimento", true, u)).toBe("allow");
    expect(adminRouteDecision(`/admin/atendimento/${caseNumber}`, true, u)).toBe("allow");
    expect((await S.listSupportQueue(u, { status: "todos" })).items.length).toBeGreaterThan(0);
    expect(await S.getSupportCaseForStaff(u, caseNumber)).toBeTruthy();
    const caseId = (await db.supportCase.findUniqueOrThrow({ where: { number: BigInt(caseNumber) } })).id;
    await S.staffReply(u, { caseId, message: "Resposta do admin (teste 26A).", k: randomUUID() });
    await S.addInternalNote(u, { caseId, note: "Nota do admin (teste 26A).", k: randomUUID() });
    await S.assignSupportCase(u, { caseId, assignee: "me" });
    const after = await db.supportCase.findUniqueOrThrow({ where: { id: caseId } });
    expect([after.status, after.assignedToId]).toEqual(["waiting_customer", u.id]);
  });
  it("atendimento: menu mostra e rota abre", async () => {
    const u = (await fresh(ids.atendimento))!;
    expect(menuHas(u, "/admin/atendimento")).toBe(true);
    expect(adminRouteDecision("/admin/atendimento", true, u)).toBe("allow");
    expect((await S.listSupportQueue(u, { status: "todos" })).items.length).toBeGreaterThan(0);
  });
  it("estoque e financeiro: sem item no menu, rota direta barrada e o serviço não entrega dados", async () => {
    for (const id of [ids.estoque, ids.financeiro]) {
      const u = (await fresh(id))!;
      expect(menuHas(u, "/admin/atendimento")).toBe(false);
      expect(adminRouteDecision("/admin/atendimento", true, u)).toBe("forbidden");
      expect(adminRouteDecision(`/admin/atendimento/${caseNumber}`, true, u)).toBe("forbidden");
      await expect(S.listSupportQueue(u, {})).rejects.toBeInstanceOf(ForbiddenError);
      await expect(S.getSupportCaseForStaff(u, caseNumber)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });
  it("suporte NÃO implica estorno/estoque/envio/fiscal (nada foi concedido junto)", async () => {
    const est = (await fresh(ids.estoque))!; const fin = (await fresh(ids.financeiro))!;
    expect(est.permissions).not.toContain("refunds.execute"); expect(fin.permissions).toContain("refunds.execute");  // 26A.0: financeiro executa estorno
    expect((await fresh(ids.atendimento))!.permissions).not.toContain("refunds.execute");
    const role = await db.role.create({ data: { code: "suporte_26a", name: "Só suporte (teste)" } }); customRoleId = role.id;
    const read = await db.permission.findUniqueOrThrow({ where: { code: "support.read" } });
    await db.rolePermission.create({ data: { roleId: role.id, permissionId: read.id } });
    const u = await db.user.create({ data: { email: "so-suporte26a@x.test", name: "Só suporte", passwordHash: "x" } }); ids.custom = u.id;
    await db.userRole.create({ data: { userId: u.id, roleId: role.id } });
    const s = (await fresh(u.id))!;
    expect(s.permissions).toEqual(["support.read"]);
    for (const p of ["/admin/pos-venda", "/admin/estoque", "/admin/pedidos", "/admin/financeiro"]) expect(adminRouteDecision(p, true, s)).toBe("forbidden");
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
  });
});

describe("26A — sessão emitida antes da mudança de RBAC", () => {
  it("permissão concedida depois do login vale na próxima requisição (sem novo login); retirada também", async () => {
    const issuedAt = Math.floor(Date.now() / 1000) - 3600;           // JWT emitido 1 h antes da mudança
    const antes = (await fresh(ids.custom, issuedAt))!;
    expect(adminRouteDecision("/admin/atendimento", true, antes)).toBe("forbidden");
    expect(menuHas(antes, "/admin/atendimento")).toBe(false);
    const read = await db.permission.findUniqueOrThrow({ where: { code: "support.read" } });
    await db.rolePermission.create({ data: { roleId: customRoleId, permissionId: read.id } });
    const depois = (await fresh(ids.custom, issuedAt))!;
    expect(adminRouteDecision("/admin/atendimento", true, depois)).toBe("allow");
    expect(menuHas(depois, "/admin/atendimento")).toBe(true);
    await db.rolePermission.deleteMany({ where: { roleId: customRoleId } });
    const revogado = (await fresh(ids.custom, issuedAt))!;
    expect(adminRouteDecision("/admin/atendimento", true, revogado)).toBe("forbidden");
    expect(menuHas(revogado, "/admin/atendimento")).toBe(false);
  });
});
