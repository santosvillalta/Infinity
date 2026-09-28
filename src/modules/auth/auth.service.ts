import { verify } from "@node-rs/argon2";
import { z } from "zod";
import { db } from "@/lib/db";
import { spendPasswordTime } from "@/lib/password";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { findUserWithPermissionsByEmail, touchLastLogin } from "@/modules/users/users.repo";
import type { Permission } from "@config/roles";
import type { SessionUser } from "./rbac";

export const credentialsSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(200) });

/**
 * LIMITES DO LOGIN DO PAINEL (26A.7 — defesa combinada, tudo temporário, nada de bloqueio permanente):
 *  - IP + conta: 10 tentativas / 15 min (adivinhação direta);
 *  - IP: 30 FALHAS / 15 min (um IP testando muitas contas — password spraying);
 *  - CONTA: 20 FALHAS / 15 min vindas de qualquer IP (ataque distribuído). Quando estoura, só passa quem vem de um IP
 *    que JÁ entrou com sucesso nessa conta nos últimos 30 dias (lido da auditoria) — assim quem conhece o e-mail do
 *    admin não consegue trancar o admin real, que costuma entrar do mesmo lugar (e continua sujeito ao limite IP+conta).
 * Resposta de bloqueio é a MESMA para conta existente ou não. Em memória: várias instâncias não compartilham (risco
 * registrado em docs/THREAT_MODEL_ADMIN.md). A defesa de verdade contra credencial vazada é MFA (recomendado, não implementado).
 */
export const ADMIN_LOGIN_RATE = {
  ipEmail: { max: 10, windowMs: 15 * 60_000 },
  ip: { max: 30, windowMs: 15 * 60_000 },
  accountFailures: { max: 20, windowMs: 15 * 60_000 },
  trustedIpDays: 30,
} as const;
export const loginLimiter = createRateLimiter(ADMIN_LOGIN_RATE.ipEmail);
const ipLimiter = createRateLimiter(ADMIN_LOGIN_RATE.ip);
const accountLimiter = createRateLimiter(ADMIN_LOGIN_RATE.accountFailures);
/** 1 registro de "bloqueado" por chave por janela — o atacante não enche a auditoria */
const auditThrottle = createRateLimiter({ max: 1, windowMs: 15 * 60_000 });
const KEY = { ipEmail: (ip: string, e: string) => `${ip}:${e}`, ip: (ip: string) => `admin-login-ip:${ip}`, account: (e: string) => `admin-login-conta:${e}` };

export function resetAdminLoginLimitsForTests(ip: string, email: string) {
  const e = email.toLowerCase();
  loginLimiter.reset(KEY.ipEmail(ip, e)); ipLimiter.reset(KEY.ip(ip)); accountLimiter.reset(KEY.account(e));
  auditThrottle.reset(`rl:${KEY.ipEmail(ip, e)}`); auditThrottle.reset(`rl:${KEY.ip(ip)}`); auditThrottle.reset(`rl:${KEY.account(e)}`);
}

/** IP que já entrou com sucesso nesta conta recentemente (auditoria `auth.login.success`). */
async function isTrustedIp(email: string, ip: string | null) {
  if (!ip) return false;
  const since = new Date(Date.now() - ADMIN_LOGIN_RATE.trustedIpDays * 86_400_000);
  const u = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!u) return false;
  return (await db.auditLog.count({ where: { action: "auth.login.success", actorId: u.id, ip, createdAt: { gte: since } } })) > 0;
}

export type LoginResult = { ok: true; user: SessionUser } | { ok: false; reason: "invalid" | "inactive" | "rate_limited" };

export async function loginWithCredentials(raw: unknown, ctx: { ip?: string | null; userAgent?: string | null } = {}): Promise<LoginResult> {
  const parsed = credentialsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { password } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase();                          // conta normalizada: Admin@X = admin@x
  const ip = ctx.ip ?? "?";
  const limited = async (which: string) => {
    if (auditThrottle.hit(`rl:${which}`).allowed)
      await audit({ actorType: "system", action: "auth.login.rate_limited", entityType: "user", entityId: null, after: { email, limit: which.split(":")[0] }, ip: ctx.ip, userAgent: ctx.userAgent });
    return { ok: false as const, reason: "rate_limited" as const };
  };
  // IP+conta conta TODA tentativa (antes do hash caro); IP e conta contam só FALHAS (abaixo) — um IP compartilhado
  // (escritório, NAT) não é bloqueado por logins CERTOS de várias pessoas
  if (!loginLimiter.hit(KEY.ipEmail(ip, email)).allowed) return limited(KEY.ipEmail(ip, email));
  if (!ipLimiter.peek(KEY.ip(ip)).allowed) return limited(KEY.ip(ip));
  if (!accountLimiter.peek(KEY.account(email)).allowed && !(await isTrustedIp(email, ctx.ip ?? null))) return limited(KEY.account(email));

  const user = await findUserWithPermissionsByEmail(email);
  // Mesmo custo de tempo para usuário inexistente (evita enumeração): verifica contra hash dummy.
  const valid = user ? await verify(user.passwordHash, password) : await spendPasswordTime(password);
  if (!user || !valid) {
    accountLimiter.hit(KEY.account(email)); ipLimiter.hit(KEY.ip(ip));
    await audit({ actorType: "system", action: "auth.login.failed", entityType: "user", entityId: user?.id ?? null, after: { email }, ip: ctx.ip, userAgent: ctx.userAgent });
    return { ok: false, reason: "invalid" };
  }
  if (!user.isActive) return { ok: false, reason: "inactive" };
  loginLimiter.reset(KEY.ipEmail(ip, email));
  await touchLastLogin(user.id);
  const roles = user.roles.map((r) => r.role.code);
  const permissions = [...new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)))] as Permission[];
  await audit({ actorType: "user", actorId: user.id, action: "auth.login.success", entityType: "user", entityId: user.id, ip: ctx.ip, userAgent: ctx.userAgent });
  return { ok: true, user: { id: user.id, email: user.email, name: user.name, roles, permissions } };
}

export { ARGON2_OPTIONS } from "@/lib/password";
