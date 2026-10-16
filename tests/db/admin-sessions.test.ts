/**
 * B1 (R-02, R-121) — sessão do painel guardada no SERVIDOR (`admin_sessions`): bilhete de uso único para o Auth.js, prazo de
 * 30 min parada e 8 h no total, revogação por saída, troca/redefinição de senha, desativação e "encerrar as outras", e a lista
 * de sessões da própria conta. docs/05-seguranca/R-02_2FA_PAINEL.md §3 e §4.1.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { hashPassword } from "@/lib/password";
import { loadSessionUser } from "@/modules/auth/session-user";
import { resetAdminLoginLimitsForTests } from "@/modules/auth/auth.service";
import { beginAdminLogin } from "@/modules/auth/admin-login.service";
import { consumeLoginTicket, listOwnSessions, resolveAdminSession, revokeOtherOwnSessions, revokeOwnSession, revokeSession } from "@/modules/auth/admin-sessions.service";
import { setSecurityNoticeDispatchForTests } from "@/modules/auth/admin-security-notices";
import * as Users from "@/modules/users/users.service";
import type { SessionUser } from "@/modules/auth/rbac";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const SENHA = "Senha-Forte-Do-Painel-2026!";
let adminId = ""; let atId = ""; let admin: SessionUser;

async function staff(email: string, role: "atendimento" | "financeiro") {
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${email}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return u.id;
}
async function login(email: string, now?: Date) {
  resetAdminLoginLimitsForTests(null, email);
  const r = await beginAdminLogin({ email, password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null, now);
  if (r.kind !== "session") throw new Error(`esperava sessão, veio ${r.kind}`);
  return { ticket: r.ticket, ...(await consumeLoginTicket(r.ticket, now))! };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setSecurityNoticeDispatchForTests(false);
  adminId = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  admin = (await loadSessionUser(adminId))!;                             // ator de serviço (os serviços de usuário não pedem sessão)
  atId = await staff("atendente@exemplo.com", "atendimento");
});
afterAll(async () => { setSecurityNoticeDispatchForTests(true); await truncateAll(); await db.$disconnect(); });

describe("bilhete do Auth.js", () => {
  it("uso único; vence em 2 min; sessão revogada antes do uso não ativa", async () => {
    resetAdminLoginLimitsForTests(null, "atendente@exemplo.com");
    const now = new Date();
    const r = await beginAdminLogin({ email: "atendente@exemplo.com", password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null, now);
    if (r.kind !== "session") throw new Error(r.kind);
    const row = await db.adminSession.findFirstOrThrow({ where: { userId: atId, activatedAt: null } });
    expect(row.ticketHash).not.toContain(r.ticket);                       // só o hash fica no banco
    expect(await consumeLoginTicket(r.ticket, new Date(now.getTime() + 121_000))).toBeNull();
    const r2 = await beginAdminLogin({ email: "atendente@exemplo.com", password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null, now);
    if (r2.kind !== "session") throw new Error(r2.kind);
    const t = await consumeLoginTicket(r2.ticket, now);
    expect(t?.userId).toBe(atId);
    expect(await consumeLoginTicket(r2.ticket, now)).toBeNull();
    const r3 = await beginAdminLogin({ email: "atendente@exemplo.com", password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null, now);
    if (r3.kind !== "session") throw new Error(r3.kind);
    const pendente = await db.adminSession.findFirstOrThrow({ where: { userId: atId, activatedAt: null, revokedAt: null, ticketExpiresAt: { gt: now } } });
    await revokeSession(pendente.id, "user_revoked");
    expect(await consumeLoginTicket(r3.ticket, now)).toBeNull();
  });

  it("dois consumos simultâneos do mesmo bilhete → uma sessão só", async () => {
    resetAdminLoginLimitsForTests(null, "atendente@exemplo.com");
    const r = await beginAdminLogin({ email: "atendente@exemplo.com", password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null);
    if (r.kind !== "session") throw new Error(r.kind);
    const rs = await Promise.all([consumeLoginTicket(r.ticket), consumeLoginTicket(r.ticket), consumeLoginTicket(r.ticket)]);
    expect(rs.filter(Boolean)).toHaveLength(1);
  });
});

describe("prazo da sessão", () => {
  it("parada 30 min deixa de valer (marcada 'idle'); em uso, o 'visto por último' anda no máximo 1 vez por minuto", async () => {
    const t0 = new Date();
    const s = await login("atendente@exemplo.com", t0);
    expect(await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + 20 * 60_000))).not.toBeNull();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).lastSeenAt.getTime()).toBe(t0.getTime() + 20 * 60_000);
    await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + 20 * 60_000 + 30_000));     // < 1 min: não grava
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).lastSeenAt.getTime()).toBe(t0.getTime() + 20 * 60_000);
    // 49 min: 29 min depois do último uso → ainda vale; 81 min: 32 min parado → idle
    expect(await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + 49 * 60_000))).not.toBeNull();
    expect(await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + 81 * 60_000))).toBeNull();
    const row = await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } });
    expect(row.revokeReason).toBe("idle");
    expect(await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + 82 * 60_000))).toBeNull();
  });

  it("8 h desde o login: vence mesmo em uso", async () => {
    const t0 = new Date();
    const s = await login("atendente@exemplo.com", t0);
    for (let m = 25; m < 8 * 60; m += 25) expect(await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + m * 60_000)), `${m} min`).not.toBeNull();
    expect(await resolveAdminSession(atId, s.sessionId, new Date(t0.getTime() + 8 * 60 * 60_000))).toBeNull();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).revokeReason).toBe("expired");
  });

  it("sid de uma pessoa com o id de outra não vale; sem sid (JWT de antes deste deploy) não vale; sid inventado não vale", async () => {
    const s = await login("atendente@exemplo.com");
    expect(await resolveAdminSession(adminId, s.sessionId)).toBeNull();
    expect(await resolveAdminSession(atId, undefined)).toBeNull();
    expect(await resolveAdminSession(atId, null)).toBeNull();
    expect(await resolveAdminSession(atId, "00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(await resolveAdminSession(atId, "nao-e-uuid")).toBeNull();
  });

  it("usuário desativado: a sessão some na hora, mesmo antes da revogação", async () => {
    const id = await staff("temporario@exemplo.com", "atendimento");
    const s = await login("temporario@exemplo.com");
    await db.user.update({ where: { id }, data: { isActive: false } });
    expect(await resolveAdminSession(id, s.sessionId)).toBeNull();
  });
});

describe("revogação (R-121: a sessão antiga não volta)", () => {
  it("trocar a própria senha encerra TODAS as sessões da pessoa no banco (não depende do iat do JWT)", async () => {
    const a = await login("atendente@exemplo.com"); const b = await login("atendente@exemplo.com");
    const NOVA = "Outra-Senha-Forte-2026!!";
    await Users.changeOwnPassword({ id: atId }, { currentPassword: SENHA, newPassword: NOVA, confirmPassword: NOVA });
    expect(await resolveAdminSession(atId, a.sessionId)).toBeNull();
    expect(await resolveAdminSession(atId, b.sessionId)).toBeNull();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: a.sessionId } })).revokeReason).toBe("password_changed");
    await db.user.update({ where: { id: atId }, data: { passwordHash: await hashPassword(SENHA) } });
  });

  it("redefinir a senha de outra pessoa e desativá-la encerram as sessões dela", async () => {
    const a = await login("atendente@exemplo.com");
    await Users.resetUserPassword(admin, atId);
    expect(await resolveAdminSession(atId, a.sessionId)).toBeNull();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: a.sessionId } })).revokeReason).toBe("password_reset");
    await db.user.update({ where: { id: atId }, data: { passwordHash: await hashPassword(SENHA), mustChangePassword: false } });
    const b = await login("atendente@exemplo.com");
    await Users.setUserActive(admin, atId, false);
    await Users.setUserActive(admin, atId, true);
    expect(await resolveAdminSession(atId, b.sessionId)).toBeNull();     // reativar não ressuscita a sessão
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: b.sessionId } })).revokeReason).toBe("deactivated");
  });
});

describe("sessões da própria conta (tela Segurança)", () => {
  it("lista só as da própria conta, ativas, com o aparelho resumido — nunca bilhete, hash ou user-agent inteiro", async () => {
    await db.adminSession.updateMany({ where: { userId: atId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "user_revoked" } });
    const a = await login("atendente@exemplo.com"); const b = await login("atendente@exemplo.com");
    const u = (await resolveAdminSession(atId, a.sessionId))!;
    const lista = await listOwnSessions(u);
    expect(lista.map((x) => x.id).sort()).toEqual([a.sessionId, b.sessionId].sort());
    expect(lista.find((x) => x.id === a.sessionId)).toMatchObject({ current: true, device: "Chrome no Windows" });
    const json = JSON.stringify(lista);
    for (const proibido of ["ticket", "Hash", "AppleWebKit"]) expect(json).not.toContain(proibido);
  });

  it("'Encerrar' só mexe em sessão da própria conta; 'Encerrar as outras' mantém a atual", async () => {
    const finId = await staff("financeiro3@exemplo.com", "financeiro");
    const dele = await login("financeiro3@exemplo.com");
    const a = await login("atendente@exemplo.com"); const b = await login("atendente@exemplo.com"); const c = await login("atendente@exemplo.com");
    const u = (await resolveAdminSession(atId, a.sessionId))!;
    await expect(revokeOwnSession(u, dele.sessionId)).rejects.toThrow(/não encontrad/i);
    expect(await resolveAdminSession(finId, dele.sessionId)).not.toBeNull();
    await revokeOwnSession(u, b.sessionId);
    expect(await resolveAdminSession(atId, b.sessionId)).toBeNull();
    expect(await revokeOtherOwnSessions(u)).toBeGreaterThanOrEqual(1);
    expect(await resolveAdminSession(atId, c.sessionId)).toBeNull();
    expect(await resolveAdminSession(atId, a.sessionId)).not.toBeNull();
    expect(await resolveAdminSession(finId, dele.sessionId)).not.toBeNull();
  });

  it("Sair encerra só a sessão atual", async () => {
    const a = await login("atendente@exemplo.com"); const b = await login("atendente@exemplo.com");
    await revokeSession(a.sessionId, "logout");
    expect(await resolveAdminSession(atId, a.sessionId)).toBeNull();
    expect(await resolveAdminSession(atId, b.sessionId)).not.toBeNull();
  });
});

describe("invariante: pessoa com 2FA nunca fica numa sessão sem o 2º fator", () => {
  it("sessão aberta só com senha + 2FA ativado por fora (ex.: banco) → recusada", async () => {
    const s = await login("atendente@exemplo.com");
    await db.user.update({ where: { id: atId }, data: { totpEnabledAt: new Date(), totpSecret: Buffer.from("x") } });
    expect(await resolveAdminSession(atId, s.sessionId)).toBeNull();
    await db.user.update({ where: { id: atId }, data: { totpEnabledAt: null, totpSecret: null } });
  });
});
