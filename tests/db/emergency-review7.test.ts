/**
 * B3 — 6ª conferência do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §14), no banco, escrito ANTES da correção:
 *  - N-1 ("conta adormecida"): o invasor gera a senha de uma funcionária e a desativa pela TELA antes do restore; depois do restore,
 *    reativar essa conta (tela ou servidor) exige senha provisória nova e 2FA zerado, como as contas que o restore desativou; o
 *    restore lista as contas que já estavam inativas; a operação normal (desativar pela tela DEPOIS do restore) não muda;
 *  - N-2/N-3: com a tabela de contas presa por outra gravação, o restore desiste em poucos segundos, inteiro, com "PARE o app".
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { roles } = await import("@config/roles");
const { hashPassword } = await import("@/lib/password");
const Mfa = await import("@/modules/auth/admin-mfa.service");
const { generateTotpSecret } = await import("@/modules/auth/totp");
const Users = await import("@/modules/users/users.service");
type SessionUser = import("@/modules/auth/rbac").SessionUser;

let n = 0;
async function staff(role: "admin" | "financeiro" | "atendimento") {
  const email = `${role}.emerg7.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword("Senha-Forte-Do-Painel-2026!"), isActive: true,
    totpSecret: Mfa.sealTotpSecret(generateTotpSecret()), totpEnabledAt: new Date() } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
const asActor = (id: string, email: string): SessionUser => ({ id, email, name: "Ator", roles: ["admin"], permissions: [...roles.admin] });
const ativa = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).isActive;

/** O invasor (sessão do administrador A) gera a senha de B e desativa B pela tela; depois o operador roda o restore. */
async function contaAdormecida() {
  const dono = await staff("admin"); const a = await staff("admin"); const b = await staff("atendimento");
  const A = asActor(a.id, a.email);
  await Users.resetUserPassword(A, b.id);          // a senha provisória fica com o invasor
  await Users.setUserActive(A, b.id, false);       // desativada pela TELA, antes do restore
  const r = await Mfa.serverRestoreOwner(dono.email, "Teste — N-1");
  return { dono, b, D: asActor(dono.id, dono.email), r };
}

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("N-1 — conta adormecida: inativa no restore só volta com senha nova e 2FA zerado", () => {
  it("pela TELA: reativar direto é recusado; só a senha nova não basta; com senha nova e 2FA zerado, volta", async () => {
    const { b, D } = await contaAdormecida();
    await expect(Users.setUserActive(D, b.id, true)).rejects.toThrow(/senha provisória|2 etapas/i);
    expect(await ativa(b.id)).toBe(false);
    await Users.resetUserPassword(D, b.id);
    await expect(Users.setUserActive(D, b.id, true)).rejects.toThrow(/2 etapas/i);
    expect(await ativa(b.id)).toBe(false);
    await Mfa.resetUserMfa(D, b.id);
    await Users.setUserActive(D, b.id, true);
    expect(await ativa(b.id)).toBe(true);
  });

  it("pelo SERVIDOR: `ops:admin-reactivate` direto é recusado; depois do `ops:admin-reset-2fa`, volta", async () => {
    const { b } = await contaAdormecida();
    await expect(Users.serverSetUserActive(b.email, true, "Teste — N-1 servidor")).rejects.toThrow(/ops:admin-reset-2fa/);
    expect(await ativa(b.id)).toBe(false);
    await Mfa.breakGlassResetMfa(b.email, "Teste — N-1 senha e 2FA novos");
    await Users.serverSetUserActive(b.email, true, "Teste — N-1 reativar depois do reset");
    expect(await ativa(b.id)).toBe(true);
  });

  it("o restore lista as contas que JÁ ESTAVAM inativas (saída e auditoria)", async () => {
    const { b, r } = await contaAdormecida();
    expect((r as unknown as { alreadyInactive?: { email: string }[] }).alreadyInactive?.map((x) => x.email)).toContain(b.email);
    const last = await db.auditLog.findFirst({ where: { action: "auth.owner_restored" }, orderBy: { createdAt: "desc" } });
    expect((last?.after as { alreadyInactive?: string[] } | null)?.alreadyInactive).toContain(b.email);
  });

  it("a operação normal não muda: conta desativada pela tela DEPOIS do restore volta sem senha nova", async () => {
    const dono = await staff("admin"); const c = await staff("financeiro");
    await Mfa.serverRestoreOwner(dono.email, "Teste — N-1 controle");
    const D = asActor(dono.id, dono.email);
    await Users.resetUserPassword(D, c.id); await Mfa.resetUserMfa(D, c.id); await Users.setUserActive(D, c.id, true);   // volta da equipe
    await Users.setUserActive(D, c.id, false);       // férias, semanas depois
    await Users.setUserActive(D, c.id, true);        // volta das férias: sem guarda
    expect(await ativa(c.id)).toBe(true);
  });
});

