/**
 * Catraca da marca (Etapa 1): o nome da marca escrito em texto de `src/` e `config/` SÓ DESCE. Detector: `scripts/ops/brand-ratchet.ts`;
 * baseline: `config/brand-baseline.json` (arquivo → linhas). Falha se (a) um arquivo passar do número dele, (b) aparecer arquivo novo,
 * (c) o número real ficar menor que o baseline (baixe o baseline: `BRAND_BASELINE_UPDATE=1 pnpm vitest run config/__tests__/brand-ratchet.test.ts`).
 * Por arquivo (e não só no total) para ninguém "mudar a marca de lugar". Os prefixos internos NÃO entram (e não podem ser trocados).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_HOME, brandLines, scanBrand, stripComments, withoutNumericInfinity } from "../../scripts/ops/brand-ratchet";

const ROOT = path.resolve(__dirname, "../..");
const BASELINE_FILE = path.join(ROOT, "config/brand-baseline.json");
const W = "Infin" + "ity";   // a palavra montada: este teste não conta a si mesmo e o exemplo não vira "marca escrita"

describe("detector da catraca (scripts/ops/brand-ratchet.ts)", () => {
  it("conta o texto que escreve a marca", () => {
    expect(brandLines(`const a = "Site ${W}";`)).toBe(1);
    expect(brandLines(`<p>Resposta da ${W} · {x}</p>`)).toBe(1);
    expect(brandLines(`<legend>Selo (${W} + parceiro)</legend>`)).toBe(1);   // texto de tela entre parênteses não é número
    expect(brandLines(`a\n"da ${W}"\nb\n\`na ${W}\``)).toBe(2);
  });
  it("não conta comentários (de linha, de bloco e de várias linhas)", () => {
    expect(brandLines(`// da ${W}`)).toBe(0);
    expect(brandLines(`const a = 1; // da ${W}`)).toBe(0);
    expect(brandLines(`/* da ${W} */ const a = 1;`)).toBe(0);
    expect(brandLines(`/**\n * da ${W}\n */\nconst a = 1;`)).toBe(0);
    expect(brandLines(`{/* da ${W} */}`)).toBe(0);
    expect(stripComments(`const u = "https://x.y"; // fim`)[0]).toContain("https://x.y");   // endereço não é comentário
  });
  it(`não conta o ${W} numérico do JavaScript`, () => {
    for (const l of [`Math.min(${W}, ...xs)`, `let best = ${W};`, `(a ?? ${W}) - (b ?? ${W})`, `x ?? -${W}`, `cond ? ${W} : 0`, `return ${W};`]) expect(brandLines(l), l).toBe(0);
    expect(withoutNumericInfinity(`"Dica: ${W}"`)).toContain(W);   // dentro de aspas é texto
  });
  it("prefixos internos em minúscula não entram (cookies, backup, chaves do navegador)", () => {
    const w = W.toLowerCase();
    for (const l of [`"${w}_conta"`, `"${w}-backup v1"`, `"${w}:aviso-carrinho:"`, `'-${w}'`]) expect(brandLines(l), l).toBe(0);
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
    const worse = Object.keys(real).filter((f) => !(f in baseline) || real[f] > baseline[f]).map((f) => `${f}: ${real[f]} (baseline ${baseline[f] ?? "arquivo novo"})`);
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
