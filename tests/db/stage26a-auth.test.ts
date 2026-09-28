/**
 * Etapa 26A.7 — LOGIN DO PAINEL endurecido (banco `_test`): limite por IP+conta, por IP (falhas) e por CONTA (falhas de
 * qualquer IP), sem permitir que quem conhece o e-mail tranque o admin real (IP que já entrou continua passando);
 * mesma resposta para conta existente ou não; auditoria de bloqueio sem inundação; e-mail normalizado.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { loginWithCredentials, resetAdminLoginLimitsForTests, ADMIN_LOGIN_RATE } from "@/modules/auth/auth.service";

const EMAIL = "admin@infinity.local"; const PASS = "dev-only-change-me"; const WRONG = "senha-errada-1";
const HOME_IP = "10.0.0.1";
const ips: string[] = [];
const ipN = (n: number) => { const ip = `198.51.100.${n}`; ips.push(ip); return ip; };

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = PASS; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });
beforeEach(() => { for (const ip of [...ips, HOME_IP, "203.0.113.7", "203.0.113.8"]) for (const e of [EMAIL, "fantasma@infinity.local"]) resetAdminLoginLimitsForTests(ip, e); });

describe("26A.7 — login do painel: ataque distribuído sem trancar o admin real", () => {
  it("20 falhas de IPs diferentes na MESMA conta → IP novo bloqueado (mesmo com a senha certa); IP que já entrou passa", async () => {
    expect((await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: HOME_IP })).ok).toBe(true);   // admin real entra de casa
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++)
      expect((await loginWithCredentials({ email: EMAIL, password: WRONG }, { ip: ipN(i) })).ok).toBe(false);
    expect(await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: ipN(99) })).toEqual({ ok: false, reason: "rate_limited" });
    const casa = await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: HOME_IP });
    expect(casa.ok).toBe(true);                                                                     // não trancou o admin real
  });

  it("conta INEXISTENTE se comporta igual (mesma resposta de bloqueio — sem enumeração)", async () => {
    const fantasma = "fantasma@infinity.local";
    for (let i = 1; i <= ADMIN_LOGIN_RATE.accountFailures.max; i++) await loginWithCredentials({ email: fantasma, password: WRONG }, { ip: ipN(100 + i) });
    expect(await loginWithCredentials({ email: fantasma, password: WRONG }, { ip: ipN(150) })).toEqual({ ok: false, reason: "rate_limited" });
    expect(await loginWithCredentials({ email: "outro-fantasma@infinity.local", password: WRONG }, { ip: ipN(151) })).toEqual({ ok: false, reason: "invalid" });
  });

  it("e-mail normalizado: ADMIN@Infinity.Local conta no MESMO limite da conta", async () => {
    for (let i = 1; i <= ADMIN_LOGIN_RATE.ipEmail.max; i++) await loginWithCredentials({ email: i % 2 ? EMAIL.toUpperCase() : EMAIL, password: WRONG }, { ip: "203.0.113.7" });
    expect(await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: "203.0.113.7" })).toEqual({ ok: false, reason: "rate_limited" });
  });
});

describe("26A.7 — login do painel: password spraying e auditoria", () => {
  it("um IP falhando em MUITAS contas é bloqueado para qualquer conta; outro IP segue normal", async () => {
    const ip = "203.0.113.8";
    for (let i = 0; i < ADMIN_LOGIN_RATE.ip.max; i++) await loginWithCredentials({ email: `alvo${i}@infinity.local`, password: WRONG }, { ip });
    expect(await loginWithCredentials({ email: EMAIL, password: PASS }, { ip })).toEqual({ ok: false, reason: "rate_limited" });
    expect((await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: HOME_IP })).ok).toBe(true);
  });

  it("logins CERTOS repetidos do mesmo IP (escritório/NAT) não bloqueiam o IP", async () => {
    for (let i = 0; i < ADMIN_LOGIN_RATE.ip.max + 5; i++) expect((await loginWithCredentials({ email: EMAIL, password: PASS }, { ip: HOME_IP })).ok).toBe(true);
  });

  it("bloqueio é auditado UMA vez por janela, não a cada tentativa (atacante não enche a auditoria)", async () => {
    const ip = ipN(200);
    const antes = await db.auditLog.count({ where: { action: "auth.login.rate_limited" } });
    for (let i = 0; i < ADMIN_LOGIN_RATE.ipEmail.max + 15; i++) await loginWithCredentials({ email: EMAIL, password: WRONG }, { ip });
    expect(await db.auditLog.count({ where: { action: "auth.login.rate_limited" } })).toBe(antes + 1);
  });

  it("bloqueio é temporário: nada fica gravado como trava permanente na conta", async () => {
    const u = await db.user.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(u.isActive).toBe(true);                                                                   // nenhuma trava no banco
  });
});
