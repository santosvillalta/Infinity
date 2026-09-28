import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { loginWithCredentials, loginLimiter } from "@/modules/auth/auth.service";

const EMAIL = "admin@infinity.local"; const PASS = "dev-only-change-me";

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = PASS; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 6 — login", () => {
  it("credenciais corretas → sessão com papéis/permissões; audit log de sucesso; last_login atualizado", async () => {
    const r = await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: "127.0.0.1" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.user.roles).toEqual(["admin"]);
    expect(r.user.permissions).toContain("finance.read");
    expect((await db.user.findUniqueOrThrow({ where: { email: EMAIL } })).lastLoginAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "auth.login.success", actorId: r.user.id } })).toBe(1);
  });
  it("senha errada e e-mail inexistente → invalid, sem revelar qual; ambos auditados", async () => {
    expect(await loginWithCredentials({ email: EMAIL, password: "senha-errada-1" }, { ip: "1.1.1.1" })).toEqual({ ok: false, reason: "invalid" });
    expect(await loginWithCredentials({ email: "nao@existe.com", password: "senha-errada-1" }, { ip: "1.1.1.1" })).toEqual({ ok: false, reason: "invalid" });
    expect(await db.auditLog.count({ where: { action: "auth.login.failed" } })).toBe(2);
  });
  it("entrada malformada → invalid sem tocar no banco", async () => {
    expect((await loginWithCredentials({ email: "x", password: "" })).ok).toBe(false);
  });
  it("usuário inativo não entra", async () => {
    await db.user.update({ where: { email: EMAIL }, data: { isActive: false } });
    expect(await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: "2.2.2.2" })).toEqual({ ok: false, reason: "inactive" });
    await db.user.update({ where: { email: EMAIL }, data: { isActive: true } });
  });
  it("rate limit: 11ª tentativa do mesmo ip+e-mail é bloqueada mesmo com senha certa", async () => {
    for (let i = 0; i < 10; i++) await loginWithCredentials({ email: EMAIL, password: "senha-errada-1" }, { ip: "9.9.9.9" });
    const r = await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: "9.9.9.9" });
    expect(r).toEqual({ ok: false, reason: "rate_limited" });
    loginLimiter.reset(`9.9.9.9:${EMAIL}`);
    expect((await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: "9.9.9.9" })).ok).toBe(true);
  });
});
