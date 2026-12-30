/**
 * Catraca da marca (Etapa 1 — "tirar a marca de dentro do código"). Conta, por arquivo, as MENÇÕES ao nome da marca que estão escritas
 * em TEXTO de `src/` e `config/`: texto entre aspas, texto de modelo (`...`) e texto solto do JSX. Quem separa texto de código é o
 * analisador do TypeScript (r297 B1): comentários, nomes de variável e campo e o `Infinity` numérico do JavaScript não contam, em qualquer
 * posição da linha. O contador só desce: nenhum arquivo passa do número dele, arquivo novo não entra, e baixar força baixar o
 * `config/brand-baseline.json`. Os arquivos da "casa" (nome, contato e padrões da loja) ficam de fora de propósito.
 * Prefixos internos em minúscula (`infinity_conta`, `infinity-backup`) não entram: não são texto de tela e NÃO podem ser trocados.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export const BRAND_WORD = "Infinity";
export const BRAND_ROOTS = ["src", "config"] as const;
/** Arquivos que são a "casa" da marca: nome, contato e padrões da loja (a configuração da marca fica neles). */
export const BRAND_HOME = new Set(["config/store.ts", "config/seo-business.ts", "config/env.ts"]);
const SOURCE = /\.(tsx?|mjs|cjs|js)$/;
const SKIP = /(^|\/)__tests__\//;
const TEST_FILE = /\.(test|spec)\.[tj]sx?$/;
/** A palavra com maiúscula inicial ou toda em maiúsculas; o prefixo interno em minúscula não entra. */
const BRAND_RE = /Infinity|INFINITY/g;

const TEXT_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.JsxText,
]);
const scriptKind = (file: string) => (/\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.ts$/.test(file) ? ts.ScriptKind.TS : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : ts.ScriptKind.JS);

/** Onde o nome da marca aparece escrito em texto (linha e coluna, a partir de 1); comentário, nome de código e número não entram. */
export function brandPlaces(source: string, fileName = "arquivo.tsx"): { line: number; col: number }[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, scriptKind(fileName));
  const out: { line: number; col: number }[] = [];
  const visit = (node: ts.Node) => {
    if (TEXT_KINDS.has(node.kind)) {
      const start = node.getStart(sf);
      for (const m of source.slice(start, node.end).matchAll(BRAND_RE)) {
        const p = sf.getLineAndCharacterOfPosition(start + m.index!);
        out.push({ line: p.line + 1, col: p.character + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Quantas vezes o nome da marca aparece escrito em texto (e não em comentário, nome de código ou número). */
export const brandMentions = (source: string, fileName = "arquivo.tsx"): number => brandPlaces(source, fileName).length;

/** "12:5, 40:9" — para a mensagem da catraca apontar o lugar de cada menção. */
export const formatPlaces = (places: { line: number; col: number }[]) => places.map((p) => `${p.line}:${p.col}`).join(", ");

function walk(dir: string, root: string, out: string[]) {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "generated") walk(rel, root, out); }
    else if (SOURCE.test(e.name) && !SKIP.test(rel) && !TEST_FILE.test(e.name) && !BRAND_HOME.has(rel)) out.push(rel);
  }
}

/** arquivo → quantas menções escrevem a marca em texto (só os que escrevem). */
export function scanBrand(root: string): Record<string, number> {
  const files: string[] = [];
  for (const r of BRAND_ROOTS) walk(r, root, files);
  const out: Record<string, number> = {};
  for (const f of files.sort()) {
    const n = brandMentions(readFileSync(path.join(root, f), "utf8"), f);
    if (n > 0) out[f] = n;
  }
  return out;
}
