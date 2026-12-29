/**
 * Nasceu no R-232 e vale para todas as telas — tela do servidor só pode tirar COMPONENTES de um arquivo "use client". Uma função comum importada de lá quebra a página só
 * quando é chamada (a lista quebrava com um link valendo), e nem os tipos nem os testes de serviço veem.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : []; });
const isClient = (code: string) => /^(\s|\/\*[\s\S]*?\*\/|\/\/.*\n)*["']use client["']/.test(code);
const resolve = (from: string, spec: string) => {
  const base = spec.startsWith("@/") ? path.join(root, spec.slice(2)) : spec.startsWith(".") ? path.join(path.dirname(from), spec) : null;
  return base ? [`${base}.tsx`, `${base}.ts`].find((p) => existsSync(p)) ?? null : null;
};

it("telas do servidor (painel e loja): do navegador vêm só componentes", () => {
  const paginas = files(path.join(root, "app"));
  expect(paginas.length).toBeGreaterThan(100);                              // achou as telas (caminho errado passaria vazio)
  const erros: string[] = [];
  for (const file of paginas) {
    const code = readFileSync(file, "utf8");
    if (isClient(code) || /^["']use server["']/.test(code)) continue;
    for (const [, names, spec] of code.matchAll(/^import \{([^}]*)\} from "([^"]+)";/gm)) {
      const target = resolve(file, spec!);
      if (!target || !isClient(readFileSync(target, "utf8"))) continue;
      for (const n of names!.split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("type "))) {
        if (!/^[A-Z][a-z]/.test(n)) erros.push(`${path.relative(root, file).replace(/\\/g, "/")}: ${n}`);
      }
    }
  }
  expect(erros).toEqual([]);
});
