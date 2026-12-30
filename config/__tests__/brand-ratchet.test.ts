/**
 * Catraca da marca (Etapa 1): o nome da marca escrito em texto de `src/` e `config/` SÓ DESCE. Detector: `scripts/ops/brand-ratchet.ts`;
 * baseline: `config/brand-baseline.json` (arquivo → menções em texto, contadas com o analisador do TypeScript). Falha se (a) um arquivo passar do número dele, (b) aparecer arquivo novo,
 * (c) o número real ficar menor que o baseline (baixe o baseline: `BRAND_BASELINE_UPDATE=1 pnpm vitest run config/__tests__/brand-ratchet.test.ts`).
 * Por arquivo (e não só no total) para ninguém "mudar a marca de lugar". Os prefixos internos NÃO entram (e não podem ser trocados).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_HOME, brandMentions, brandPlaces, formatPlaces, scanBrand } from "../../scripts/ops/brand-ratchet";

const ROOT = path.resolve(__dirname, "../..");
const BASELINE_FILE = path.join(ROOT, "config/brand-baseline.json");
const W = "Infin" + "ity";   // a palavra montada: este teste não conta a si mesmo e o exemplo não vira "marca escrita"

describe("detector da catraca (scripts/ops/brand-ratchet.ts, analisador do TypeScript)", () => {
  const n = (src: string) => brandMentions(src, "arquivo.tsx");
  it("conta o texto que escreve a marca", () => {
    expect(n(`const a = "Site ${W}";`)).toBe(1);
    expect(n(`<p>Resposta da ${W} · {x}</p>`)).toBe(1);
    expect(n(`<legend>Selo (${W} + parceiro)</legend>`)).toBe(1);   // texto de tela entre parênteses não é número
    expect(n(`a\n"da ${W}"\nb\n\`na ${W}\``)).toBe(2);
  });
  it("conta o texto que o detector antigo deixava passar (r297 B1)", () => {
    expect(n(`<p>\n  ${W}, a sua loja de LED\n</p>`)).toBe(1);        // começa o parágrafo, seguido de vírgula
    expect(n(`<p>\n  ${W}\n</p>`)).toBe(1);                           // sozinho na linha
    expect(n(`<p>(${W}) e (${W}, outra)</p>`)).toBe(2);               // entre parênteses e vírgulas, fora de aspas
    expect(n(`const a = "${W.toUpperCase()}";`)).toBe(1);               // o nome todo em maiúsculas
    expect(n(`const a = "${W} e ${W}";`)).toBe(2);                     // segunda menção na mesma linha
    expect(n(`/* só um comentário */\nconst a = "da ${W}";\n/* outro */`)).toBe(1);   // texto depois de um `/*` não some
    expect(n('const a = `olá, ${nome}, da ' + W + '`;')).toBe(1);      // texto de modelo
  });
  it("não conta comentários (de linha, de bloco e de várias linhas)", () => {
    expect(n(`// da ${W}`)).toBe(0);
    expect(n(`const a = 1; // da ${W}`)).toBe(0);
    expect(n(`/* da ${W} */ const a = 1;`)).toBe(0);
    expect(n(`/**\n * da ${W}\n */\nconst a = 1;`)).toBe(0);
    expect(n(`{/* da ${W} */}`)).toBe(0);
    expect(n('const u = "https://x.y"; // fim')).toBe(0);                  // endereço não é comentário
  });
  it(`não conta o ${W} numérico do JavaScript, em nenhuma posição`, () => {
    for (const l of [`Math.min(${W}, ...xs)`, `let best = ${W};`, `(a ?? ${W}) - (b ?? ${W})`, `x ?? -${W}`, `cond ? ${W} : 0`, `return ${W};`,
      `a < ${W} && b`, `${W} - a`, `x === ${W} ? 1 : 2`, `if (a > ${W} || b) {}`, `const z = [${W}, 1];`]) expect(n(l), l).toBe(0);
    expect(n(`const t = \`${"$"}{${W}}\`;`)).toBe(0);                       // número dentro de ${...} de um texto de modelo
    expect(n(`"Dica: ${W}"`)).toBe(1);                                  // dentro de aspas é texto
  });
  it("aponta a linha e a coluna de cada menção (a partir de 1)", () => {
    expect(brandPlaces(`const a = 1;\n  const b = "da ${W}";`, "a.ts")).toEqual([{ line: 2, col: 17 }]);
    expect(formatPlaces(brandPlaces(`<p>\n  ${W} e "${W}"\n</p>`))).toBe("2:3, 2:15");
  });
  it("nomes de variável e de campo não são texto de tela", () => {
    expect(n(`const respostaDa${W} = 1; obj.respostaDa${W};`)).toBe(0);
  });
  it("prefixos internos em minúscula não entram (cookies, backup, chaves do navegador)", () => {
    const w = W.toLowerCase();
    for (const l of [`"${w}_conta"`, `"${w}-backup v1"`, `"${w}:aviso-carrinho:"`, `'-${w}'`]) expect(n(l), l).toBe(0);
  });
});

describe("catraca — só desce", () => {
  const baseline = (JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as { files: Record<string, number> }).files;
  const real = scanBrand(ROOT);

  if (process.env.BRAND_BASELINE_UPDATE === "1") {
    it("atualiza o baseline (só aceita baixar)", () => {
      const up = Object.keys(real).filter((f) => !(f in baseline) || real[f] > baseline[f]);
      expect(up, "a catraca não aceita subir nem arquivo novo").toEqual([]);
      writeFileSync(BASELINE_FILE, JSON.stringify({ _: (JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as { _: string })._, files: real }, null, 1) + "\n");
    });
    return;
  }

  it("nenhum arquivo passa do número dele e não entra arquivo novo", () => {
    const worse = Object.keys(real).filter((f) => !(f in baseline) || real[f] > baseline[f])
      .map((f) => `${f}: ${real[f]} (baseline ${baseline[f] ?? "arquivo novo"}) — menções em linha:coluna ${formatPlaces(brandPlaces(readFileSync(path.join(ROOT, f), "utf8"), f))}`);
    expect(worse, "texto novo com o nome da marca: use `brand` de src/lib/brand-text.ts").toEqual([]);
  });
  it("quando o número desce, o baseline desce junto (obriga a anotar o progresso)", () => {
    const better = Object.keys(baseline).filter((f) => (real[f] ?? 0) < baseline[f]).map((f) => `${f}: ${real[f] ?? 0} (baseline ${baseline[f]})`);
    expect(better, "rode: BRAND_BASELINE_UPDATE=1 pnpm vitest run config/__tests__/brand-ratchet.test.ts").toEqual([]);
  });
  it("a casa da marca (nome, contato e padrões) fica de fora e é pequena", () => {
    expect([...BRAND_HOME].sort()).toEqual(["config/env.ts", "config/seo-business.ts", "config/store.ts"]);
  });
});
