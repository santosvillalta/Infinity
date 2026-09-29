/**
 * LOGIN DO PAINEL endurecido (banco `_test`). 26A.7: limites por conta, por IP e por IP+conta; mesma resposta para conta
 * existente ou não; auditoria sem inundação. 26C.1 (R-01): o IP vem SÓ de origem confiável (`resolveClientIp`) — trocar
 * X-Forwarded-For não dá tentativas novas, IP forjado não desbloqueia nem vira "confiável" (o bypass por IP foi removido)
 * e o bloqueio da conta é temporário (janela), nunca uma trava permanente.
 * Cada tentativa passa pelo MESMO caminho do Auth.js: headers → resolveClientIp → loginWithCredentials.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { loginWithCredentials, resetAdminLoginLimitsForTests, ADMIN_LOGIN_RATE } from "@/modules/auth/auth.service";
import { resolveClientIp, type ClientIpPolicy } from "@/lib/client-ip";

const EMAIL = "admin@infinity.local"; const PASS = "dev-only-change-me"; const WRONG = "senha-errada-1";
const FANTASMA = "fantasma@infinity.local";
const NONE: ClientIpPolicy = { source: "none", hops: 1 };
const XFF1: ClientIpPolicy = { source: "x-forwarded-for", hops: 1 };   // proxy confiável ACRESCENTA o endereço do par
const REAL = "203.0.113.50";                                            // origem real vista pelo proxy
const used: string[] = [REAL, "203.0.113.8", "198.51.100.77"];

/** Uma tentativa pelo caminho real: headers da requisição → IP resolvido pela política → serviço. */
async function attempt(email: string, password: string, headers: Record<string, string>, policy: ClientIpPolicy) {
  const { ip } = resolveClientIp(new Headers(headers), policy);
  return loginWithCredentials({ email, password }, { ip, userAgent: "vitest" });
}
/** Visitante direto (sem proxy) mandando o X-Forwarded-For que quiser. */
const direct = (spoof: string) => ({ "x-forwarded-for": spoof });
/** Atrás do proxy confiável: o visitante manda `spoof`; o proxy acrescenta a origem REAL. */
const viaProxy = (spoof: string, real = REAL) => ({ "x-forwarded-for": `${spoof}, ${real}` });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = PASS; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });
beforeEach(() => { for (const e of [EMAIL, FANTASMA, "outro-fantasma@infinity.local"]) { resetAdminLoginLimitsForTests(null, e); for (const ip of used) resetAdminLoginLimitsForTests(ip, e); } });
afterEach(() => { vi.useRealTimers(); });

