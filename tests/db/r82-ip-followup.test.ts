/**
 * R-82 — acompanhamento da revisão independente do #25 (R-33/R-57), autorizado pelo dono em 10/10. Plano, impacto e
 * rollback: docs/05-seguranca/R-33_R-57_IP_CONFIAVEL.md § "Acompanhamento R-82".
 *  (1) a ligação do R-57 no login do painel é uma função pura testada, e o `authorize` passa exatamente esse contexto;
 *  (2) nenhum arquivo de `src/` tem nome de header de IP como texto literal fora dos que usam os nomes como valor da política;
 *  (3) a auditoria de login barrado grava a CAMADA que barrou (`conta`/`ip-conta`/`ip`), nunca um pedaço da chave (IP);
 *  (4) os limites de pedido e de frete do checkout: com política, trocar o valor da esquerda não renova a cota; header ausente
 *      cai no balde `ip-indisponivel`; o limite responde antes de ler o carrinho; sem política não há teto por IP.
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
const { env } = await import("@config/env");
const clientIp = await import("@/lib/client-ip");
const { loginWithCredentials } = await import("@/modules/auth/auth.service");
const { placeOrderAction, checkoutShippingAction } = await import("@/app/(storefront)/checkout/actions");

const policy = env as { CLIENT_IP_SOURCE: string; TRUSTED_PROXY_HOPS: number };
const saved = { CLIENT_IP_SOURCE: policy.CLIENT_IP_SOURCE, TRUSTED_PROXY_HOPS: policy.TRUSTED_PROXY_HOPS };
function withPolicy(source: "none" | "x-forwarded-for", hops = 1) { Object.assign(policy, { CLIENT_IP_SOURCE: source, TRUSTED_PROXY_HOPS: hops }); }
let seq = 0;
const spoof = () => `198.51.100.${(++seq % 250) + 1}`;               // o que o visitante escreve à esquerda
const LIMIT = /Muitas tentativas/;
/** Código sem comentários: as checagens estáticas não podem ser satisfeitas (nem acusadas) por texto de comentário. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
const rel = (f: string) => path.relative(process.cwd(), f).split(path.sep).join("/");

beforeAll(async () => { await truncateAll(); });
afterAll(async () => { Object.assign(policy, saved); req.h = {}; await truncateAll(); await db.$disconnect(); });

describe("R-82 (1) — contexto do login do painel (ligação do R-57)", () => {
  it("função pura: com política, IP da posição confiável; cadeia recusada → ip null e limite pela cauda; header ausente → balde; sem política → nulos", () => {
    const { adminLoginContext } = clientIp as unknown as { adminLoginContext?: (h: Headers) => { ip: string | null; limitKey: string | null; userAgent: string | null } };
    expect(typeof adminLoginContext).toBe("function");
    withPolicy("x-forwarded-for");
    expect(adminLoginContext!(new Headers({ "x-forwarded-for": `${spoof()}, 203.0.113.50`, "user-agent": "Navegador X" })))
      .toEqual({ ip: "203.0.113.50", limitKey: "203.0.113.50", userAgent: "Navegador X" });
    const longa = Array.from({ length: 25 }, () => spoof()).join(", ") + ", 203.0.113.70";
    expect(adminLoginContext!(new Headers({ "x-forwarded-for": longa }))).toEqual({ ip: null, limitKey: "203.0.113.70", userAgent: null });
    expect(adminLoginContext!(new Headers({}))).toEqual({ ip: null, limitKey: "ip-indisponivel:x-forwarded-for", userAgent: null });
    expect(adminLoginContext!(new Headers({ "user-agent": "u".repeat(400) })).userAgent).toHaveLength(300);
    withPolicy("none");
    expect(adminLoginContext!(new Headers({ "x-forwarded-for": "203.0.113.50" }))).toEqual({ ip: null, limitKey: null, userAgent: null });
  });

  it("o login do painel passa ao `loginWithCredentials` exatamente o contexto da função (apagar o limitKey quebra aqui)", () => {
    // B1 (R-02; revisão do #69, P-7): a senha é conferida no 1º passo do login em dois passos — `signInAction` monta o contexto
    // com `adminLoginContext(await headers())` e `beginAdminLogin` o repassa intacto ao `loginWithCredentials` (o `authorize` do
    // Auth.js só aceita o bilhete de uso único). Trocar o contexto por `{}` em qualquer ponto desliga o limite e quebra aqui.
    const action = code(readFileSync(path.resolve("src/app/(admin)/admin/actions.ts"), "utf8"));
    expect(action).toMatch(/beginAdminLogin\(\s*\{[^}]*\}\s*,\s*adminLoginContext\(\s*await headers\(\)\s*\)\s*,/);
    const begin = code(readFileSync(path.resolve("src/modules/auth/admin-login.service.ts"), "utf8"));
    // 3ª revisão do #72: o N-2 lê a hora da troca de senha ANTES da conferência — a chamada deixou de ser a 1ª linha; o que importa é
    // o contexto chegar INTACTO, dentro da própria função
    const body = begin.slice(begin.indexOf("export async function beginAdminLogin(raw: unknown, ctx: LoginCtx"), begin.indexOf("export async function completeAdminLogin"));
    expect(body).toMatch(/^export async function beginAdminLogin\(raw: unknown, ctx: LoginCtx/);
    expect(body).toMatch(/const r = await loginWithCredentials\(\s*raw\s*,\s*ctx\s*\)/);
    expect(body).not.toMatch(/\bctx\s*=[^=>]/);                               // ninguém reescreve o contexto no caminho
    // 4ª revisão do #72 (B4-3): nem por propriedade, nem por Object.assign, nem apagando um campo
    expect(body).not.toMatch(/\bctx(\.\w+|\[[^\]]+\])\s*=[^=>]/);
    expect(body).not.toMatch(/Object\.assign\(\s*ctx\b|\bdelete\s+ctx\b/);
    // 5ª revisão do #72 (B5-7): nem por atribuição lógica, nem por Reflect/defineProperty
    expect(body).not.toMatch(/\bctx(\.\w+|\[[^\]]+\])\s*(\?\?|\|\||&&)=/);
    expect(body).not.toMatch(/Reflect\.(set|defineProperty|deleteProperty)\(\s*ctx\b|Object\.defineProperty\(\s*ctx\b/);
    for (const src of [action, begin, code(readFileSync(path.resolve("src/lib/auth.ts"), "utf8"))])
      expect(src).not.toMatch(/resolveClientIp|rateLimitIpKey/);              // nada montado à mão
  });
});

/** Nomes de header de IP; como texto literal só podem aparecer onde são VALOR da política. */
const IP_HEADER_LITERAL = /["'`](?:[\w-]+-)?(?:forwarded-for|real-ip|client-ip|connecting-ip)["'`]|["'`]forwarded["'`]/i;
/** O guarda do #25 (`r33-r57-trusted-ip.test.ts`): só `.get("x-forwarded-for"|"x-real-ip")` com o nome escrito ali. */
const OLD_GUARD = /\.get\(\s*["'](x-forwarded-for|x-real-ip)["']\s*\)/i;
const POLICY_VALUE_FILES = ["src/lib/client-ip.ts", "src/modules/ops/readiness.ts", "src/lib/runtime-env.ts"];   // caminho EXATO

describe("R-82 (2) — guarda estático por nome literal de header", () => {
  it("o padrão pega os desvios que o guarda antigo deixava passar (mutação M2 da revisão do #25)", () => {
    for (const desvio of [
      `const XFF = "x-forwarded-for"; h.get(XFF)`,
      "h.get(`x-real-ip`)",
      `req.headers["cf-connecting-ip"]`,
      `headers.get('True-Client-IP')`,
      `const nome = "Forwarded"`,
      `h.get("x-client-ip")`,
      `h.get("x-vercel-forwarded-for")`, `h.get("fastly-client-ip")`, `h.get("x-cluster-client-ip")`,
    ]) {
      expect(IP_HEADER_LITERAL.test(desvio), desvio).toBe(true);
      expect(OLD_GUARD.test(desvio), `o guarda antigo já pegava: ${desvio}`).toBe(false);   // a lacuna que este item fecha
    }
    for (const desvio of [`// o proxy acrescenta ao \`X-Forwarded-For\``, `/* "x-real-ip" */`]) expect(IP_HEADER_LITERAL.test(code(desvio)), desvio).toBe(false);   // comentário não acusa
    for (const ok of [`// o proxy confiável acrescenta ao X-Forwarded-For`, `trustedRequestIp()`, `"forwarded-to-team"`]) expect(IP_HEADER_LITERAL.test(ok), ok).toBe(false);
  });

  it("nenhum arquivo de `src/` tem nome de header de IP como texto literal fora dos arquivos da política", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) { if (f !== "generated" && f !== "__tests__") walk(p); } else if (/\.(ts|tsx|js|mjs)$/.test(f)) files.push(p); } };
    walk(path.resolve("src"));
    const offenders = files
      .filter((f) => !POLICY_VALUE_FILES.includes(rel(f)))
      .filter((f) => IP_HEADER_LITERAL.test(code(readFileSync(f, "utf8"))))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("os arquivos isentos (fora `client-ip.ts`) usam os nomes só como valor da política: não leem headers", () => {
    for (const f of POLICY_VALUE_FILES.filter((x) => x !== "src/lib/client-ip.ts")) {
      let src = ""; try { src = code(readFileSync(path.resolve(f), "utf8")); } catch { continue; }   // runtime-env.ts chega com o #30
      expect(/next\/headers|\.headers\b|headers\.get\(/.test(src), f).toBe(false);
    }
  });
});

describe("R-82 (3) — auditoria de login barrado grava a camada, nunca o IP", () => {
  it("IPv4 e IPv6 da cauda com `ip: null` (cadeia recusada): `after.limit` é `ip-conta`, sem endereço", async () => {
    for (const tail of ["203.0.113.70", "2001:db8::77"]) {
      const email = `r82-${++seq}@exemplo.com`;
      for (let i = 0; i < 11; i++) await loginWithCredentials({ email, password: "senha-errada-123" }, { ip: null, limitKey: tail, userAgent: null });
      const row = await db.auditLog.findFirst({ where: { action: "auth.login.rate_limited" }, orderBy: { createdAt: "desc" }, select: { ip: true, after: true } });
      const after = row?.after as { email?: string; limit?: string } | null;
      expect(after?.email).toBe(email);
      expect(row?.ip).toBeNull();
      expect(after?.limit, tail).toBe("ip-conta");
      expect(JSON.stringify(after)).not.toContain(tail.split(":")[0] === "2001" ? "2001" : tail);
    }
  });

  it("camada do IP (30 falhas de e-mails diferentes no mesmo IP) → `ip`", async () => {
    const lk = "203.0.113.99";
    let last = "";
    for (let i = 0; i < 31; i++) { last = `r82-ip-${++seq}@exemplo.com`; await loginWithCredentials({ email: last, password: "senha-errada-123" }, { ip: null, limitKey: lk, userAgent: null }); }
    const row = await db.auditLog.findFirst({ where: { action: "auth.login.rate_limited" }, orderBy: { createdAt: "desc" }, select: { after: true } });
    expect(row?.after).toMatchObject({ email: last, limit: "ip" });
  });

  it("camada da conta → `conta`", async () => {
    const email = `r82-conta-${++seq}@exemplo.com`;
    for (let i = 0; i < 21; i++) await loginWithCredentials({ email, password: "senha-errada-123" }, { ip: null, limitKey: null, userAgent: null });
    const row = await db.auditLog.findFirst({ where: { action: "auth.login.rate_limited" }, orderBy: { createdAt: "desc" }, select: { after: true } });
    expect((row?.after as { limit?: string }).limit).toBe("conta");
  });
});

describe("R-82 (4) — limites do checkout por IP de origem confiável", () => {
  const pedido = () => ({
    contact: { name: "Cliente Teste", email: "cliente@exemplo.com", phone: "11999990000", document: "" },
    address: { zip: "01001000", street: "Rua A", number: "1", complement: "", district: "Centro", city: "São Paulo", state: "SP", recipient: "" },
    shippingOptionId: null, paymentMethod: null, notes: "", idempotencyKey: crypto.randomUUID(),
    expected: { totalCents: 0, shippingCents: 0, lines: [] },
  });

  it("pedido: com política, trocar o valor da esquerda não renova a cota (11ª barrada); o limite responde antes de ler o carrinho", async () => {
    withPolicy("x-forwarded-for");
    const real = "203.0.113.81";
    const results: { error?: string }[] = [];
    for (let i = 0; i < 11; i++) { req.h = { "x-forwarded-for": `${spoof()}, ${real}` }; results.push(await placeOrderAction(pedido())); }
    expect(results.slice(0, 10).every((r) => r.error === "Seu carrinho está vazio.")).toBe(true);   // passou do limite e leu o carrinho
    expect(results[10].error).toMatch(LIMIT);                                                        // 11ª: barrada ANTES do carrinho
    req.h = { "x-forwarded-for": `${spoof()}, 203.0.113.82` };
    expect((await placeOrderAction(pedido())).error).toBe("Seu carrinho está vazio.");              // outro IP real tem a própria cota
    expect(await db.order.count()).toBe(0);
  });

  it("pedido: com política e header ausente → balde `ip-indisponivel` (nunca sem limite)", async () => {
    withPolicy("x-forwarded-for");
    req.h = {};
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await placeOrderAction(pedido()));
    expect(results[10].error).toMatch(LIMIT);
  });

  it("pedido: sem política, não há teto por IP (ficam idempotência e valores do servidor)", async () => {
    withPolicy("none");
    req.h = { "x-forwarded-for": "203.0.113.83" };
    for (let i = 0; i < 15; i++) expect((await placeOrderAction(pedido())).error).toBe("Seu carrinho está vazio.");
  });

  it("frete do checkout: com política, 31ª cotação do mesmo IP real barrada mesmo trocando a esquerda", async () => {
    withPolicy("x-forwarded-for");
    const real = "203.0.113.91";
    const results = [];
    for (let i = 0; i < 31; i++) { req.h = { "x-forwarded-for": `${spoof()}, ${real}` }; results.push(await checkoutShippingAction("01001000")); }
    expect(results.slice(0, 30).every((r) => !r.ok && r.field === "cart")).toBe(true);
    const last = results[30];
    expect(!last.ok && last.field).toBe("limit");
    withPolicy("none");
  });
});