describe("N-2/N-3 — tabela de contas presa: o restore desiste inteiro, em poucos segundos, com \"PARE o app\"", () => {
  it("outra gravação segura `users`: recusa em menos de 11 s, nada muda", async () => {
    const dono = await staff("admin"); const x = await staff("financeiro");
    let release!: () => void; const hold = new Promise<void>((r) => { release = r; });
    let locked!: () => void; const isLocked = new Promise<void>((r) => { locked = r; });
    const holder = db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE users SET name = name WHERE id = ${x.id}::uuid`;   // ROW EXCLUSIVE na tabela, sem confirmar
      locked(); await hold;
    }, { timeout: 60_000, maxWait: 10_000 });
    await isLocked;
    const t0 = Date.now();
    const timer = setTimeout(() => release(), 12_000);   // antes da correção: o restore espera até aqui e passa
    const [res] = await Promise.allSettled([Mfa.serverRestoreOwner(dono.email, "Teste — N-3")]);
    const took = Date.now() - t0;
    clearTimeout(timer); release(); await holder;
    expect(res!.status).toBe("rejected");
    expect(String((res as PromiseRejectedResult).reason?.message)).toMatch(/PARE o app/);
    expect(took).toBeLessThan(11_000);
    expect(await ativa(x.id)).toBe(true);              // nada foi mudado
  }, 40_000);

  it("impasse e trava ocupada são reconhecidos (40P01, P2034, 55P03); outro erro, não", () => {
    const f = (Mfa as unknown as { restoreLockConflict?: (e: unknown) => boolean }).restoreLockConflict;
    expect(typeof f).toBe("function");
    expect(f!({ code: "P2034" })).toBe(true);
    expect(f!({ code: "P2010", meta: { code: "40P01" } })).toBe(true);
    expect(f!(new Error("Raw query failed. Code: `55P03`. Message: `canceling statement due to lock timeout`"))).toBe(true);
    expect(f!(new Error("deadlock detected"))).toBe(true);
    expect(f!(new Error("Usuário não encontrado"))).toBe(false);
  });
});

describe("textos do restore e do plano", () => {
  it("o comando mostra as contas que já estavam inativas e traduz o impasse", () => {
    const s = readFileSync("scripts/ops/admin-restore-owner.ts", "utf8");
    expect(s).toMatch(/JÁ ESTAVAM INATIVAS/);
    expect(s).toMatch(/alreadyInactive/);
  });
  it("plano §3.1, passo 3: inclusive as que já estavam inativas antes do comando", () => {
    const plano = readFileSync("docs/07-lancamento/PLANO_DE_EMERGENCIA.md", "utf8");
    const s31 = plano.slice(plano.indexOf("### 3.1 "), plano.indexOf("### 3.1a"));   // a seção do passo a passo, não o desenho do §14
    expect(s31).toMatch(/inclusive as que já estavam\s+inativas antes do comando/);
  });
});
