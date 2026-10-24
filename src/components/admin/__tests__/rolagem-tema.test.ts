/**
 * Rolagem do painel no tom do tema: sem `color-scheme`, o escuro mostrava barras de rolagem e a alça do textarea BRANCAS.
 * Trava: cada tema declara o seu `color-scheme`, o polegar tem ≥ 3:1 sobre as superfícies do painel (WCAG 1.4.11), a barra da
 * página (<html>) repete os mesmos valores e a rolagem nunca é escondida. Também o textarea do painel não pode ficar preso na
 * altura de uma linha no computador (`sm:h-9` do campo comum), o que criava rolagem até com o campo vazio.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inputClass } from "../ui";

const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n");
const bloco = (abre: string, de = 0) => { const i = css.indexOf(abre, de); expect(i, abre).toBeGreaterThanOrEqual(0); let d = 0; let k = css.indexOf("{", i); const ini = k; for (; k < css.length; k++) { if (css[k] === "{") d++; else if (css[k] === "}" && --d === 0) break; } return css.slice(ini + 1, k); };
const tok = (b: string, n: string) => { const m = b.match(new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`)); expect(m, n).not.toBeNull(); return m![1]; };
const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const claro = bloco("\n.adm {");
const escuro = bloco("  .adm {", css.indexOf("@media (prefers-color-scheme: dark) {\n  .adm {"));

describe("rolagem do painel no tom do tema", () => {
  it("cada tema declara o seu color-scheme (controles nativos escuros no escuro)", () => {
    expect(claro).toMatch(/color-scheme:\s*light/);
    expect(escuro).toMatch(/color-scheme:\s*dark/);
  });
  it("polegar da barra ≥ 3:1 sobre base, raised e subtle, nos dois temas", () => {
    for (const b of [claro, escuro]) for (const fundo of ["--ad-base", "--ad-raised", "--ad-subtle"])
      expect(ratio(tok(b, "--ad-scroll-thumb"), tok(b, fundo)), fundo).toBeGreaterThanOrEqual(3);
  });
  it("barra da página (<html>) usa os mesmos valores do painel, em regra separada", () => {
    const raiz = bloco("\n:root:has(.adm) {");
    const raizEscura = bloco(":root:has(.adm) {", css.indexOf("@media (prefers-color-scheme: dark) { :root:has(.adm)"));
    expect(raiz).toMatch(/color-scheme:\s*light/); expect(raizEscura).toMatch(/color-scheme:\s*dark/);
    expect(raiz).toContain(`scrollbar-color: ${tok(claro, "--ad-scroll-thumb")} transparent`);
    expect(raizEscura).toContain(`scrollbar-color: ${tok(escuro, "--ad-scroll-thumb")} transparent`);
    expect(css).not.toMatch(/:root:has\(\.adm\)\s*,/);   // em lista com outro seletor, navegador sem :has descartaria tudo
  });
  it("a rolagem fica fina, nunca escondida", () => {
    expect(css).toMatch(/\.adm, \.adm \* \{ scrollbar-width: thin;/);
    expect(css).not.toMatch(/scrollbar-width:\s*none/);
    expect(css).not.toMatch(/::-webkit-scrollbar\s*\{[^}]*display:\s*none/);
  });
  it("textarea do painel desfaz a altura fixa do campo comum também no computador", () => {
    expect(inputClass).toMatch(/\bsm:h-9\b/);   // se isto mudar, revisar o Textarea
    const src = readFileSync("src/components/admin/ui/index.tsx", "utf8");
    expect(src).toMatch(/export function Textarea[^\n]*"h-auto py-2 sm:h-auto"/);
  });
});
