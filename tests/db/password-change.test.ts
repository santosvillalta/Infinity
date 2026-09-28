/**
 * Correção final da 23B — troca obrigatória da senha provisória.
 * O bloqueio é do SERVIDOR: a sessão do usuário provisório não carrega nenhuma permissão, então qualquer
 * service barra, venha a chamada da tela, de uma URL direta ou de uma requisição montada à mão.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verify } from "@node-rs/argon2";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import * as Users from "@/modules/users/users.service";
import { listOrders } from "@/modules/orders/orders.service";
import { listProducts, updateProduct } from "@/modules/products/products.service";
import { adjustStock } from "@/modules/inventory/inventory.service";
import { passwordPolicyError } from "@/lib/runtime-guard";

let admin: SessionUser; let id = ""; let temp = "";
const FORTE = "Nova-Senha-Forte-2026!";
const agora = () => Math.floor(Date.now() / 1000);

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const a = await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } });
  admin = (await loadSessionUser(a.id))!;
  const r = await Users.createUser(admin, { name: "Operador Provisório", email: "provisorio@exemplo.com", roles: ["atendimento", "estoque"] });
  id = r.userId; temp = r.temporaryPassword;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("senha provisória — bloqueio no servidor", () => {
  it("usuário criado pelo painel nasce com troca obrigatória e SEM nenhuma permissão", async () => {
    expect((await db.user.findUniqueOrThrow({ where: { id } })).mustChangePassword).toBe(true);
    const s = (await loadSessionUser(id, agora()))!;
    expect(s.mustChangePassword).toBe(true);
    expect(s.permissions).toEqual([]);
    expect(s.roles).toEqual(expect.arrayContaining(["atendimento", "estoque"])); // o papel existe; só não vale ainda
  });

  it("acesso direto / requisição manual ignorando a tela: todo service recusa", async () => {
    const s = (await loadSessionUser(id, agora()))!;
    const pid = (await db.product.findFirstOrThrow()).id;
    for (const chamada of [() => listOrders(s, {}), () => listProducts(s, {}), () => updateProduct(s, pid, { name: "invadido" }),
      () => adjustStock(s, { productId: pid, kind: "entrada", quantity: 1, reason: "tentativa" }), () => Users.listUsers(s)]) {
      await expect(chamada()).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect((await db.product.findUniqueOrThrow({ where: { id: pid } })).name).not.toBe("invadido");
  });

  it("forjar a sessão com permissões não adianta: a sessão é sempre relida do banco", async () => {
    // o que o navegador mandar (JWT antigo, campos extras) não entra: loadSessionUser só lê o banco
    const s = await loadSessionUser(id, agora());
    expect(s!.permissions).toEqual([]);
  });

  it("troca de papel durante a sessão não libera nada antes da troca de senha", async () => {
    await Users.setUserRoles(admin, id, ["atendimento"]);
    expect((await loadSessionUser(id, agora()))!.permissions).toEqual([]);
  });
});

describe("senha provisória — a troca em si", () => {
  it("senha fraca, confirmação diferente, senha atual errada e reutilização da provisória são recusadas", async () => {
    await expect(Users.changeOwnPassword({ id }, { currentPassword: temp, newPassword: "curta1A!", confirmPassword: "curta1A!" })).rejects.toThrow(/14 caracteres/);
    await expect(Users.changeOwnPassword({ id }, { currentPassword: temp, newPassword: "somenteletrasminusculaslongas", confirmPassword: "somenteletrasminusculaslongas" })).rejects.toThrow(/3 destes tipos/);
    await expect(Users.changeOwnPassword({ id }, { currentPassword: temp, newPassword: FORTE, confirmPassword: FORTE + "x" })).rejects.toThrow(/confirmação/);
    await expect(Users.changeOwnPassword({ id }, { currentPassword: "errada", newPassword: FORTE, confirmPassword: FORTE })).rejects.toThrow(/senha atual não confere/);
    await expect(Users.changeOwnPassword({ id }, { currentPassword: temp, newPassword: temp, confirmPassword: temp })).rejects.toThrow(/diferente da atual/);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).mustChangePassword).toBe(true);   // nada mudou
    expect(passwordPolicyError("dev-only-change-me")).not.toBeNull();
  });

  it("campos internos enviados junto são ignorados: não troca senha de outro, não mexe em papel nem situação", async () => {
    const adminAntes = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    await Users.changeOwnPassword({ id }, { currentPassword: temp, newPassword: FORTE, confirmPassword: FORTE,
      userId: admin.id, id: admin.id, mustChangePassword: false, roles: ["admin"], isActive: true, passwordHash: "x" } as never);
    const adminDepois = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(adminDepois.passwordHash).toBe(adminAntes.passwordHash);                               // senha do admin intacta
    const eu = await db.user.findUniqueOrThrow({ where: { id }, include: { roles: { include: { role: true } } } });
    expect(eu.roles.map((r) => r.role.code)).toEqual(["atendimento"]);                            // papel não escalou
    expect(await verify(eu.passwordHash, FORTE)).toBe(true);
  });

  it("depois da troca: permissões voltam, sessões antigas morrem, auditoria sem senha nem hash", async () => {
    const u = await db.user.findUniqueOrThrow({ where: { id } });
    expect(u.mustChangePassword).toBe(false);
    const emitidaAntes = Math.floor(u.passwordChangedAt!.getTime() / 1000) - 5;
    expect(await loadSessionUser(id, emitidaAntes)).toBeNull();                                  // sessão anterior encerrada
    const nova = (await loadSessionUser(id, agora() + 1))!;
    expect(nova.mustChangePassword).toBeUndefined();
    expect(nova.permissions).toContain("orders.read");
    const logs = JSON.stringify(await db.auditLog.findMany({ where: { entityId: id } }));
    expect(logs).toContain("user.password.changed");
    for (const proibido of [FORTE, temp, "$argon2"]) expect(logs).not.toContain(proibido);
  });

  it("redefinição pelo administrador volta a exigir troca e encerra sessões em curso", async () => {
    const antes = agora();
    await new Promise((r) => setTimeout(r, 1100));
    const r = await Users.resetUserPassword(admin, id);
    expect(await loadSessionUser(id, antes)).toBeNull();
    const s = (await loadSessionUser(id, agora() + 1))!;
    expect(s.mustChangePassword).toBe(true);
    expect(s.permissions).toEqual([]);
    await Users.changeOwnPassword({ id }, { currentPassword: r.temporaryPassword, newPassword: FORTE + "2", confirmPassword: FORTE + "2" });
  });

  it("usuário desativado não entra nem troca senha", async () => {
    await Users.setUserActive(admin, id, false);
    expect(await loadSessionUser(id, agora())).toBeNull();
    await expect(Users.changeOwnPassword({ id }, { currentPassword: FORTE + "2", newPassword: FORTE + "3", confirmPassword: FORTE + "3" })).rejects.toThrow(/não encontrado/);
    await Users.setUserActive(admin, id, true);
  });

  it("administrador do seed (bootstrap) não é forçado a trocar; hash nunca sai na listagem", async () => {
    expect((await loadSessionUser(admin.id, agora()))!.mustChangePassword).toBeUndefined();
    const lista = JSON.stringify(await Users.listUsers(admin));
    expect(lista).not.toMatch(/passwordHash|\$argon2/);
    expect(lista).toContain("mustChangePassword");
  });
});
