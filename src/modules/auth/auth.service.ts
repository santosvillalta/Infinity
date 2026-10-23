import { verify } from "@node-rs/argon2";
import { z } from "zod";
import { spendPasswordTime } from "@/lib/password";
import { createRateLimiter } from "@/lib/rate-limit";
import { audit } from "@/modules/audit/audit.service";
import { findUserWithPermissionsByEmail, touchLastLogin } from "@/modules/users/users.repo";
import type { Permission } from "@config/roles";
import type { SessionUser } from "./rbac";
import { notAnonymized } from "@/lib/anonymized-email";

export const credentialsSchema = z.object({ email: z.string().email().refine(notAnonymized), password: z.string().min(8).max(200) });

/**
 * LIMITES DO LOGIN DO PAINEL (26A.7; 26C.1 — R-01). Tudo temporário (janela), nada de trava permanente na conta:
 *  - CONTA: 20 FALHAS / 15 min vindas de qualquer lugar. Vale SEMPRE, com ou sem IP — é o que impede tentativas
 *    ilimitadas contra um e-mail. Quando estoura, a conta fica em espera até a janela vencer (não há desbloqueio por IP:
 *    estar num IP não prova identidade — o antigo "IP confiável" foi removido no 26C.1).
 *  - IP + conta: 10 tentativas / 15 min · IP: 30 FALHAS / 15 min (password spraying). SÓ com IP de origem CONFIÁVEL
 *    (`lib/client-ip.ts`, `CLIENT_IP_SOURCE`). Sem política (`none`), essas duas camadas são puladas (uma chave comum
 *    bloquearia todos os visitantes juntos); com política, header recusado cai no balde `ip-indisponivel` (R-57), nunca pula.
 *    A camada da conta vale sempre.
 * Resposta de bloqueio é a MESMA para conta existente ou não. Em memória (uma instância). Defesa de verdade contra senha
 * vazada / bloqueio sustentado por atacante: MFA + chave reserva (docs/05-seguranca/SECURITY_HARDENING_PLAN.md).
 */
export const ADMIN_LOGIN_RATE = {
  ipEmail: { max: 10, windowMs: 15 * 60_000 },
  ip: { max: 30, windowMs: 15 * 60_000 },
  accountFailures: { max: 20, windowMs: 15 * 60_000 },
} as const;

export const loginLimiter = createRateLimiter(ADMIN_LOGIN_RATE.ipEmail);
const ipLimiter = createRateLimiter(ADMIN_LOGIN_RATE.ip);
const accountLimiter = createRateLimiter(ADMIN_LOGIN_RATE.accountFailures);
/** 1 registro de "bloqueado" por chave por janela — o atacante não enche a auditoria */
const auditThrottle = createRateLimiter({ max: 1, windowMs: 15 * 60_000 });
const KEY = { ipEmail: (ip: string, e: string) => `${ip}:${e}`, ip: (ip: string) => `admin-login-ip:${ip}`, account: (e: string) => `admin-login-conta:${e}` };

/** Chave da conta: e-mail normalizado (trim + minúsculas + NFKC) — `Admin@X` e `admin@x` contam juntos. */
export const accountKey = (email: string) => email.normalize("NFKC").trim().toLowerCase();

export function resetAdminLoginLimitsForTests(ip: string | null, email: string) {
  const e = accountKey(email);
  accountLimiter.reset(KEY.account(e)); auditThrottle.reset(`rl:${KEY.account(e)}`);
  if (ip) { loginLimiter.reset(KEY.ipEmail(ip, e)); ipLimiter.reset(KEY.ip(ip)); auditThrottle.reset(`rl:${KEY.ipEmail(ip, e)}`); auditThrottle.reset(`rl:${KEY.ip(ip)}`); }
}

export type LoginResult = { ok: true; user: SessionUser } | { ok: false; reason: "invalid" | "inactive" | "rate_limited" };

/**
 * `ctx.ip` = IP de origem CONFIÁVEL (`resolveClientIp`) ou null — o que vai para a AUDITORIA. Nunca passe aqui um header cru.
 * `ctx.limitKey` (R-57) = chave das camadas de IP (`rateLimitIpKey`): com política configurada e header recusado, cai no
 * balde `ip-indisponivel` em vez de pular o limite. Sem `limitKey`, as camadas usam `ip` (compatível com quem já chamava).
 */
export async function loginWithCredentials(raw: unknown, ctx: { ip?: string | null; limitKey?: string | null; userAgent?: string | null } = {}): Promise<LoginResult> {
  const parsed = credentialsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { password } = parsed.data;
  const email = accountKey(parsed.data.email);
  const ip = ctx.ip ?? null;
  const lk = ctx.limitKey !== undefined ? ctx.limitKey : ip;
  // R-82: a auditoria grava a CAMADA que barrou (`conta`/`ip-conta`/`ip`), nunca um pedaço da chave (que pode ser um IP)
  const limited = async (which: string, layer: "conta" | "ip-conta" | "ip") => {
    if (auditThrottle.hit(`rl:${which}`).allowed)
      await audit({ actorType: "system", action: "auth.login.rate_limited", entityType: "user", entityId: null, after: { email, limit: layer }, ip, userAgent: ctx.userAgent });
    return { ok: false as const, reason: "rate_limited" as const };
  };
  // conta: sempre (antes do hash caro). IP+conta conta TODA tentativa; IP conta só FALHAS (um IP compartilhado —
  // escritório/NAT — não é bloqueado por logins CERTOS de várias pessoas). Sem política de IP (`lk` null), as camadas de IP são puladas.
  if (!accountLimiter.peek(KEY.account(email)).allowed) return limited(KEY.account(email), "conta");
  if (lk && !loginLimiter.hit(KEY.ipEmail(lk, email)).allowed) return limited(KEY.ipEmail(lk, email), "ip-conta");
  if (lk && !ipLimiter.peek(KEY.ip(lk)).allowed) return limited(KEY.ip(lk), "ip");
  const user = await findUserWithPermissionsByEmail(email);
  // Mesmo custo de tempo para usuário inexistente (evita enumeração): verifica contra hash dummy.
  const valid = user ? await verify(user.passwordHash, password) : await spendPasswordTime(password);
  if (!user || !valid) {
    accountLimiter.hit(KEY.account(email)); if (lk) ipLimiter.hit(KEY.ip(lk));
    await audit({ actorType: "system", action: "auth.login.failed", entityType: "user", entityId: user?.id ?? null, after: { email }, ip, userAgent: ctx.userAgent });
    return { ok: false, reason: "invalid" };
  }
  if (!user.isActive) return { ok: false, reason: "inactive" };
  if (lk) loginLimiter.reset(KEY.ipEmail(lk, email));
  await touchLastLogin(user.id);
  const roles = user.roles.map((r) => r.role.code);
  const permissions = [...new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)))] as Permission[];
  await audit({ actorType: "user", actorId: user.id, action: "auth.login.success", entityType: "user", entityId: user.id, ip, userAgent: ctx.userAgent });
  return { ok: true, user: { id: user.id, email: user.email, name: user.name, roles, permissions } };
}

export { ARGON2_OPTIONS } from "@/lib/password";
