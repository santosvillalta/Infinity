/**
 * Nenhum caminho LOCAL do PC em `docs/evidence/` (V-44; achados das revisões do #81, #82 e #83, e de novo no #64). Os logs de
 * evidência são colados de terminais do PC do dono e já levaram para o repositório a pasta do usuário do Windows, o Temp das
 * sessões e a pasta de trabalho do Claude. O detector mora em `scripts/ops/local-paths.ts`; este teste é o portão.
 * Os exemplos abaixo usam nomes INVENTADOS montados em tempo de execução: o nome do usuário real nunca aparece no repositório.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { currentUserName, findLocalPaths, formatHits } from "../../scripts/ops/local-paths";

const ROOT = path.resolve(__dirname, "../..");
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|dump|bin|woff2?|ttf|otf)$/i;
const B = "\\";   // uma barra invertida

function evidenceFiles(dir = path.join(ROOT, "docs/evidence")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? evidenceFiles(p) : BINARY.test(e.name) ? [] : [p];
  });
}

describe("detector de caminho local (scripts/ops/local-paths.ts)", () => {
  const user = ["Fu", "lana"].join("");   // nome inventado
  it("acha a pasta do usuário (Windows, JSON escapado, Git Bash, WSL, macOS), a pasta AppData e a pasta de trabalho do Claude", () => {
    const cases = [
      `erro em C:${B}Users${B}${user}${B}Downloads${B}loja`, `"cwd":"C:${B}${B}Users${B}${B}${user}${B}${B}x"`, `C:/Users/${user}/x`,
      `cd /c/Users/${user}/Downloads`, `/mnt/c/Users/${user}/x`, `open /Users/${user}/Documents/x`,
      `D:${B}Temp${B}AppData${B}Local${B}Temp${B}x`, `node_modules em .claude/worktrees/feliz-123`, `.claude${B}worktrees${B}abc`,
    ];
    for (const c of cases) expect(findLocalPaths("x.log", c).length, c).toBeGreaterThan(0);
  });
  it("não acusa placeholder, caminho do runner do CI, rota da loja nem palavra comum", () => {
    const ok = [`C:${B}Users${B}<voce>${B}Downloads`, "/c/Users/<voce>/x", "/actions-runner/_work/Infinity/Infinity", "/home/runner/work/x",
      "/admin/usuarios", "/api/users/123", "Users and roles", "revogada e devolve", "AppDataSource"];
    for (const c of ok) expect(findLocalPaths("x.log", c), c).toEqual([]);
  });
  it("o nome do usuário do PC conta só como palavra inteira (ana ≠ banana/Mariana)", () => {
    expect(findLocalPaths("x.log", "rodado por Ana no PC", "ana")).toHaveLength(1);
    expect(findLocalPaths("x.log", "banana, Mariana e anais", "ana")).toEqual([]);
  });
  it("o nome vem do sistema só no Windows e só se identificar alguém", () => {
    expect(currentUserName("linux", { USERNAME: user }, () => user)).toBeNull();
    expect(currentUserName("win32", {}, () => user)).toBe(user);
    expect(currentUserName("win32", { USERNAME: user }, () => { throw new Error("sem conta"); })).toBe(user);
    for (const g of ["root", "runner", "Administrator", "ab"]) expect(currentUserName("win32", {}, () => g), g).toBeNull();
  });
  it("os rótulos dos padrões não casam com os próprios padrões (a saída do teste vira evidência)", () => {
    const labels = findLocalPaths("x", `C:${B}Users${B}${user}${B}x\n.claude/worktrees/y\nAppData/z`).map((h) => h.pattern).join("\n");
    expect(findLocalPaths("saida.log", labels)).toEqual([]);
  });
  it("a mensagem diz só arquivo:linha e o padrão — nunca o conteúdo da linha", () => {
    const hits = findLocalPaths("docs/evidence/x/after.log", `ok\nC:${B}Users${B}${user}${B}segredo`);
    const msg = formatHits(hits);
    expect(msg).toContain("docs/evidence/x/after.log:2");
    expect(msg).not.toContain(user);
    expect(msg).not.toContain("segredo");
    expect(formatHits(Array.from({ length: 25 }, (_, i) => ({ file: "f", line: i + 1, pattern: "p" })), 20)).toMatch(/… e mais 5$/);
  });
  it("N-1 (revisão do #90): uma linha com dezenas de barras termina rápido (separador sem alternativas sobrepostas)", () => {
    // com `(?:\\{1,4}|/)+` cada barra extra multiplicava o retrocesso: 28 barras levavam dezenas de ms e ~40, dezenas de segundos
    const lines = [`C:${B.repeat(60)}x`, `C:${"/".repeat(60)}x`, `C:${(B + "/").repeat(30)}x`, `.claude${B.repeat(60)}x`,
      `D:${B.repeat(60)}Users${B.repeat(60)}`, `AppData${B.repeat(60)}`];
    for (const l of lines) {
      const t0 = performance.now();
      findLocalPaths("x.log", l, "fulana");
      expect(performance.now() - t0, l.slice(0, 12)).toBeLessThan(200);
    }
    // e continua achando o que deve com separador repetido
    expect(findLocalPaths("x.log", `C:${B.repeat(4)}Users${B.repeat(4)}${user}${B}x`)).toHaveLength(1);
  });
});

describe("docs/evidence sem caminho local do PC", () => {
  it("nenhum arquivo de texto em docs/evidence tem pasta do usuário, pasta AppData, pasta de trabalho do Claude ou o nome do usuário do PC", () => {
    const user = currentUserName();
    const files = evidenceFiles();
    expect(files.length).toBeGreaterThan(50);
    const hits = files.flatMap((f) => findLocalPaths(path.relative(ROOT, f).split(path.sep).join("/"), readFileSync(f, "utf8"), user));
    // a mensagem lista só arquivo:linha — troque o caminho por um marcador (<pasta temporária>, <repo>) e rode de novo
    expect(hits.length, formatHits(hits)).toBe(0);
  });
});

describe("o resto do repositório sem pasta do usuário nem o nome do usuário do PC", () => {
  // o nome também já escapou em COMENTÁRIO de código (achado ao escrever este teste). Fora de docs/evidence, a pasta de trabalho
  // do Claude pode ser citada como explicação (HANDOFF, skills); a pasta do usuário, a AppData e o nome do usuário, nunca.
  const SELF = new Set(["scripts/ops/local-paths.ts", "config/__tests__/evidence-local-paths.test.ts"]);   // contêm os padrões
  it("nenhum arquivo versionado (fora de docs/evidence) tem pasta do usuário, pasta AppData ou o nome do usuário do PC", () => {
    const user = currentUserName();
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0")
      .filter((f) => f && !f.startsWith("docs/evidence/") && !SELF.has(f) && !BINARY.test(f) && existsSync(path.join(ROOT, f)));
    expect(files.length).toBeGreaterThan(500);
    const hits = files.flatMap((f) => findLocalPaths(f, readFileSync(path.join(ROOT, f), "utf8"), user))
      .filter((h) => h.pattern !== "pasta de trabalho do Claude");
    expect(hits.length, formatHits(hits)).toBe(0);
  });
});
