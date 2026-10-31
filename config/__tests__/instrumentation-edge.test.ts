/**
 * `src/instrumentation.ts` é empacotado também para o runtime EDGE (middleware). O `if (NEXT_RUNTIME !== "nodejs") return;` NÃO tira
 * do pacote o `import()` que vem depois: no `next dev` (webpack), o sinal do R-23 (ops-signals → audit → db → config/env → dotenv)
 * entrava no pacote edge e TODA página respondia 500 ("Can't resolve 'path'") — achado do Arquiteto 11 na main f1f3f29f.
 * Padrão do Next: o código só de Node fica em `instrumentation-node.ts`, importado DENTRO de `if (process.env.NEXT_RUNTIME === "nodejs")`
 * (o Next troca a variável por literal em cada runtime e o empacotador elimina o bloco morto no edge).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../src");
const inst = readFileSync(path.join(SRC, "instrumentation.ts"), "utf8");
const code = inst.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");   // sem comentários

describe("instrumentation.ts não leva código só de Node para o pacote edge", () => {
  it("todo import() fica DENTRO de `if (process.env.NEXT_RUNTIME === \"nodejs\")` e só importa ./instrumentation-node", () => {
    const imports = [...code.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)];
    expect(imports.length).toBeGreaterThan(0);
    for (const m of imports) {
      expect(m[1], "só ./instrumentation-node é importado aqui").toBe("./instrumentation-node");
      const before = code.slice(0, m.index);
      const guard = before.lastIndexOf('if (process.env.NEXT_RUNTIME === "nodejs")');
      expect(guard, "import() sem o if positivo antes").toBeGreaterThan(-1);
      expect(before.slice(guard).split("{").length - before.slice(guard).split("}").length, "import() fora do bloco do if").toBeGreaterThan(0);
    }
  });
  it("sem import estático nem o padrão de retorno antecipado (que não elimina o import do pacote)", () => {
    expect(code).not.toMatch(/^\s*import\s/m);
    expect(code).not.toMatch(/NEXT_RUNTIME\s*!==\s*["']nodejs["']\)\s*return/);
  });
  it("instrumentation-node.ts existe e é quem chama o sinal de operação e as travas de subida", () => {
    const node = readFileSync(path.join(SRC, "instrumentation-node.ts"), "utf8");
    expect(node).toMatch(/recordOpsSignal\("http_5xx"/);
    expect(node).toMatch(/clientIpPolicyBootError/);
    expect(node).toMatch(/productionSecretsError/);
  });
});
