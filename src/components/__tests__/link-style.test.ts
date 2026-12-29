/**
 * Estilo único de link (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md §3): um estilo só para links de TEXTO, no painel e na loja
 * (`.ui-link` em globals.css), com sublinhado sempre visível, foco visível e contraste AA CALCULADO a partir dos tokens do CSS.
 * Lê o código (como os testes de tela): as regras do CSS, o contraste e uma varredura de todos os <Link>/<a> do projeto.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n");

// ---------------------------------------------------------------- CSS: regras e tokens
/** O texto de um bloco `{ … }` que começa em `abre` (com as chaves aninhadas respeitadas). */
function bloco(abre: string, de = 0): string {
  const i = css.indexOf(abre, de); expect(i, `não achei: ${abre.trim()}`).toBeGreaterThanOrEqual(0);
  let d = 0; let k = css.indexOf("{", i);
  const ini = k;
  for (; k < css.length; k++) { if (css[k] === "{") d++; else if (css[k] === "}" && --d === 0) break; }
  return css.slice(ini + 1, k);
}
const tok = (b: string, nome: string): string => { const m = b.match(new RegExp(`${nome}:\\s*(#[0-9a-fA-F]{6})`)); expect(m, `token ${nome}`).not.toBeNull(); return m![1]; };
const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("estilo único de link — as regras", () => {
  const ui = () => bloco("\n.ui-link {");
  it("existe a classe .ui-link: sublinhado SEMPRE visível (a cor sozinha não distingue o link), espessura e distância definidas", () => {
    const b = ui();
    expect(b).toMatch(/text-decoration-line:\s*underline/);
    expect(b).toMatch(/text-decoration-thickness:\s*1px/);
    expect(b).toMatch(/text-underline-offset:\s*0\.2em/);
    expect(b).toMatch(/font-weight:\s*500/);
    expect(bloco("\n.ui-link:hover {")).toMatch(/text-decoration-thickness:\s*2px/);   // o hover reforça, nunca é a única pista
  });
  it("a cor é o tom principal de texto de cada área (painel: --ad-ink; loja: --st-ink), nunca azul avulso", () => {
    expect(bloco("\n.adm .ui-link {")).toMatch(/--link-ink:\s*var\(--ad-ink\)/);
    expect(bloco("\n.store .ui-link {")).toMatch(/--link-ink:\s*var\(--st-ink\)/);
    expect(ui()).toMatch(/color:\s*var\(--link-ink,\s*currentColor\)/);
  });
  it("o foco continua visível: o anel de 2 px de cada área existe e .ui-link nunca o esconde", () => {
    expect(css).toMatch(/\.adm :focus-visible \{ outline: 2px solid var\(--ad-focus\)/);
    expect(css).toMatch(/\.store :focus-visible \{ outline: 2px solid var\(--st-ink\)/);
    expect(css).not.toMatch(/\.ui-link[^{}]*\{[^}]*outline:\s*(none|0)/);
    expect(ui()).not.toMatch(/outline/);
  });
});

describe("estilo único de link — contraste AA calculado com as cores do CSS (claro e escuro, painel e loja)", () => {
  const conjuntos: [string, () => { ink: string; fundos: Record<string, string>; foco: string; fundosFoco: string[] }][] = [
    ["painel claro", () => { const b = bloco("\n.adm {"); return { ink: tok(b, "--ad-ink"), foco: tok(b, "--ad-focus"), fundosFoco: ["--ad-base", "--ad-raised", "--ad-subtle"],
      fundos: Object.fromEntries(["--ad-base", "--ad-raised", "--ad-subtle", "--ad-success-bg", "--ad-warning-bg", "--ad-info-bg", "--ad-danger-bg", "--ad-neutral-bg"].map((t) => [t, tok(b, t)])) }; }],
    ["painel escuro", () => { const b = bloco("  .adm {", css.indexOf("@media (prefers-color-scheme: dark) {\n  .adm {")); return { ink: tok(b, "--ad-ink"), foco: tok(b, "--ad-focus"), fundosFoco: ["--ad-base", "--ad-raised", "--ad-subtle"],
      fundos: Object.fromEntries(["--ad-base", "--ad-raised", "--ad-subtle", "--ad-success-bg", "--ad-warning-bg", "--ad-info-bg", "--ad-danger-bg", "--ad-neutral-bg"].map((t) => [t, tok(b, t)])) }; }],
    ["loja clara", () => { const b = bloco("\n.store {"); return { ink: tok(b, "--st-ink"), foco: tok(b, "--st-ink"), fundosFoco: ["--st-bg", "--st-surface"],
      fundos: Object.fromEntries(["--st-bg", "--st-surface", "--st-soft"].map((t) => [t, tok(b, t)])) }; }],
    ["loja escura", () => { const b = bloco("  .store {", css.indexOf("@media (prefers-color-scheme: dark) {\n  .store {")); return { ink: tok(b, "--st-ink"), foco: tok(b, "--st-ink"), fundosFoco: ["--st-bg", "--st-surface"],
      fundos: Object.fromEntries(["--st-bg", "--st-surface", "--st-soft"].map((t) => [t, tok(b, t)])) }; }],
  ];
  it.each(conjuntos)("%s: o texto do link tem ≥ 4,5:1 (WCAG 1.4.3) sobre TODOS os fundos onde ele aparece, e o anel de foco ≥ 3:1 (1.4.11)", (_nome, ler) => {
    const { ink, fundos, foco, fundosFoco } = ler();
    for (const [t, cor] of Object.entries(fundos)) expect(contraste(ink, cor), `${t} ${cor}`).toBeGreaterThanOrEqual(4.5);
    for (const t of fundosFoco) expect(contraste(foco, fundos[t]), `foco sobre ${t}`).toBeGreaterThanOrEqual(3);
  });
  it("a faixa escura da loja (st-band, grafite nos dois temas, texto claro): o link dentro dela usa o texto da faixa, e passa", () => {
    expect(css).toMatch(/\.store \.st-band \.ui-link \{ --link-ink: var\(--st-band-ink\)/);
    const banda = css.match(/\.store \.st-band \{ --st-band-ink: (#[0-9a-fA-F]{6});[^}]*background: (#[0-9a-fA-F]{6})/);
    const escuro = css.match(/@media \(prefers-color-scheme: dark\) \{ \.store \.st-band \{ background: (#[0-9a-fA-F]{6})/);
    expect(banda, "tokens da faixa").not.toBeNull(); expect(escuro, "fundo da faixa no escuro").not.toBeNull();
    expect(contraste(banda![1], banda![2])).toBeGreaterThanOrEqual(4.5);
    expect(contraste(banda![1], escuro![1])).toBeGreaterThanOrEqual(4.5);
  });
});

// ---------------------------------------------------------------- varredura de todos os <Link>/<a>
type Tag = { texto: string; arquivo: string };
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
function tags(src: string): string[] {
  const out: string[] = []; const re = /<(Link|a)(?=[\s>])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length; let depth = 0; let q: string | null = null;
    for (; i < src.length; i++) {
      const c = src[i];
      if (q) { if (c === q && src[i - 1] !== "\\") q = null; continue; }
      if (c === '"' || (c === "`" && depth > 0) || (c === "'" && depth > 0)) { q = c; continue; }
      if (c === "{") depth++; else if (c === "}") depth--;
      else if (c === ">" && depth === 0 && src[i - 1] !== "=") { out.push(src.slice(m.index, i + 1)); break; }
    }
  }
  return out;
}
const arquivos = walk("src").filter((f) => f.endsWith(".tsx")).map((f) => f.replace(/\\/g, "/"));
const todas: Tag[] = arquivos.flatMap((arquivo) => tags(readFileSync(arquivo, "utf8").replace(/\r\n/g, "\n")).map((texto) => ({ texto, arquivo })));
const ANTIGO = /(^|[\s"'`])(hover:|group-hover:)?underline(\s|"|'|`|$)|text-(sky|blue)-\d{3}/;
const ehBotao = (t: string) => /(^|[\s"'`])st-btn/.test(t);
const antigos = todas.filter((t) => ANTIGO.test(t.texto) && !/ui-link/.test(t.texto) && !ehBotao(t.texto));

/**
 * className por CONSTANTE (`const link = "…underline…"; <Link className={link}>`): a varredura acima só lê o texto escrito dentro da tag e
 * não enxergava este caso (a barra lateral do painel usava assim: achado B-1 do #80). Devolve as constantes de texto do arquivo que têm o
 * padrão antigo E aparecem dentro de um `className={…}` do mesmo arquivo — em qualquer tag (`<Link>`, `<a>`, `<button>`…).
 */
function constantesAntigas(src: string): string[] {
  const out: string[] = []; const re = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/g; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const [, nome, valor] = m;
    if (!ANTIGO.test(valor) || /ui-link/.test(valor) || ehBotao(valor)) continue;
    const id = nome.replace(/\$/g, "\\$");   // `${…}` dentro de um template em className não encerra a busca; o nome pode ter `$` (sem \b)
    if (new RegExp(`className=\\{(?:[^}]|\\$\\{[^}]*\\})*?(?<![\\w$])${id}(?![\\w$])`).test(src)) out.push(`${nome} = ${valor.slice(0, 80)}`);
  }
  return out;
}
const porConstante = arquivos.flatMap((arquivo) => constantesAntigas(readFileSync(arquivo, "utf8").replace(/\r\n/g, "\n")).map((texto) => ({ texto, arquivo })));

/**
 * Arquivos que PRs abertos (#64, #70, #72, #71; o #69 já entrou e foi migrado) ou o Financeiro/Custos (Arquiteto) tocam em paralelo: mantêm o padrão antigo
 * por ora, para não gerar conflito. Cada um migra no PR seguinte, depois de o PR que o toca entrar; a lista só encolhe.
 */
const EXCECOES = [
  "src/app/(admin)/admin/atendimento/[numero]/page.tsx", "src/app/(admin)/admin/atendimento/page.tsx", "src/app/(admin)/admin/custos/page.tsx",
  "src/app/(admin)/admin/empresa/page.tsx", "src/app/(admin)/admin/financeiro/page.tsx", "src/app/(admin)/admin/frete/page.tsx",
  "src/app/(admin)/admin/orcamentos/[id]/page.tsx", "src/app/(admin)/admin/pedidos/[id]/page.tsx",
  "src/app/(admin)/admin/politicas/page.tsx", "src/app/(admin)/admin/pos-venda/[id]/page.tsx", "src/app/(admin)/admin/precos/[offerId]/page.tsx",
  "src/app/(admin)/admin/produtos/[id]/page.tsx", "src/app/(admin)/admin/promocoes/[id]/page.tsx",
];

describe("estilo único de link — varredura de todos os <Link> e <a> do projeto", () => {
  it("a migração aconteceu: mais de cem links de texto usam ui-link", () => {
    expect(todas.filter((t) => /ui-link/.test(t.texto)).length).toBeGreaterThan(100);
  });
  it("nenhum link de texto fora das exceções usa o padrão antigo (sublinhado avulso, sublinhado só no hover, azul 'sky')", () => {
    const fora = antigos.filter((t) => !EXCECOES.includes(t.arquivo));
    expect(fora.map((t) => `${t.arquivo}: ${t.texto.slice(0, 120)}`)).toEqual([]);
  });
  it("cada exceção ainda tem o padrão antigo (lista velha falha: quem migrar um arquivo o tira da lista)", () => {
    for (const arquivo of EXCECOES) expect(antigos.some((t) => t.arquivo === arquivo), `${arquivo} já foi migrado: tire-o das exceções`).toBe(true);
  });
  it("dentro de um ui-link não há outro estilo por cima (sublinhado, azul ou cor de texto avulsos): o estilo é um só", () => {
    const sujos = todas.filter((t) => /ui-link/.test(t.texto) && /(^|[\s"'`])(hover:|group-hover:)?underline(\s|"|'|`|$)|text-(sky|blue)-\d{3}|(^|[\s"'`])(hover:)?text-(st|ad)-(ink|ink-2|muted)(\s|"|'|`|$)|text-slate-\d{3}/.test(t.texto));
    expect(sujos.map((t) => `${t.arquivo}: ${t.texto.slice(0, 120)}`)).toEqual([]);
  });
  it("os botões em forma de link (st-btn) não levam sublinhado de link (são botões)", () => {
    expect(todas.filter((t) => ehBotao(t.texto) && /(^|[\s"'`])underline(\s|"|'|`|$)/.test(t.texto)).map((t) => t.arquivo)).toEqual([]);
  });
});

describe("estilo único de link — className por constante (a varredura enxerga o que não está escrito dentro da tag)", () => {
  it("o varredor acusa a constante com o padrão antigo usada em className (o caso da barra lateral) e ignora o que não vale", () => {
    const sujo = 'const link = "rounded text-slate-600 underline underline-offset-2 hover:text-slate-900";\nreturn <Link href="/x" className={link}>A</Link>;';
    expect(constantesAntigas(sujo)).toHaveLength(1);
    expect(constantesAntigas('const t = `text-sky-700 hover:underline`; const x = <a className={`mt-2 ${t}`}>A</a>;')).toHaveLength(1);   // por template
    expect(constantesAntigas('const link = "underline"; const x = <a className={`${a} ${link}`}>A</a>;')).toHaveLength(1);                     // com outra expressão antes dela
    expect(constantesAntigas('const $l = "underline underline-offset-2"; const x = <a className={$l}>A</a>;')).toHaveLength(1);                // nome com `$`
    expect(constantesAntigas('const links = "underline"; const x = <a className={link}>A</a>;')).toEqual([]);                                  // outro nome (não é prefixo)
    expect(constantesAntigas('const b = "st-btn underline"; const x = <a className={b}>A</a>;')).toEqual([]);                                 // botão st-btn: igual à varredura das tags
    expect(constantesAntigas('const link = "ui-link"; const x = <Link className={link}>A</Link>;')).toEqual([]);                               // já migrada
    expect(constantesAntigas('const nota = "texto com underline solto"; const x = <p>{nota}</p>;')).toEqual([]);                              // não vai para className
  });
  it("nenhuma constante de classe com o padrão antigo alimenta um className fora das exceções", () => {
    expect(porConstante.filter((t) => !EXCECOES.includes(t.arquivo)).map((t) => `${t.arquivo}: ${t.texto}`)).toEqual([]);
  });
  it("a barra lateral do painel (o layout.tsx monta o AccountActions): 'Segurança' e 'Sair' usam ui-link; 'Sair' segue sendo o botão do formulário de saída", () => {
    const layout = readFileSync("src/app/(admin)/admin/layout.tsx", "utf8").replace(/\r\n/g, "\n");
    const acoes = readFileSync("src/components/admin/account-actions.tsx", "utf8").replace(/\r\n/g, "\n");   // o markup mora aqui desde o menu recolhido (UIUX_MENU_E_LINKS.md §9)
    expect(layout).toMatch(/<AccountActions\b/);
    expect(acoes).toMatch(/<Link href="\/admin\/seguranca" className="ui-link">Segurança<\/Link>/);
    expect(acoes).toMatch(/<form action=\{signOutAction\}( data-sign-out)?><button type="submit" className="ui-link">Sair<\/button><\/form>/);
    expect(layout).not.toMatch(/const link = /);
  });
});
