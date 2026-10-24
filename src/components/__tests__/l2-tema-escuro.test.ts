/**
 * Lote L2 (docs/03-funcionalidades/UIUX_L2_TEMA_ESCURO.md): no escuro, a loja declara `color-scheme` (controles nativos no tom do tema) e
 * o painel clareia o texto cinza/âmbar das telas antigas. Lê o CSS; o contraste é CALCULADO contra os fundos do painel escuro.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n");
const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** O bloco do lote L2 (fim do arquivo). */
const bloco = () => { const i = css.indexOf("/* Lote L2"); expect(i, "bloco do lote L2").toBeGreaterThan(0); return css.slice(i); };

describe("loja: controles nativos no tom do tema", () => {
  it("color-scheme claro no .store e escuro no tema escuro", () => {
    const b = bloco();
    expect(b).toMatch(/\.store \{ color-scheme: light; \}/);
    expect(b).toMatch(/@media \(prefers-color-scheme: dark\) \{[\s\S]*\.store \{ color-scheme: dark; \}/);
  });
});

describe("painel escuro: texto de apoio legível", () => {
  const fundos = () => {
    const m = css.match(/--ad-base: (#[0-9a-f]{6}); --ad-raised: (#[0-9a-f]{6}); --ad-subtle: (#[0-9a-f]{6});\n    --ad-ink: #ecebe7/);
    expect(m, "fundos do painel escuro").not.toBeNull(); return [m![1], m![2], m![3]];
  };
  for (const tom of ["slate-500", "slate-600", "amber-700"]) it(`${tom}: ≥ 4,5:1 sobre base, cartão e área secundária`, () => {
    const m = bloco().match(new RegExp(`--color-${tom}: (#[0-9a-f]{6})`)); expect(m, tom).not.toBeNull();
    for (const f of fundos()) expect(contraste(m![1], f), `${tom} sobre ${f}`).toBeGreaterThanOrEqual(4.5);
  });
  it("esses tons só aparecem como cor de TEXTO no painel (nenhum fundo, borda ou gráfico muda)", () => {
    const arquivos: string[] = [];
    const anda = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== "__tests__") anda(p); } else if (/\.tsx?$/.test(n)) arquivos.push(p); } };
    anda("src/app/(admin)"); anda("src/components/admin");
    const usos = arquivos.flatMap((f) => readFileSync(f, "utf8").match(/[a-z:-]*-(slate-500|slate-600|amber-700)\b/g) ?? []);
    expect(usos.length).toBeGreaterThan(0);
    expect(usos.filter((u) => !/(^|:)text-(slate-500|slate-600|amber-700)$/.test(u))).toEqual([]);
  });
});
