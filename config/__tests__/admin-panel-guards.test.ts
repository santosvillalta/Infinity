/**
 * B1 (R-02) — GUARDA DE SESSÃO em TODA porta do painel (pentest do Arquiteto 26, M-1 da revisão r216 do #216;
 * docs/05-seguranca/PENTEST_2FA_2026-11.md §4.1).
 *
 * O `pentest-2fa.test.ts` prova a camada de SERVIÇO (login em dois passos, `resolveAdminSession`, step-up) com banco real.
 * Este teste fecha a lacuna da camada HTTP por regressão ESTÁTICA: toda função exportada de uma server action (`actions.ts`) ou
 * route handler (`route.ts`) do painel — `src/app/(admin)/**` e `src/app/api/painel/**` — chama a guarda de sessão do servidor
 * (`runAdminAction(`, `currentUser(` ou `requireCurrentUser(`), salvo uma allowlist explícita de portas públicas por natureza
 * (os passos do login e o sair). Assim, uma `actions.ts`/`route.ts` nova sem guarda QUEBRA o CI — a regressão mais provável
 * (alguém cria uma action e esquece o `runAdminAction`), que o middleware sozinho não pega (server action chamada por ID, rota
 * `/api/painel/**` fora do matcher).
 * Fecha também o B-2: só o painel e a infra do Auth.js instanciam `next-auth` — nenhum código de loja/cliente —, então a sessão
 * do cliente (inclusive a do "Entrar com o Google") nunca vira sessão de painel.
 */
import { readdirSync, readFileSync, statSync, existsSync, openSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Lê só o topo do arquivo (os `import … from` ficam no início) — rápido mesmo varrendo `src` inteiro. */
function head(p: string, bytes = 4096): string {
  const fd = openSync(p, "r");
  try { const buf = Buffer.alloc(bytes); const n = readSync(fd, buf, 0, bytes, 0); return buf.toString("utf8", 0, n); }
  finally { closeSync(fd); }
}

const ROOTS = [join("src", "app", "(admin)"), join("src", "app", "api", "painel")];
const walk = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
const read = (p: string) => readFileSync(p, "utf8");
const id = (p: string) => p.split(/[\\/]/).join("/");
/** Sem comentários (uma guarda comentada não conta — mesma regra do admin-step-up.test.ts, P-9). */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
const GUARD = /\brunAdminAction\s*\(|\bcurrentUser\s*\(|\brequireCurrentUser\s*\(/;

/** Nome + corpo (do `export` dela até o próximo `export`) de cada função exportada do arquivo. */
function exportedFns(src: string): { name: string; body: string }[] {
  const re = /^export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)|^export\s+const\s+([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?\(/gm;
  const marks: { name: string; start: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) marks.push({ name: m[1] ?? m[2], start: m.index });
  return marks.map((mk, i) => ({ name: mk.name, body: src.slice(mk.start, i + 1 < marks.length ? marks[i + 1].start : src.length) }));
}

const files = ROOTS.flatMap(walk).filter((f) => /[\\/](actions|route)\.ts$/.test(f));
const fns = files.flatMap((f) => exportedFns(strip(read(f))).map((fn) => ({ ...fn, file: id(f) })));

/** Portas PÚBLICAS por natureza (ainda não há sessão do servidor). Nova exceção = acrescentar aqui, com o motivo. */
const PUBLIC_BY_NATURE: Record<string, string> = {
  "src/app/(admin)/admin/actions.ts::signInAction": "1º passo do login (e-mail + senha): a sessão do servidor só nasce no fim do login",
  "src/app/(admin)/admin/actions.ts::verifyLoginCodeAction": "2º passo do login (código do 2º fator): idem, a sessão ainda não existe",
  "src/app/(admin)/admin/actions.ts::signOutAction": "sair: lê a sessão só para revogá-la e encerra; não pode exigir sessão válida",
};

describe("guarda de sessão em toda porta do painel (M-1)", () => {
  it("há dezenas de portas do painel para vigiar (sanidade da varredura)", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(fns.length).toBeGreaterThan(100);
  });

  it("toda server action e route handler do painel chama runAdminAction/currentUser/requireCurrentUser, salvo as públicas declaradas", () => {
    const semGuarda = fns.filter((fn) => !GUARD.test(fn.body)).map((fn) => `${fn.file}::${fn.name}`);
    const inesperadas = semGuarda.filter((k) => !(k in PUBLIC_BY_NATURE));
    expect(inesperadas, "portas do painel sem guarda de sessão do servidor (e fora da allowlist)").toEqual([]);
  });

  it("a allowlist de portas públicas é EXATAMENTE login e sair (nova exceção exige motivo escrito)", () => {
    const semGuarda = fns.filter((fn) => !GUARD.test(fn.body)).map((fn) => `${fn.file}::${fn.name}`).sort();
    expect(semGuarda).toEqual(Object.keys(PUBLIC_BY_NATURE).sort());
    for (const [k, motivo] of Object.entries(PUBLIC_BY_NATURE)) expect(motivo.trim().length, k).toBeGreaterThan(20);
  });
});

describe("a sessão do cliente nunca vira sessão de painel (B-2)", () => {
  it("só o painel e a infra do Auth.js instanciam next-auth (nenhum código de loja/cliente)", () => {
    const src = walk("src").filter((f) => /\.tsx?$/.test(f));
    const importers = src.filter((f) => /from\s+"next-auth(\/|")/.test(head(f))).map(id).sort();
    expect(importers).toEqual([
      "src/app/(admin)/admin/actions.ts",   // login/logout do painel
      "src/lib/auth.config.ts",             // config comum (edge)
      "src/lib/auth.ts",                    // provider Credentials só-bilhete + currentUser
      "src/middleware.ts",                  // 2ª barreira das rotas /admin
    ]);
  });

  it("o Auth.js do painel só aceita o bilhete (nem e-mail nem senha no endpoint público)", () => {
    const auth = read(join("src", "lib", "auth.ts"));
    expect(auth).toMatch(/credentials:\s*\{\s*ticket:\s*\{\}\s*\}/);
    expect(auth).toMatch(/consumeLoginTicket\(/);
    expect(auth).not.toMatch(/loginWithCredentials\(/);
    expect((auth.match(/Credentials\(/g) ?? []).length, "um único provider Credentials").toBe(1);
  });
});
