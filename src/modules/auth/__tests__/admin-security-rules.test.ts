/**
 * B1 (R-02) — regras puras da segurança do painel: prazo da sessão (30 min parada, 8 h no total), validade da reautenticação
 * (5 min), bloqueio progressivo do 2º fator, códigos de recuperação, papéis com 2FA obrigatório e o rótulo do aparelho.
 * docs/05-seguranca/R-02_2FA_PAINEL.md §4.
 */
import { describe, expect, it } from "vitest";
import { adminSecurity } from "@config/admin-security";
import { ADMIN_ACTIONS } from "@config/admin-actions";
import { roles } from "@config/roles";
import { deviceLabel, generateRecoveryCodes, lockUntilAfterFailure, looksLikeTotpCode, MFA_CRITICAL_PERMISSIONS, normalizeRecoveryCode, requiresMfa, sessionVerdict, shouldTouch,
  stepUpFieldRequired, stepUpFresh, stepUpRemainingMs } from "../admin-security-rules";

const T0 = new Date("2026-10-15T12:00:00Z");
const min = (n: number) => new Date(T0.getTime() + n * 60_000);

describe("configuração (os números que o documento promete)", () => {
  it("30 min parada, 8 h no total, reautenticação 5 min, desafio 5 min/5 tentativas, bloqueio a cada 5 erros (15 min, teto 24 h), 10 códigos", () => {
    expect(adminSecurity.session).toMatchObject({ idleMinutes: 30, absoluteHours: 8 });
    expect(adminSecurity.stepUp.validMinutes).toBe(5);
    expect(adminSecurity.challenge).toMatchObject({ minutes: 5, maxAttempts: 5 });
    expect(adminSecurity.lock).toMatchObject({ everyFailures: 5, baseMinutes: 15, maxHours: 24 });
    expect(adminSecurity.recovery.count).toBe(10);
    expect(adminSecurity.stepUp.maxFailuresPerSession).toBe(5);              // revisão do #69 (P-5); a lista de papéis saiu (P-1)
  });
});

describe("sessão: situação", () => {
  const base = { activatedAt: T0, revokedAt: null, expiresAt: min(8 * 60), lastSeenAt: T0 };
  it("em uso → ok; 30 min parada → idle (29:59 ainda ok)", () => {
    expect(sessionVerdict(base, min(10))).toBe("ok");
    expect(sessionVerdict(base, new Date(min(30).getTime() - 1000))).toBe("ok");
    expect(sessionVerdict(base, new Date(min(30).getTime() + 1000))).toBe("idle");
  });
  it("8 h desde o login → expired, mesmo em uso", () => {
    expect(sessionVerdict({ ...base, lastSeenAt: min(8 * 60 - 1) }, min(8 * 60))).toBe("expired");
  });
  it("revogada vence tudo; não ativada (bilhete não consumido) nunca vale", () => {
    expect(sessionVerdict({ ...base, revokedAt: min(1) }, min(2))).toBe("revoked");
    expect(sessionVerdict({ ...base, activatedAt: null }, min(0))).toBe("pending");
  });
  it("atualiza o 'visto por último' no máximo 1 vez por minuto", () => {
    expect(shouldTouch(T0, new Date(T0.getTime() + 59_000))).toBe(false);
    expect(shouldTouch(T0, new Date(T0.getTime() + 60_000))).toBe(true);
  });
});

describe("reautenticação (step-up)", () => {
  it("vale 5 min depois do código; sem código nunca vale", () => {
    expect(stepUpFresh(T0, min(4.9))).toBe(true);
    expect(stepUpFresh(T0, min(5))).toBe(false);
    expect(stepUpFresh(null, T0)).toBe(false);
    expect(stepUpRemainingMs(T0, min(2))).toBe(3 * 60_000);
    expect(stepUpRemainingMs(T0, min(9))).toBe(0);
  });
  it("o campo do código fica obrigatório quando faltam menos de 90 s (a página não promete o que vai vencer no envio)", () => {
    expect(stepUpFieldRequired(T0, min(3))).toBe(false);
    expect(stepUpFieldRequired(T0, new Date(min(5).getTime() - 89_000))).toBe(true);
    expect(stepUpFieldRequired(null, T0)).toBe(true);
  });
});

