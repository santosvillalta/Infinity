/**
 * Catraca da marca (Etapa 1 — "tirar a marca de dentro do código"). Conta, por arquivo, as linhas de `src/` e `config/` que
 * ESCREVEM o nome da marca num texto (a palavra com maiúscula inicial). Comentários, testes e o `Infinity` numérico do JavaScript
 * não contam. O contador só desce: nenhum arquivo passa do número dele, arquivo novo não entra, e baixar força baixar o
 * `config/brand-baseline.json`. Os arquivos da "casa" (nome, contato e padrões da loja) ficam de fora de propósito.
 * Prefixos internos em minúscula (`infinity_conta`, `infinity-backup`) não entram: não são texto de tela e NÃO podem ser trocados.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const BRAND_WORD = "Infinity";
export const BRAND_ROOTS = ["src", "config"] as const;
/** Arquivos que são a "casa" da marca: nome, contato e padrões da loja (a troca por loja nova é a Etapa 3, não esta). */
export const BRAND_HOME = new Set(["config/store.ts", "config/seo-business.ts", "config/env.ts"]);
const SOURCE = /\.(tsx?|mjs|cjs|js)$/;
const SKIP = /(^|\/)__tests__\//;
const TEST_FILE = /\.(test|spec)\.[tj]sx?$/;

/** Remove comentários (de linha e de bloco, inclusive os de várias linhas) preservando o resto da linha. */
export function stripComments(source: string): string[] {
  let inBlock = false;
  return source.split(/\r?\n/).map((raw) => {
    let line = raw;
    let out = "";
    while (line.length) {
      if (inBlock) {
        const end = line.indexOf("*/");
        if (end < 0) { line = ""; break; }
        inBlock = false; line = line.slice(end + 2); continue;
      }
      const start = line.indexOf("/*");
      if (start < 0) { out += line; break; }
      out += line.slice(0, start); inBlock = true; line = line.slice(start + 2);
    }
    return out.replace(/(^|\s)\/\/.*$/, "$1");
  });
}

const NUMERIC = /(^|[=(,:?|&+*/!\[{-]|[<>]=?\s|\breturn\b|\bcase\b)\s*Infinity(?=\s*($|[,;)\]}:]))/g;
/** `Infinity` do JavaScript (número) fora de aspas: não é a marca. */
export function withoutNumericInfinity(line: string): string {
  return line.replace(NUMERIC, (m, _p, offset: number) => {
    const before = line.slice(0, offset + m.indexOf("Infinity"));
    const inString = ["\"", "'", "`"].some((q) => (before.split(q).length - 1) % 2 === 1);
    return inString ? m : "";
  });
}

/** Linhas de código que escrevem a marca num texto. */
export function brandLines(source: string): number {
  return stripComments(source).filter((l) => withoutNumericInfinity(l).includes(BRAND_WORD)).length;
}

function walk(dir: string, root: string, out: string[]) {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "generated") walk(rel, root, out); }
    else if (SOURCE.test(e.name) && !SKIP.test(rel) && !TEST_FILE.test(e.name) && !BRAND_HOME.has(rel)) out.push(rel);
  }
}

/** arquivo → quantas linhas escrevem a marca (só os que escrevem). */
export function scanBrand(root: string): Record<string, number> {
  const files: string[] = [];
  for (const r of BRAND_ROOTS) walk(r, root, files);
  const out: Record<string, number> = {};
  for (const f of files.sort()) {
    const n = brandLines(readFileSync(path.join(root, f), "utf8"));
    if (n > 0) out[f] = n;
  }
  return out;
}
