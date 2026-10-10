/**
 * R-33 — os limitadores da LOJA (entrar/cadastro/recuperar senha, consulta de pedido, checkout, endereço, frete do produto,
 * busca, sugestões, analytics) liam o 1º valor do X-Forwarded-For, que o VISITANTE escreve: trocar esse valor a cada
 * tentativa renovava a cota por IP; sem proxy, todos caíam na mesma chave "local" e um visitante trancava os outros.
 * Agora todos usam a chave de origem CONFIÁVEL (`trustedRequestIp` → `rateLimitIpKey`, política CLIENT_IP_SOURCE).
 * R-57 — o login do PAINEL pulava o limite por IP quando o header era recusado (`resolveClientIp` → null) mesmo COM
 * política: agora o limite usa `rateLimitIpKey` (balde `ip-indisponivel`), e a auditoria continua com o IP resolvido.
 * `next/headers` e `next/navigation` são substituídos — nada mais.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const req = { h: {} as Record<string, string> };
vi.mock("next/headers", () => ({
  headers: async () => new Headers(req.h),
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` }); } }));

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { env } = await import("@config/env");
const { customerAccount } = await import("@config/customer-account");
const { forgotPasswordAction } = await import("@/app/(storefront)/entrar/actions");
const { requestOrderCodeAction } = await import("@/app/(storefront)/meus-pedidos/actions");
const { ADMIN_LOGIN_RATE, loginWithCredentials } = await import("@/modules/auth/auth.service");

const policy = env as { CLIENT_IP_SOURCE: string; TRUSTED_PROXY_HOPS: number };
const saved = { CLIENT_IP_SOURCE: policy.CLIENT_IP_SOURCE, TRUSTED_PROXY_HOPS: policy.TRUSTED_PROXY_HOPS };
const PROXY_VE = "203.0.113.50";                                   // o que o proxy confiável acrescenta (o par real)
let seq = 0;
const email = () => `r33-${Date.now()}-${++seq}@exemplo.com`;        // e-mail novo a cada tentativa: isola a camada de IP
const spoof = () => `198.51.100.${(++seq % 250) + 1}`;               // o que o visitante escreve à esquerda

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
afterAll(async () => { Object.assign(policy, saved); req.h = {}; await truncateAll(); await db.$disconnect(); });

/** roda `n` tentativas e devolve em qual (1-based) veio o primeiro "limitado", ou null */
async function firstLimited(n: number, attempt: () => Promise<{ ok: boolean; error?: string }>) {
  for (let i = 1; i <= n; i++) { const r = await attempt(); if (!r.ok && /Muit/.test(r.error ?? "")) return i; }
  return null;
}
function withPolicy(source: "none" | "x-forwarded-for", hops = 1) { Object.assign(policy, { CLIENT_IP_SOURCE: source, TRUSTED_PROXY_HOPS: hops }); }

describe("R-33 — trocar o 1º valor do X-Forwarded-For não renova a cota por IP", () => {
  const max = customerAccount.rate.resetPerIp.max;

  it("esqueci minha senha: com política (1 salto), o limite por IP vale para o par real, não para o valor forjado", async () => {
    withPolicy("x-forwarded-for");
    const at = await firstLimited(max + 1, () => { req.h = { "x-forwarded-for": `${spoof()}, ${PROXY_VE}` }; return forgotPasswordAction(email()); });
    expect(at).toBe(max + 1);
  });

  it("consulta de pedido sem conta: idem (cota de pedir código por IP)", async () => {
    withPolicy("x-forwarded-for");
    req.h = { "x-forwarded-for": `${spoof()}, 203.0.113.51` };
    const reqMax = customerAccount.rate.requestPerIp.max;
    const at = await firstLimited(reqMax + 1, () => { req.h = { "x-forwarded-for": `${spoof()}, 203.0.113.51` }; return requestOrderCodeAction("1", email()); });
    expect(at).toBe(reqMax + 1);
  });

  it("sem política (`none`): visitantes diferentes NÃO dividem um balde comum (antes: tudo caía em \"local\")", async () => {
    withPolicy("none");
    req.h = {};
    expect(await firstLimited(max + 5, () => forgotPasswordAction(email()))).toBeNull();   // fica o limite por e-mail
  });

  it("política configurada e header sem IP utilizável: balde `ip-indisponivel` — o limite NÃO é pulado", async () => {
    withPolicy("x-forwarded-for", 2);
    const at = await firstLimited(max + 1, () => { req.h = { "x-forwarded-for": PROXY_VE }; return forgotPasswordAction(email()); });   // cadeia curta
    expect(at).toBe(max + 1);
  });
});

describe("R-57 — login do painel: header recusado não desliga o limite por IP; a auditoria guarda o IP resolvido", () => {
  it("chave de limite (`limitKey`) separada do IP auditado: 30 falhas de contas diferentes → a 31ª é barrada pelo IP", async () => {
    const limitKey = "ip-indisponivel:x-forwarded-for";
    const antes = await db.auditLog.count({ where: { action: "auth.login.failed" } });
    let barrada: number | null = null;
    for (let i = 1; i <= ADMIN_LOGIN_RATE.ip.max + 1; i++) {
      const r = await loginWithCredentials({ email: `painel-${i}-${Date.now()}@exemplo.com`, password: "senha-errada-123" }, { ip: null, limitKey });
      if (!r.ok && r.reason === "rate_limited") { barrada = i; break; }
    }
    expect(barrada).toBe(ADMIN_LOGIN_RATE.ip.max + 1);
    const falhas = await db.auditLog.findMany({ where: { action: "auth.login.failed" }, orderBy: { createdAt: "desc" }, take: ADMIN_LOGIN_RATE.ip.max, select: { ip: true } });
    expect(falhas).toHaveLength(ADMIN_LOGIN_RATE.ip.max);
    expect(await db.auditLog.count({ where: { action: "auth.login.failed" } })).toBe(antes + ADMIN_LOGIN_RATE.ip.max);
    expect(falhas.every((f) => f.ip === null)).toBe(true);                 // a chave do balde nunca vira "IP" na auditoria
  });
});

describe("R-33 — nenhum código da aplicação lê o IP do header fora de `src/lib/client-ip.ts`", () => {
  it("sem `x-forwarded-for`/`x-real-ip` lidos à mão e sem o antigo `requestIp()`", () => {
    const root = path.resolve("src");
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) { if (f !== "generated" && f !== "__tests__") walk(p); } else if (/\.tsx?$/.test(f)) files.push(p); } };
    walk(root);
    const offenders = files
      .filter((f) => !f.endsWith(path.join("lib", "client-ip.ts")) && !f.endsWith(path.join("ops", "readiness.ts")))
      .filter((f) => { const s = readFileSync(f, "utf8"); return /\.get\(\s*["'](x-forwarded-for|x-real-ip)["']\s*\)/i.test(s) || /\brequestIp\(\)/.test(s); })
      .map((f) => path.relative(process.cwd(), f));
    expect(offenders).toEqual([]);
  });
});