describe("bloqueio progressivo do 2º fator", () => {
  it("a cada 5 erros seguidos: 15, 30, 60 … minutos, teto de 24 h; fora dos múltiplos de 5, sem bloqueio novo", () => {
    expect(lockUntilAfterFailure(4, T0)).toBeNull();
    expect(lockUntilAfterFailure(5, T0)).toEqual(min(15));
    expect(lockUntilAfterFailure(6, T0)).toBeNull();
    expect(lockUntilAfterFailure(10, T0)).toEqual(min(30));
    expect(lockUntilAfterFailure(15, T0)).toEqual(min(60));
    expect(lockUntilAfterFailure(40, T0)).toEqual(min(24 * 60));     // 15 × 2^7 = 1920 min > 24 h → teto
    expect(lockUntilAfterFailure(500, T0)).toEqual(min(24 * 60));
  });
});

describe("códigos de recuperação", () => {
  it("10 códigos distintos no formato xxxxx-xxxxx (50 bits cada)", () => {
    const c = generateRecoveryCodes(10);
    expect(c).toHaveLength(10);
    expect(new Set(c).size).toBe(10);
    for (const x of c) expect(x).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
  });
  it("normaliza o que a pessoa digita (maiúsculas, espaços, sem hífen); recusa o que não é código", () => {
    expect(normalizeRecoveryCode(" ABCDE-FGHIJ ")).toBe("abcdefghij");
    expect(normalizeRecoveryCode("abcde fghij")).toBe("abcdefghij");
    expect(normalizeRecoveryCode("abcdefghij")).toBe("abcdefghij");
    for (const x of ["123456", "abcde-fghi", "abcde-fghij1", "abcde-fgh1j", ""]) expect(normalizeRecoveryCode(x), x).toBeNull();
  });
  it("código do aplicativo = 6 dígitos (com ou sem espaço no meio)", () => {
    expect(looksLikeTotpCode("123456")).toBe(true);
    expect(looksLikeTotpCode("123 456")).toBe(true);
    for (const x of ["12345", "1234567", "abcde-fghij", "12a456"]) expect(looksLikeTotpCode(x), x).toBe(false);
  });
});

describe("papéis e aparelho", () => {
  it("revisão do #69 (P-1): 2FA obrigatório para quem tem QUALQUER permissão de ação crítica — derivado das chaves stepUp do catálogo", () => {
    for (const r of ["admin", "financeiro", "estoque", "atendimento"] as const) expect(requiresMfa(roles[r]), r).toBe(true);
    expect(requiresMfa([])).toBe(false);
    expect(requiresMfa(["orders.read", "finance.read", "audit.read", "products.read"])).toBe(false);
    for (const [key, d] of Object.entries(ADMIN_ACTIONS) as [string, { stepUp?: true; permission: string | readonly string[] }][]) {
      if (!d.stepUp) continue;
      const perms = d.permission === "self" ? [] : typeof d.permission === "string" ? [d.permission] : [...d.permission];
      for (const p of perms) expect(MFA_CRITICAL_PERMISSIONS.has(p), `${key} → ${p}`).toBe(true);
    }
    expect((adminSecurity as Record<string, unknown>).mfaRequiredRoles).toBeUndefined();     // nada de lista solta de papéis
  });
  it("rótulo do aparelho: navegador + sistema, nunca a string inteira; desconhecido vira texto neutro", () => {
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36")).toBe("Chrome no Windows");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari no iPhone");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36")).toBe("Chrome no Android");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0")).toBe("Edge no Mac");
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0")).toBe("Firefox no Linux");
    expect(deviceLabel(null)).toBe("Navegador não identificado");
    expect(deviceLabel("curl/8.0")).toBe("Navegador não identificado");
  });
});

describe("mensagem do 2º passo do login (4ª revisão do #69, B4-4)", () => {
  it("código de RECUPERAÇÃO errado não manda conferir os 6 dígitos do aplicativo", async () => {
    const { loginCodeErrorText } = await import("../admin-security-rules");
    const r = loginCodeErrorText("aaaaa-bbbbb", 3);
    expect(r).toMatch(/código de recuperação/i);
    expect(r).not.toMatch(/6 dígitos/);
    expect(r).toMatch(/Restam 3 tentativas/);
    const t = loginCodeErrorText("123 456", 1);
    expect(t).toMatch(/6 dígitos/);
    expect(t).toMatch(/Resta 1 tentativa\./);
    expect(loginCodeErrorText("123456", 0)).not.toMatch(/Resta/);
  });
});
