/**
 * Prova texto por texto de que a troca de "Infinity" escrito à mão por `brand` (config/brand-text.ts) não mudou NENHUM caractere do que o arquivo diz.
 * Extrai de cada versão todo texto (aspas, texto de modelo, texto e atributo de JSX), com `brand.X` / `brandText.X` trocado pelo valor de hoje, e compara
 * as listas. Aspas, crase e o jeito de escrever mudam; o texto resolvido não pode mudar. Qualquer diferença, até numa vírgula, aparece e o comando sai com erro.
 *
 * Uso: `pnpm exec tsx scripts/ops/brand-text-proof.ts <ref-git> <arquivo>...` (ex.: `origin/main`). Compara o arquivo no <ref> com o da pasta de trabalho.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { brand } from "../../config/brand-text";

const FORMS = brand as unknown as Record<string, string>;
const ws = (s: string) => s.replace(/\s+/g, " ").trim();
const HELPERS = new Set(["brand", "brandText"]);

function resolved(n: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && HELPERS.has(n.expression.text) && typeof FORMS[n.name.text] === "string") return FORMS[n.name.text]!;
  return null;
}

function canonTemplate(n: ts.TemplateExpression, sf: ts.SourceFile): string {
  let s = n.head.text;
  for (const sp of n.templateSpans) { const r = resolved(sp.expression); s += r ?? "${" + canon(sp.expression, sf) + "}"; s += sp.literal.text; }
  return s;
}

function canonJsx(children: ts.NodeArray<ts.JsxChild>, sf: ts.SourceFile): string {
  let s = "";
  for (const c of children) {
    if (ts.isJsxText(c)) s += c.text;
    else if (ts.isJsxExpression(c)) {
      const e = c.expression; if (!e) continue;
      const r = resolved(e);
      if (r !== null) s += r;
      else if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) s += e.text;
      else if (ts.isTemplateExpression(e)) s += canonTemplate(e, sf);
      else s += "{" + canon(e, sf) + "}";
    } else if (ts.isJsxElement(c)) s += `<${c.openingElement.tagName.getText(sf)}>${canonJsx(c.children, sf)}</>`;
    else if (ts.isJsxFragment(c)) s += `<>${canonJsx(c.children, sf)}</>`;
    else if (ts.isJsxSelfClosingElement(c)) s += `<${c.tagName.getText(sf)}/>`;
  }
  return s;
}

/** Forma canônica de um trecho de código: textos resolvidos e entre aspas "iguais", o resto como está. */
function canon(n: ts.Node, sf: ts.SourceFile): string {
  const r = resolved(n); if (r !== null) return JSON.stringify(r);
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return JSON.stringify(n.text);
  if (ts.isTemplateExpression(n)) return JSON.stringify(canonTemplate(n, sf));
  if (ts.isJsxElement(n)) return `<${n.openingElement.tagName.getText(sf)}>${ws(canonJsx(n.children, sf))}</>`;
  if (ts.isJsxFragment(n)) return `<>${ws(canonJsx(n.children, sf))}</>`;
  const kids = n.getChildren(sf);
  return kids.length ? kids.map((k) => canon(k, sf)).join(" ") : n.getText(sf);
}

/** Todo texto do arquivo, já com a marca resolvida. */
export function textsOf(source: string, fileName: string): string[] {
  const src = source.replace(/\r\n/g, "\n");
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.Latest, true, /x$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isStringLiteral(n) && !(ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent))) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text);
    else if (ts.isTemplateExpression(n)) out.push(canonTemplate(n, sf));
    else if (ts.isJsxElement(n)) out.push(ws(canonJsx(n.children, sf)));
    else if (ts.isJsxFragment(n)) out.push(ws(canonJsx(n.children, sf)));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out.filter((t) => t.trim() !== "");
}

export type ProofResult = { total: number; onlyBefore: string[]; onlyAfter: string[] };

/** Compara as listas de texto (com repetição). Vazio nos dois lados = nenhum texto mudou. */
export function compareTexts(before: string, after: string, fileName: string): ProofResult {
  const a = textsOf(before, fileName), b = textsOf(after, fileName);
  const count = (l: string[]) => { const m = new Map<string, number>(); for (const x of l) m.set(x, (m.get(x) ?? 0) + 1); return m; };
  const ma = count(a), mb = count(b);
  const only = (x: Map<string, number>, y: Map<string, number>) => { const r: string[] = []; for (const [k, n] of x) for (let i = 0; i < n - (y.get(k) ?? 0); i++) r.push(k); return r; };
  return { total: a.length, onlyBefore: only(ma, mb), onlyAfter: only(mb, ma) };
}

if (process.argv[1] && /brand-text-proof\.ts$/.test(process.argv[1])) {
  const [ref, ...files] = process.argv.slice(2);
  if (!ref || !files.length) { console.error("uso: brand-text-proof.ts <ref-git> <arquivo>..."); process.exit(2); }
  let bad = 0, total = 0;
  for (const f of files) {
    const before = execFileSync("git", ["show", `${ref}:${f}`], { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
    const r = compareTexts(before, readFileSync(f, "utf8"), f);
    total += r.total;
    const d = r.onlyBefore.length + r.onlyAfter.length;
    console.log(`${d === 0 ? "ok  " : "DIFERE"} ${f}: ${r.total} textos, ${d} diferenças`);
    for (const t of r.onlyBefore) console.log(`   antes : ${JSON.stringify(t)}`);
    for (const t of r.onlyAfter) console.log(`   depois: ${JSON.stringify(t)}`);
    if (d) bad++;
  }
  console.log(`${files.length} arquivos, ${total} textos; arquivos com diferença: ${bad}`);
  process.exit(bad ? 1 : 0);
}
