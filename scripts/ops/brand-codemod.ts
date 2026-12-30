/**
 * Troca automática do nome da marca escrito em TEXTO por `brand` (config/brand-text.ts). Usa o analisador do TypeScript, então só mexe em
 * texto entre aspas, texto de modelo e texto solto do JSX (nunca em comentário, nome de código ou `Infinity` numérico). O texto que o
 * cliente vê NÃO muda: "da Infinity" vira `${brand.of}` e continua sendo "da Infinity" para a marca de hoje.
 *
 * Uso: `pnpm exec tsx scripts/ops/brand-codemod.ts <arquivo>...` — grava os arquivos e lista o que ficou para fazer à mão ("MANUAL:").
 * Não decide sozinho: tipo literal, `case`, chave de objeto, `import`, texto com crase/barra e JSX com quebra de linha colada na marca saem como MANUAL.
 * Se o arquivo já tem uma variável ou parâmetro chamado `brand` (ex.: a marca do layout do e-mail), o ajudante entra com outro nome
 * (`brandText`): senão `brand.of` leria o objeto errado e o texto sairia "undefined" sem nenhum erro de tipo claro.
 * Sempre confira o diff e compare as telas (tests/e2e/telas-texto.spec.ts) antes de abrir o PR.
 */
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const BRAND_IMPORT = 'import { brand } from "@config/brand-text";';
export const BRAND_IMPORT_ALIAS = 'import { brand as brandText } from "@config/brand-text";';
const RE = /(?<![\p{L}\p{N}_])(com a|da|na|pela|à|a|A) Infinity(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])Infinity(?![\p{L}\p{N}_])/gu;
const FORM: Record<string, string> = { "com a": "with", da: "of", na: "in", pela: "by", "à": "to", a: "the", A: "The" };
const expr = (art: string | undefined, id: string) => (art ? `${id}.${FORM[art]}` : `${id}.name`);
const conv = (text: string, id: string) => text.replace(RE, (_m, art?: string) => "${" + expr(art, id) + "}");

/** O arquivo declara algo chamado `brand` (parâmetro, variável ou desestruturação)? Então o nome já está ocupado. */
function declaresBrand(sf: ts.SourceFile): boolean {
  let found = false;
  const walk = (n: ts.Node) => {
    if ((ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isBindingElement(n)) && ts.isIdentifier(n.name) && n.name.text === "brand") found = true;
    if (!found) ts.forEachChild(n, walk);
  };
  walk(sf);
  return found;
}

/** Onde o nome NÃO é texto de tela: comparação, Number("..."), valor de enum, SQL/texto marcado por função. Vai para MANUAL (r303 O1). */
function notScreenText(n: ts.Node): boolean {
  const p = n.parent;
  if (!p) return false;
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(p.operatorToken.kind)) return true;
  if (ts.isCallExpression(p) && ts.isIdentifier(p.expression) && ["Number", "parseFloat", "parseInt", "BigInt"].includes(p.expression.text)) return true;
  if (ts.isEnumMember(p)) return true;
  const tpl = ts.isTemplateHead(n) ? p : ts.isTemplateMiddle(n) || ts.isTemplateTail(n) ? p.parent : n;   // a expressão de texto de modelo a que o pedaço pertence
  return !!tpl.parent && ts.isTaggedTemplateExpression(tpl.parent);
}

export function convertBrandText(source: string, fileName: string): { code: string; edits: number; manual: string[] } {
  const crlf = source.includes("\r\n");
  let src = source.replace(/\r\n/g, "\n");
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.Latest, true, /x$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const alias = declaresBrand(sf) && !src.includes(BRAND_IMPORT);
  const id = alias ? "brandText" : "brand";
  const importLine = alias ? BRAND_IMPORT_ALIAS : BRAND_IMPORT;
  const edits: { start: number; end: number; text: string }[] = [];
  const manual: string[] = [];
  const visit = (n: ts.Node) => {
    const isText = n.kind === ts.SyntaxKind.JsxText || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n);
    const raw = isText ? n.getText(sf) : "";
    if (isText && raw.includes("Infinity") && raw.trim()) {
      const where = `${fileName}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
      RE.lastIndex = 0;
      if (n.kind !== ts.SyntaxKind.JsxText && notScreenText(n)) manual.push(`${where} (não é texto de tela): ${raw.slice(0, 80)}`);
      else if (!RE.test(raw)) manual.push(`${where} (sem padrão): ${raw.slice(0, 80)}`);
      else if (n.kind === ts.SyntaxKind.JsxText) {
        RE.lastIndex = 0;   // `test` acima deixa a busca avançada: sem isto o matchAll pulava a 1ª menção e o texto saía colado ("Fale coma Infinity")
        const glued = [...raw.matchAll(RE)].some((m) => /^\s*\n/.test(raw.slice(m.index! + m[0].length)) || /\n\s*$/.test(raw.slice(0, m.index!)));   // quebra de linha colada perderia um espaço
        if (glued) manual.push(`${where} (JSX com quebra de linha): ${raw.trim().slice(0, 80)}`);
        else edits.push({ start: n.getStart(sf), end: n.getEnd(), text: raw.replace(RE, (_m, art?: string) => "{" + expr(art, id) + "}") });
      } else if (ts.isStringLiteral(n)) {
        const inner = raw.slice(1, -1);
        const p = n.parent;
        if (/[\\`]|\$\{/.test(inner) || ts.isImportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p) || (ts.isPropertyAssignment(p) && p.name === n)) manual.push(`${where} (literal especial): ${raw.slice(0, 80)}`);
        else { const t = "`" + conv(inner, id) + "`"; edits.push({ start: n.getStart(sf), end: n.getEnd(), text: ts.isJsxAttribute(p) ? "{" + t + "}" : t }); }
      } else edits.push({ start: n.getStart(sf), end: n.getEnd(), text: conv(raw, id) });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!edits.length) return { code: source, edits: 0, manual };
  for (const e of edits.sort((a, b) => b.start - a.start)) src = src.slice(0, e.start) + e.text + src.slice(e.end);
  if (!src.includes(importLine)) {
    const lines = src.split("\n"); let last = -1;
    for (let i = 0; i < Math.min(lines.length, 80); i++) if (/^(import .* from ".*";|\} from ".*";)$/.test(lines[i])) last = i;
    if (last < 0) { manual.push(`${fileName} (sem import para acrescentar o brand)`); return { code: source, edits: 0, manual }; }
    lines.splice(last + 1, 0, importLine); src = lines.join("\n");
  }
  return { code: crlf ? src.replace(/\n/g, "\r\n") : src, edits: edits.length, manual };
}

if (process.argv[1] && /brand-codemod\.ts$/.test(process.argv[1])) {
  for (const file of process.argv.slice(2)) {
    const r = convertBrandText(readFileSync(file, "utf8"), file);
    if (r.edits) writeFileSync(file, r.code);
    console.log(r.edits ? `editado: ${file} (${r.edits})` : `sem edição: ${file}`);
    r.manual.forEach((m) => console.log(`MANUAL: ${m}`));
  }
}
