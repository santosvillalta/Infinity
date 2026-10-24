/**
 * Lote L4 (docs/03-funcionalidades/UIUX_L4_NUMEROS_E_PLURAIS.md): nas telas do lote não sobra plural de sistema antigo ("pedido(s)",
 * "sessão(ões)", "item(ns)", "disponível(is)"). Lê o código (como os testes de tela). Textos de services ficam para outro lote.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const TELAS = [
  "src/app/(admin)/admin/page.tsx", "src/app/(admin)/admin/pedidos/page.tsx", "src/app/(admin)/admin/orcamentos/page.tsx",
  "src/app/(admin)/admin/financeiro/page.tsx", "src/app/(admin)/admin/categorias/page.tsx", "src/app/(admin)/admin/marcas/page.tsx",
  "src/app/(admin)/admin/analytics/page.tsx", "src/app/(admin)/admin/analytics/produtos/page.tsx", "src/app/(admin)/admin/analytics/etapa/[etapa]/page.tsx",
  "src/app/(admin)/admin/busca/page.tsx", "src/app/(admin)/admin/canais/[canal]/page.tsx", "src/app/(admin)/admin/frete/page.tsx",
  "src/app/(admin)/admin/empresa/page.tsx", "src/app/(admin)/admin/privacidade/page.tsx", "src/app/(admin)/admin/status/page.tsx",
  "src/app/(admin)/admin/atencao/[id]/page.tsx", "src/app/(admin)/admin/indicadores/[metrica]/page.tsx", "src/app/(admin)/admin/estoque/[id]/page.tsx",
  "src/app/(admin)/admin/produtos/[id]/page.tsx", "src/app/(admin)/admin/promocoes/page.tsx", "src/app/(admin)/admin/promocoes/[id]/page.tsx",
  "src/app/(admin)/admin/pos-venda/actions.ts", "src/app/(admin)/admin/produtos/actions.ts",
  "src/components/admin/analytics-ui.tsx", "src/components/admin/charts.tsx", "src/components/admin/finance-model.ts", "src/components/admin/image-dropzone.tsx",
  "src/components/admin/promotion-wizard.tsx", "src/components/admin/shell.tsx", "src/components/admin/shipping-test.tsx",
  "src/components/store/account/photo-upload.tsx", "src/components/store/maintenance/maintenance-wizard.tsx",
];
/** Palavra de TEXTO (minúscula, depois de espaço, ">", aspas ou crase) colada a "(s)", "(es)", "(ns)", "(ões)" ou "(is)" — o plural de
 *  sistema antigo. Chamada de código (`civilDayBounds(s)`, `{count(s)}`, ` tone(s);`) não conta. */
const VELHO = /(?<=[\s>"'`])[a-zà-ú]+\((s|es|ns|ões|is)\)(?![;,]| =>)/;

describe("plurais em bom português nas telas do lote L4", () => {
  for (const f of TELAS) it(f, () => {
    const linhas = readFileSync(f, "utf8").split(/\r?\n/).map((l, i) => [i + 1, l] as const).filter(([, l]) => VELHO.test(l));
    expect(linhas.map(([n, l]) => `${n}: ${l.trim().slice(0, 100)}`)).toEqual([]);
  });
});

describe("porcentagem e milhar", () => {
  it("Funil por produto mostra estoque e dias de cobertura com ponto de milhar", () => {
    const src = readFileSync("src/app/(admin)/admin/analytics/produtos/page.tsx", "utf8");
    expect(src).toMatch(/num\(p\.available\)/);
    expect(src).toMatch(/plural\(p\.daysOfCover, "dia", "dias"\)/);
  });
  it("os três formatadores de porcentagem usam o formatador único", () => {
    for (const f of ["src/components/admin/finance-ui.tsx", "src/components/admin/analytics-ui.tsx", "src/app/(admin)/admin/promocoes/format.ts"])
      expect(readFileSync(f, "utf8"), f).toMatch(/@\/lib\/pt-format/);
  });
});
