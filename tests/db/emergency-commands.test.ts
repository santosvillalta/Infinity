/**
 * B3 — comandos do plano de emergência (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §4): derrubar TODAS as sessões do painel (no
 * servidor e pelo painel, só administrador) e o resumo da auditoria de segurança (só leitura, sem segredo).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { hashPassword } from "@/lib/password";
import { resetAdminLoginLimitsForTests } from "@/modules/auth/auth.service";
import { beginAdminLogin } from "@/modules/auth/admin-login.service";
import { consumeLoginTicket, resolveAdminSession, revokeAllAdminSessions, revokeAllAdminSessionsAsAdmin } from "@/modules/auth/admin-sessions.service";
import { loadSessionUser } from "@/modules/auth/session-user";
import { ForbiddenError } from "@/modules/auth/rbac";
import { formatSecurityAudit, securityAuditSummary } from "@/modules/ops/security-audit";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const SENHA = "Senha-Forte-Do-Painel-2026!";
let adminId = ""; let atId = ""; let estId = "";

async function staff(email: string, role: "atendimento" | "estoque") {
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${email}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return u.id;
}
async function login(email: string) {
  resetAdminLoginLimitsForTests(null, email);
  const r = await beginAdminLogin({ email, password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null);
  if (r.kind !== "session") throw new Error(r.kind);
  return { ticket: r.ticket, ...(await consumeLoginTicket(r.ticket))! };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  atId = await staff("atendente@exemplo.com", "atendimento");
  estId = await staff("estoque@exemplo.com", "estoque");
  adminId = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("derrubar TODAS as sessões do painel", () => {
  it("no servidor: encerra as sessões abertas de todas as pessoas (inclusive pendentes), audita como sistema com quem fez e quantas", async () => {
    const a = await login("atendente@exemplo.com"); const b = await login("estoque@exemplo.com");
    resetAdminLoginLimitsForTests(null, "atendente@exemplo.com");
    const pendente = await beginAdminLogin({ email: "atendente@exemplo.com", password: SENHA }, { ip: null, limitKey: null, userAgent: UA }, null);
    if (pendente.kind !== "session") throw new Error(pendente.kind);
    const n = await revokeAllAdminSessions({ by: "Eduardo (dono) — alerta de aparelho novo" });
    expect(n).toBe(3);
    expect(await resolveAdminSession(atId, a.sessionId)).toBeNull();
    expect(await resolveAdminSession(estId, b.sessionId)).toBeNull();
    expect(await consumeLoginTicket(pendente.ticket)).toBeNull();
    expect(await db.adminSession.count({ where: { revokedAt: null } })).toBe(0);
    expect(await db.adminSession.count({ where: { revokeReason: "all_sessions" } })).toBe(3);
    const a1 = await db.auditLog.findFirstOrThrow({ where: { action: "auth.sessions.revoked_all" } });
    expect(a1.actorType).toBe("system");
    expect(a1.after).toMatchObject({ count: 3, by: "Eduardo (dono) — alerta de aparelho novo" });
  });

  it("repetir (clique duplo, dois administradores) é seguro: 0 sessões, outra linha de auditoria", async () => {
    expect(await revokeAllAdminSessions({ by: "Teste de repetição" })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "auth.sessions.revoked_all" } })).toBe(2);
  });

  it("no servidor, 'quem — motivo' é obrigatório", async () => {
    await expect(revokeAllAdminSessions({ by: "" })).rejects.toThrow(/quem/i);
    await expect(revokeAllAdminSessions({ by: " x " })).rejects.toThrow(/quem/i);
  });

  it("pelo painel: só administrador (users.write); encerra também a sessão de quem clicou; audita com o usuário", async () => {
    const est = await login("estoque@exemplo.com");
    const atorEstoque = (await resolveAdminSession(estId, est.sessionId))!;
    await expect(revokeAllAdminSessionsAsAdmin(atorEstoque)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await resolveAdminSession(estId, est.sessionId)).not.toBeNull();             // nada foi encerrado
    const admin = (await loadSessionUser(adminId))!;
    const n = await revokeAllAdminSessionsAsAdmin(admin);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(await resolveAdminSession(estId, est.sessionId)).toBeNull();
    const a2 = await db.auditLog.findFirstOrThrow({ where: { action: "auth.sessions.revoked_all", actorId: adminId } });
    expect(a2.actorType).toBe("user");
    expect(a2.after).toMatchObject({ count: n });
  });
});

describe("resumo da auditoria de segurança", () => {
  const T = new Date("2026-10-15T12:00:00Z");
  const h = (n: number) => new Date(T.getTime() + n * 3_600_000);
  beforeAll(async () => {
    await db.auditLog.deleteMany({});
    const rows: { action: string; at: Date; actorId?: string; after?: object; ip?: string | null }[] = [
      { action: "auth.login.success", at: h(1), actorId: adminId },
      { action: "auth.login.failed", at: h(2), after: { email: "tentativa@exemplo.com" } },
      { action: "auth.login.failed", at: h(3), after: { email: "tentativa@exemplo.com" } },
      { action: "auth.login.new_device", at: h(4), actorId: adminId, after: { method: "totp", device: "Chrome no Windows" }, ip: "203.0.113.7" },
      { action: "auth.mfa.locked", at: h(5), after: { failures: 5 } },
      { action: "user.roles.changed", at: h(6), actorId: adminId },
      { action: "refund.requested", at: h(7), actorId: adminId },
      { action: "refund.succeeded", at: h(8) },
      { action: "setting.updated", at: h(9), actorId: adminId, after: { key: "store.whatsapp_number" } },
      { action: "integration.connected", at: h(10), actorId: adminId },
      { action: "order.status.shipped", at: h(11), actorId: adminId },                   // não é de segurança: fica fora
      { action: "auth.login.failed", at: h(-100), after: { email: "antiga@exemplo.com" } }, // fora do período
    ];
    for (const r of rows) await db.auditLog.create({ data: { actorType: r.actorId ? "user" : "system", actorId: r.actorId ?? null, action: r.action, entityType: "user", entityId: r.actorId ?? null,
      after: (r.after ?? undefined) as never, ip: r.ip ?? null, createdAt: r.at } });
  });

  it("conta por ação dentro do período, só ações de segurança; fora do período e operação comum ficam de fora", async () => {
    const s = await securityAuditSummary({ since: h(0), until: h(12) });
    const count = (a: string) => s.groups.flatMap((g) => g.items).find((i) => i.action === a)?.count ?? 0;
    expect(count("auth.login.failed")).toBe(2);
    expect(count("auth.login.new_device")).toBe(1);
    expect(count("auth.mfa.locked")).toBe(1);
    expect(count("user.roles.changed")).toBe(1);
    expect(count("refund.requested")).toBe(1);
    expect(count("refund.succeeded")).toBe(1);
    expect(count("setting.updated")).toBe(1);
    expect(count("integration.connected")).toBe(1);
    expect(count("order.status.shipped")).toBe(0);
    // revisão do #72 (M-2): grupo novo de preços, cupons, frete e orçamentos
    // 2ª revisão do #72 (M-3/M-2): grupos de tentativas erradas e de anomalias de pagamento
    expect(s.groups.map((g) => g.title)).toEqual(["Entradas no painel", "Tentativas erradas (login, código e recuperação)", "Contas, 2FA e sessões", "Dinheiro",
      "Anomalias de pagamento", "Preços, cupons, frete e orçamentos", "Catálogo, pedidos e conversas com clientes", "Loja e integrações"]);   // 3ª revisão (B-6): grupo novo
  });

  it("últimas ocorrências: mais recentes primeiro, com limite POR GRUPO (revisão do #72, M-3); quem agiu, IP confiável e o e-mail digitado", async () => {
    const s = await securityAuditSummary({ since: h(0), until: h(12), limit: 3 });
    expect(s.recent.slice(0, 3).map((r) => r.action)).toEqual(["integration.connected", "setting.updated", "refund.succeeded"]);
    expect(s.recent.filter((r) => r.action === "auth.login.failed").length).toBeLessThanOrEqual(3);
    const full = await securityAuditSummary({ since: h(0), until: h(12) });
    const nd = full.recent.find((r) => r.action === "auth.login.new_device")!;
    expect(nd).toMatchObject({ actor: expect.stringContaining("admin@infinity.local"), ip: "203.0.113.7" });
    expect(full.recent.find((r) => r.action === "auth.login.failed")?.detail).toContain("tentativa@exemplo.com");
  });

  it("texto para o terminal: período, grupos, 'nenhuma' quando vazio, e nada de segredo", async () => {
    const txt = formatSecurityAudit(await securityAuditSummary({ since: h(0), until: h(12) }));
    expect(txt).toMatch(/Auditoria de segurança/);
    expect(txt).toMatch(/Entradas no painel/);
    expect(txt).toMatch(/auth\.login\.failed\s+2/);
    const vazio = formatSecurityAudit(await securityAuditSummary({ since: h(50), until: h(60) }));
    expect(vazio).toMatch(/nenhuma/i);
    for (const proibido of ["passwordHash", "totp_secret", "ticket", "token"]) expect(txt).not.toContain(proibido);
  });
});
