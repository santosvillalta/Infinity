/** Variáveis de cor do CSS por bloco: `{ "<seletor> | <@media>": { "--nome": "valor" } }`. Lê só o que importa (sem interpretar o resto do CSS). */
export function cssColorVars(css: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const stack: string[] = [];
  let buf = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    if (ch === "/" && css[i + 1] === "*") { const end = css.indexOf("*/", i + 2); i = end < 0 ? css.length : end + 1; continue; }
    if (ch === "{") { stack.push(buf.trim().replace(/\s+/g, " ")); buf = ""; continue; }
    if (ch === "}") { takeDecls(); stack.pop(); buf = ""; continue; }
    if (ch === ";") { takeDecls(); buf = ""; continue; }
    buf += ch;
  }
  function takeDecls() {
    const m = /^\s*(--(?:st|ad|brand)[a-z0-9-]*)\s*:\s*([\s\S]+?)\s*$/.exec(buf);
    if (!m) return;
    const key = stack.length ? stack.join(" | ") : "(raiz)";
    (out[key] ??= {})[m[1]!] = m[2]!.replace(/\s+/g, " ");
  }
  return out;
}
