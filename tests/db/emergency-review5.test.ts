/**
 * B3 — ajustes da coordenação depois da 4ª revisão do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §12), no banco, escrito ANTES
 * da correção:
 *  - a reativação pelo SERVIDOR (`ops:admin-reactivate`) de uma conta desativada no incidente exige, como a tela, senha provisória
 *    nova (gerada depois da desativação) e o 2FA zerado — o caminho do servidor é `ops:admin-reset-2fa` e depois `ops:admin-reactivate`;
 *  - o `restore-owner` termina mandando o dono avisar a equipe.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { hashPassword } = await import("@/lib/password");
const { breakGlassResetMfa, sealTotpSecret, serverRestoreOwner } = await import("@/modules/auth/admin-mfa.service");
const { generateTotpSecret } = await import("@/modules/auth/totp");
const Users = await import("@/modules/users/users.service");

const SENHA = "Senha-Forte-Do-Painel-2026!";
let n = 0;
async function staff(role: "admin" | "financeiro" | "atendimento") {
  const email = `${role}.emerg5.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true, totpSecret: sealTotpSecret(generateTotpSecret()), totpEnabledAt: new Date() } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("§12 — a equipe volta pelo servidor só com senha e 2FA novos", () => {
  it("depois do restore: `ops:admin-reactivate` direto é recusado; depois do `ops:admin-reset-2fa`, volta", async () => {
    const dono = await staff("admin"); const fin = await staff("financeiro");
    await serverRestoreOwner(dono.email, "Teste — §12");
    expect((await db.user.findUniqueOrThrow({ where: { id: fin.id } })).isActive).toBe(false);
    await expect(Users.serverSetUserActive(fin.email, true, "Teste — reativar direto")).rejects.toThrow(/senha provisória|2 etapas/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: fin.id } })).isActive).toBe(false);
    await breakGlassResetMfa(fin.email, "Teste — senha e 2FA novos");
    await Users.serverSetUserActive(fin.email, true, "Teste — reativar depois do reset");
    expect((await db.user.findUniqueOrThrow({ where: { id: fin.id } })).isActive).toBe(true);
  });

  it("o comando do restore manda o dono avisar a equipe", () => {
    expect(readFileSync("scripts/ops/admin-restore-owner.ts", "utf8")).toMatch(/Avise a equipe/);
  });
});
