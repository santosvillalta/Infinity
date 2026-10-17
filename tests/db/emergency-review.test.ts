/**
 * B3 — correções da revisão completa do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §8), no banco: o resumo da auditoria
 * com o ESCRITOR real (campo da Empresa, preço), últimas ocorrências por grupo, texto limpo e sem segredo, datas do comando; o
 * "Encerrar todas" que consome desafios abertos e esquece aparelhos (e por pessoa nas revogações), a sessão de quem clicou e a
 * concorrência. Relógio injetado nos serviços de login.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx as store, setupStore } from "./helpers/stage25";
import { hashPassword } from "@/lib/password";
import { resetAdminLoginLimitsForTests } from "@/modules/auth/auth.service";
import { beginAdminLogin, completeAdminLogin } from "@/modules/auth/admin-login.service";
import { consumeLoginTicket, resolveAdminSession, revokeAllAdminSessions, revokeAllAdminSessionsAsAdmin } from "@/modules/auth/admin-sessions.service";
import { confirmMfaEnrollment, startMfaEnrollment } from "@/modules/auth/admin-mfa.service";
import { loadSessionUser } from "@/modules/auth/session-user";
import { totpCode } from "@/modules/auth/totp";
import { changeOwnPassword } from "@/modules/users/users.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { formatSecurityAudit, parseAuditPeriod, securityAuditSummary } from "@/modules/ops/security-audit";

const SENHA = "Senha-Forte-Do-Painel-2026!";
const C = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
let n = 0;
let adminId = "";

async function staff(role: "admin" | "estoque", name = `Pessoa ${n + 1}`) {
  const email = `${role}.emerg${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
/** Pessoa com 2FA ativo e o aparelho conhecido dela. */
async function withMfa(role: "admin" | "estoque") {
  const p = await staff(role);
  const now = tick();
  resetAdminLoginLimitsForTests(null, p.email);
  const b = await beginAdminLogin({ email: p.email, password: SENHA }, C, null, now);
  if (b.kind !== "session") throw new Error(b.kind);
  const t = (await consumeLoginTicket(b.ticket, now))!;
  const u = (await resolveAdminSession(t.userId, t.sessionId, now))!;
  const { secret } = await startMfaEnrollment(u, now);
  await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
  return { ...p, secret, device: b.deviceToken };
}
async function challenge(p: { email: string }, device: string | null, now = tick()) {
  resetAdminLoginLimitsForTests(null, p.email);
  const b = await beginAdminLogin({ email: p.email, password: SENHA }, C, device, now);
  if (b.kind !== "second_factor") throw new Error(b.kind);
  return b.challengeToken;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await setupStore();
  adminId = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("M-4 — 'Encerrar todas' é uma barreira: desafios abertos e aparelhos conhecidos", () => {
  it("login no meio (desafio do código aberto antes) é recusado depois do 'Encerrar todas'", async () => {
    const p = await withMfa("admin");
    const token = await challenge(p, p.device);
    await revokeAllAdminSessions({ by: "Teste — desafio de reserva" });
    const now = tick();
    expect(await completeAdminLogin(token, totpCode(p.secret, now.getTime()), C, p.device, now)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
  });

  it("o mesmo navegador volta como APARELHO NOVO depois do 'Encerrar todas'", async () => {
    const p = await withMfa("admin");
    const t1 = tick();
    const c1 = await completeAdminLogin(await challenge(p, p.device, t1), totpCode(p.secret, t1.getTime()), C, p.device, t1);
    expect(c1).toMatchObject({ kind: "session", newDevice: false });
    await revokeAllAdminSessions({ by: "Teste — esquecer aparelhos" });
    const t2 = tick();
    const c2 = await completeAdminLogin(await challenge(p, p.device, t2), totpCode(p.secret, t2.getTime()), C, p.device, t2);
    expect(c2).toMatchObject({ kind: "session", newDevice: true });
  });

  it("por pessoa: trocar a própria senha também recusa o login no meio daquela pessoa", async () => {
    const p = await withMfa("admin");
    const token = await challenge(p, p.device);
    await changeOwnPassword({ id: p.id }, { currentPassword: SENHA, newPassword: "Outra-Senha-Forte-2026!x", confirmPassword: "Outra-Senha-Forte-2026!x" });
    const now = tick();
    expect(await completeAdminLogin(token, totpCode(p.secret, now.getTime()), C, p.device, now)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
  });
});

describe("M-7 — sessão de quem clicou e concorrência", () => {
  it("pelo painel, a sessão do PRÓPRIO administrador que clicou também cai", async () => {
    const p = await withMfa("admin");
    const now = tick();
    const c = await completeAdminLogin(await challenge(p, p.device, now), totpCode(p.secret, now.getTime()), C, p.device, now);
    if (c.kind !== "session") throw new Error(c.kind);
    const t = (await consumeLoginTicket(c.ticket, now))!;
    const eu = (await resolveAdminSession(t.userId, t.sessionId, now))!;
    await revokeAllAdminSessionsAsAdmin(eu);
    expect(await resolveAdminSession(t.userId, t.sessionId, now)).toBeNull();
  });

  it("dois 'Encerrar todas' ao mesmo tempo: cada sessão encerrada uma vez, as duas ações auditadas", async () => {
    const a = await staff("estoque"); const b = await staff("estoque");
    for (const p of [a, b]) {
      resetAdminLoginLimitsForTests(null, p.email);
      const r = await beginAdminLogin({ email: p.email, password: SENHA }, C, null, tick());
      if (r.kind !== "session") throw new Error(r.kind);
      await consumeLoginTicket(r.ticket);
    }
    const abertas = await db.adminSession.count({ where: { revokedAt: null } });
    const antes = await db.auditLog.count({ where: { action: "auth.sessions.revoked_all" } });
    const [x, y] = await Promise.all([revokeAllAdminSessions({ by: "Teste — clique 1" }), revokeAllAdminSessions({ by: "Teste — clique 2" })]);
    expect(x + y).toBe(abertas);
    expect(await db.auditLog.count({ where: { action: "auth.sessions.revoked_all" } })).toBe(antes + 2);
  });
});

describe("resumo da auditoria (M-1, M-2, M-3, B-1, B-8)", () => {
  it("M-1: com o escritor real, o resumo diz QUAL campo da Empresa mudou", async () => {
    const dono = (await loadSessionUser(adminId))!;
    const since = new Date(Date.now() - 60_000);
    await updateSetting(dono, "store.whatsapp_number", "5511999990000");
    const s = await securityAuditSummary({ since, until: new Date(Date.now() + 60_000) });   // relógio do banco (Docker) × do Windows: folga no fim do período
    expect(s.recent.find((r) => r.action === "setting.updated")?.detail).toBe("campo: store.whatsapp_number");
  });

  it("M-2: mudar um preço (escritor real) aparece no grupo de preços — não some do resumo", async () => {
    const dono = (await loadSessionUser(adminId))!;
    const since = new Date(Date.now() - 60_000);
    await setChannelPrice(dono, { channelCode: "site", offerId: store.off100, regularPriceCents: 1 });
    const s = await securityAuditSummary({ since, until: new Date(Date.now() + 60_000) });   // relógio do banco (Docker) × do Windows: folga no fim do período
    const g = s.groups.find((x) => /Preços/.test(x.title));
    expect(g?.items.map((i) => i.action).some((a) => a.startsWith("price."))).toBe(true);
  });

  it("M-3: 100 logins errados não escondem a criação de um usuário nas últimas ocorrências (por grupo)", async () => {
    const T = new Date("2026-11-01T12:00:00Z");
    await db.auditLog.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ actorType: "system" as const, action: "auth.login.failed", entityType: "user", after: { email: `robo${i}@exemplo.com` },
      createdAt: new Date(T.getTime() + 60_000 + i * 1000) })) });
    await db.auditLog.create({ data: { actorType: "user", actorId: adminId, action: "user.created", entityType: "user", createdAt: T } });
    const s = await securityAuditSummary({ since: new Date(T.getTime() - 1000), until: new Date(T.getTime() + 3_600_000), limit: 10 });
    expect(s.recent.some((r) => r.action === "user.created")).toBe(true);
    expect(s.recent.filter((r) => r.action === "auth.login.failed").length).toBeLessThanOrEqual(10);
  });

  it("B-1 e sentinela: nome com caracteres de controle sai limpo; segredo em before/after/userAgent nunca aparece", async () => {
    const T = new Date("2026-11-05T12:00:00Z");
    const hostil = await staff("estoque", "Fulano\u001b[2K\rAdministrador Legítimo");
    const SENTINELA = "SENTINELA-SEGREDO-9f3a";
    await db.auditLog.create({ data: { actorType: "user", actorId: hostil.id, action: "user.roles.changed", entityType: "user", createdAt: T,
      before: { token: SENTINELA }, after: { secret: SENTINELA }, userAgent: SENTINELA } });
    const txt = formatSecurityAudit(await securityAuditSummary({ since: new Date(T.getTime() - 1000), until: new Date(T.getTime() + 1000) }));
    expect(txt).toContain("Fulano");
    expect(txt).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    expect(txt).not.toContain(SENTINELA);
  });

  it("B-8: ação do sistema mostra POR QUEM foi feita (o 'quem — motivo' gravado)", async () => {
    const T = new Date("2026-11-06T12:00:00Z");
    await db.auditLog.create({ data: { actorType: "system", action: "auth.sessions.revoked_all", entityType: "admin_session", createdAt: T, after: { count: 2, by: "Eduardo (dono) — alerta" } } });
    const s = await securityAuditSummary({ since: new Date(T.getTime() - 1000), until: new Date(T.getTime() + 1000) });
    expect(s.recent.find((r) => r.action === "auth.sessions.revoked_all")?.actor).toBe("sistema (por: Eduardo (dono) — alerta)");
  });
});

describe("B-7 — datas do comando", () => {
  const now = new Date("2026-10-16T15:00:00Z");
  it("aceita --horas, --desde/--ate e --limite; recusa data inexistente, fim antes do início e --horas junto de --desde", () => {
    expect(parseAuditPeriod(["--horas", "72"], now)).toMatchObject({ since: new Date(now.getTime() - 72 * 3_600_000) });
    expect(parseAuditPeriod(["--desde", "2026-10-15", "--ate", "2026-10-16", "--limite", "20"], now)).toMatchObject({ limit: 20 });
    for (const bad of [["--desde", "2026-13-45"], ["--desde", "2026-02-30"], ["--desde", "2026-10-16", "--ate", "2026-10-15"], ["--horas", "72", "--desde", "2026-10-15"], ["--horas", "x"], ["--limite", "0"]])
      expect(parseAuditPeriod(bad, now), bad.join(" ")).toMatchObject({ error: expect.any(String) });
  });
});
