/**
 * Regras PURAS da segurança do painel (B1 — R-02): prazo da sessão, validade da reautenticação, bloqueio progressivo do 2º
 * fator, formato dos códigos de recuperação, papéis com 2FA obrigatório e o rótulo do aparelho. Números em
 * `config/admin-security.ts`; o banco e o relógio ficam com os serviços (`admin-sessions.service.ts`, `admin-mfa.service.ts`).
 */
import { randomInt } from "node:crypto";
import { adminSecurity as C } from "@config/admin-security";
import { ADMIN_ACTIONS } from "@config/admin-actions";

export type SessionVerdict = "ok" | "pending" | "revoked" | "expired" | "idle";

/** Situação de uma sessão do painel num instante. Revogada vence tudo; bilhete não consumido nunca vale. */
export function sessionVerdict(s: { activatedAt: Date | null; revokedAt: Date | null; expiresAt: Date; lastSeenAt: Date }, now: Date): SessionVerdict {
  if (s.revokedAt) return "revoked";
  if (!s.activatedAt) return "pending";
  if (now.getTime() >= s.expiresAt.getTime()) return "expired";
  if (now.getTime() - s.lastSeenAt.getTime() > C.session.idleMinutes * 60_000) return "idle";
  return "ok";
}

/** Grava o "visto por último" no máximo 1 vez por minuto (o painel não escreve no banco a cada requisição). */
export const shouldTouch = (lastSeenAt: Date, now: Date) => now.getTime() - lastSeenAt.getTime() >= C.session.touchEverySeconds * 1000;

export const stepUpRemainingMs = (stepUpAt: Date | null | undefined, now: Date) =>
  stepUpAt ? Math.max(0, stepUpAt.getTime() + C.stepUp.validMinutes * 60_000 - now.getTime()) : 0;
export const stepUpFresh = (stepUpAt: Date | null | undefined, now: Date) => stepUpRemainingMs(stepUpAt, now) > 0;
/** O campo do código fica obrigatório quando a confirmação venceu ou vence logo (a tela não promete o que vai vencer no envio). */
export const stepUpFieldRequired = (stepUpAt: Date | null | undefined, now: Date) => stepUpRemainingMs(stepUpAt, now) < C.stepUp.requireFieldBelowSeconds * 1000;

/** Depois de um erro (contagem JÁ somada): a cada N erros seguidos, bloqueio base × 2^(bloco−1), com teto. Fora disso, null. */
export function lockUntilAfterFailure(failedCount: number, now: Date): Date | null {
  if (failedCount <= 0 || failedCount % C.lock.everyFailures !== 0) return null;
  const block = failedCount / C.lock.everyFailures;
  const minutes = Math.min(C.lock.baseMinutes * 2 ** Math.min(block - 1, 30), C.lock.maxHours * 60);
  return new Date(now.getTime() + minutes * 60_000);
}

const RC_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
/** Códigos de recuperação `xxxxx-xxxxx` (10 caracteres base32 = 50 bits cada), distintos. */
export function generateRecoveryCodes(n: number = C.recovery.count): string[] {
  const out = new Set<string>();
  while (out.size < n) {
    let s = ""; for (let i = 0; i < 10; i++) s += RC_ALPHABET[randomInt(32)];
    out.add(`${s.slice(0, 5)}-${s.slice(5)}`);
  }
  return [...out];
}
/** Forma canônica do que a pessoa digitou (sem espaço/hífen, minúsculas) ou null se não for um código de recuperação. */
export function normalizeRecoveryCode(input: string): string | null {
  const s = input.replace(/[\s-]/g, "").toLowerCase();
  return /^[a-z2-7]{10}$/.test(s) ? s : null;
}
export const looksLikeTotpCode = (input: string) => /^\d{6}$/.test(input.replace(/\s/g, ""));
/** Tem a forma de um código de RECUPERAÇÃO (e não a dos 6 dígitos do aplicativo). */
export const looksLikeRecoveryCode = (input: string) => !looksLikeTotpCode(input) && normalizeRecoveryCode(input) !== null;

/** Mensagem do 2º passo do login para código errado (4ª revisão do #69, B4-4): recuperação errada não manda conferir os 6 dígitos. */
export function loginCodeErrorText(typed: string, attemptsLeft: number): string {
  const base = looksLikeRecoveryCode(typed)
    ? "Código de recuperação incorreto ou já usado. Confira as letras e os números (cada código vale uma vez só)."
    : "Código incorreto. Confira os 6 dígitos do aplicativo (e se a hora do celular está automática).";
  return attemptsLeft > 0 ? `${base} ${attemptsLeft === 1 ? "Resta 1 tentativa" : `Restam ${attemptsLeft} tentativas`}.` : base;
}

/**
 * Permissões de AÇÃO CRÍTICA (revisão do #69, P-1): as das chaves `stepUp` do catálogo — derivado, nunca uma lista solta.
 * Quem tem qualquer uma delas precisa do 2FA; sem ele, a sessão sai sem permissões e leva à ativação.
 */
export const MFA_CRITICAL_PERMISSIONS: ReadonlySet<string> = new Set(Object.values(ADMIN_ACTIONS as Record<string, { stepUp?: true; permission: string | readonly string[] }>)
  .filter((d) => d.stepUp).flatMap((d) => (d.permission === "self" ? [] : typeof d.permission === "string" ? [d.permission] : [...d.permission])));
export const requiresMfa = (permissions: readonly string[]) => permissions.some((p) => MFA_CRITICAL_PERMISSIONS.has(p));

/** "Chrome no Windows": só navegador + sistema (para a lista de sessões e o aviso) — nunca a string inteira do navegador. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) && /Version\//.test(ua) ? "Safari" : null;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux|X11/.test(ua) ? "Linux" : null;
  if (!browser || !os) return "Navegador não identificado";
  return `${browser} no ${os}`;
}