describe("26C.1 — trocar X-Forwarded-For não dá tentativas novas", () => {
  it("sem proxy confiável (padrão): 20 falhas com um XFF diferente a cada vez → conta em espera, até com a senha certa", async () => {
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++)
      expect(await attempt(EMAIL, WRONG, direct(`10.9.${i}.${i}`), NONE)).toEqual({ ok: false, reason: "invalid" });
    expect(await attempt(EMAIL, PASS, direct("1.2.3.4"), NONE)).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("mesma origem real atrás do proxy: XFF 1.1.1.1 / 2.2.2.2 / 3.3.3.3 contam no MESMO limite de IP+conta", async () => {
    const spoofs = ["1.1.1.1", "2.2.2.2", "3.3.3.3"];
    for (let i = 0; i < ADMIN_LOGIN_RATE.ipEmail.max; i++)
      expect((await attempt(EMAIL, WRONG, viaProxy(spoofs[i % 3]), XFF1)).ok).toBe(false);
    // 10 < 20: a conta ainda não estourou — quem barra é o IP+conta da origem REAL, que o prefixo forjado não mudou
    expect(await attempt(EMAIL, PASS, viaProxy("4.4.4.4"), XFF1)).toEqual({ ok: false, reason: "rate_limited" });
    expect((await attempt(EMAIL, PASS, viaProxy("4.4.4.4", "198.51.100.77"), XFF1)).ok).toBe(true);   // outra origem real segue
  });

  it("auditoria grava o IP RESOLVIDO (origem real ou nulo), nunca o valor forjado", async () => {
    await attempt(EMAIL, WRONG, viaProxy("6.6.6.6"), XFF1);
    await attempt(EMAIL, WRONG, direct("7.7.7.7"), NONE);
    const falhas = await db.auditLog.findMany({ where: { action: "auth.login.failed" }, orderBy: { createdAt: "desc" }, take: 2, select: { ip: true } });
    expect(falhas.map((f) => f.ip)).toEqual([null, REAL]);
    expect(await db.auditLog.count({ where: { ip: { in: ["6.6.6.6", "7.7.7.7"] } } })).toBe(0);
  });
});

describe("26C.1 — IP forjado não desbloqueia, não reduz contador e não vira confiável", () => {
  it("o dono já entrou de uma origem; depois do ataque, forjar essa origem NÃO libera a conta", async () => {
    expect((await attempt(EMAIL, PASS, viaProxy("x", "198.51.100.77"), XFF1)).ok).toBe(true);           // login real, auditado
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++) await attempt(EMAIL, WRONG, viaProxy("x", `192.0.2.${i}`), XFF1);
    expect(await attempt(EMAIL, PASS, direct("198.51.100.77"), NONE)).toEqual({ ok: false, reason: "rate_limited" });         // header forjado
    expect(await attempt(EMAIL, PASS, viaProxy("198.51.100.77", REAL), XFF1)).toEqual({ ok: false, reason: "rate_limited" }); // prefixo forjado
    expect(await attempt(EMAIL, PASS, viaProxy("x", "198.51.100.77"), XFF1)).toEqual({ ok: false, reason: "rate_limited" });  // nem a origem real antiga
  });

  it("vários atacantes (origens reais diferentes) contra a MESMA conta → proteção por conta", async () => {
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++)
      expect((await attempt(EMAIL, WRONG, viaProxy("x", `192.0.2.${100 + i}`), XFF1)).ok).toBe(false);
    expect(await attempt(EMAIL, PASS, viaProxy("x", "192.0.2.250"), XFF1)).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("uma origem real contra MUITAS contas → barrada pelo limite de IP para qualquer conta; outra origem segue", async () => {
    for (let i = 0; i < ADMIN_LOGIN_RATE.ip.max; i++) await attempt(`alvo${i}@infinity.local`, WRONG, viaProxy(`5.5.5.${i}`, "203.0.113.8"), XFF1);
    expect(await attempt(EMAIL, PASS, viaProxy("x", "203.0.113.8"), XFF1)).toEqual({ ok: false, reason: "rate_limited" });
    expect((await attempt(EMAIL, PASS, viaProxy("x", "198.51.100.77"), XFF1)).ok).toBe(true);
  });

  it("IP desconhecido NÃO vira balde comum: falhas numa conta não bloqueiam outra conta nem outros visitantes", async () => {
    for (let i = 0; i < ADMIN_LOGIN_RATE.ip.max + 5; i++) await attempt(`spray${i}@infinity.local`, WRONG, direct("0.0.0.0"), NONE);
    expect((await attempt(EMAIL, PASS, {}, NONE)).ok).toBe(true);
  });
});

describe("26C.1 — enumeração e bloqueio temporário (sem DoS permanente)", () => {
  it("conta inexistente e existente: mesmas respostas (inválido; depois o mesmo 'em espera')", async () => {
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++) {
      expect(await attempt(FANTASMA, WRONG, direct("1.1.1.1"), NONE)).toEqual({ ok: false, reason: "invalid" });
      expect(await attempt(EMAIL, WRONG, direct("1.1.1.1"), NONE)).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await attempt(FANTASMA, WRONG, {}, NONE)).toEqual({ ok: false, reason: "rate_limited" });
    expect(await attempt(EMAIL, WRONG, {}, NONE)).toEqual({ ok: false, reason: "rate_limited" });
    expect(await attempt("outro-fantasma@infinity.local", WRONG, {}, NONE)).toEqual({ ok: false, reason: "invalid" });
  });

  it("e-mail normalizado: ADMIN@Infinity.Local e admin@infinity.local contam juntos", async () => {
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++) await attempt(i % 2 ? EMAIL.toUpperCase() : "Admin@Infinity.Local", WRONG, {}, NONE);
    expect(await attempt(EMAIL, PASS, {}, NONE)).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("atacante que só sabe o e-mail: a espera EXPIRA sozinha (15 min) e o dono entra com a senha certa; nada fica gravado", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = new Date("2026-09-29T12:00:00Z"); vi.setSystemTime(t0);
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max + 10; i++) await attempt(EMAIL, WRONG, direct(`8.8.${i}.1`), NONE);
    expect(await attempt(EMAIL, PASS, {}, NONE)).toEqual({ ok: false, reason: "rate_limited" });
    vi.setSystemTime(new Date(t0.getTime() + ADMIN_LOGIN_RATE.accountFailures.windowMs - 1000));
    expect(await attempt(EMAIL, PASS, {}, NONE)).toEqual({ ok: false, reason: "rate_limited" });   // ainda na janela
    vi.setSystemTime(new Date(t0.getTime() + ADMIN_LOGIN_RATE.accountFailures.windowMs + 1000));
    expect((await attempt(EMAIL, PASS, {}, NONE)).ok).toBe(true);                                   // janela venceu → entra
    const u = await db.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(u.isActive).toBe(true);                                                                   // nenhuma trava no banco
  });

  it("login legítimo sem ataque funciona com e sem IP confiável; logins certos repetidos não bloqueiam a origem", async () => {
    expect((await attempt(EMAIL, PASS, {}, NONE)).ok).toBe(true);
    for (let i = 0; i < ADMIN_LOGIN_RATE.ip.max + 5; i++) expect((await attempt(EMAIL, PASS, viaProxy("x"), XFF1)).ok).toBe(true);
  });

  it("bloqueio é auditado UMA vez por janela, não a cada tentativa (atacante não enche a auditoria)", async () => {
    const antes = await db.auditLog.count({ where: { action: "auth.login.rate_limited" } });
    for (let i = 0; i < ADMIN_LOGIN_RATE.accountFailures.max + 15; i++) await attempt(EMAIL, WRONG, direct(`9.9.9.${i}`), NONE);
    expect(await db.auditLog.count({ where: { action: "auth.login.rate_limited" } })).toBe(antes + 1);
  });
});
