/**
 * Tipos de serviço dos Trabalhos — editáveis no painel (TRABALHOS_E_MANUTENCAO.md §12): o que fica fixo no código (textos, limites, SEO
 * de /trabalhos) e o que a migration cria (os 4 tipos iniciais, a chave estrangeira no lugar do CHECK fixo, nome único).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kindText, PORTFOLIO_DEFAULT_KIND, PORTFOLIO_KIND_CODE_RE, PORTFOLIO_PAGE, PORTFOLIO_TEXT, portfolioKindLimits } from "../portfolio";

const SQL = readFileSync("prisma/migrations/20261106120000_portfolio_kinds/migration.sql", "utf8");
const DOWN = readFileSync("docs/rollback/20261106120000_portfolio_kinds.down.sql", "utf8");

describe("tipos de serviço: a migration", () => {
  it("cria os 4 tipos iniciais (os 2 de manutenção de sempre + Instalação e Outro serviço), com código estável", () => {
    for (const row of ["('repair',       'Reparo',        0, true, true)", "('preventive',   'Preventiva',    1, true, true)",
      "('installation', 'Instalação',    2, true, false)", "('other',        'Outro serviço', 3, true, false)"]) expect(SQL).toContain(row);
    for (const code of ["repair", "preventive", "installation", "other"]) expect(code).toMatch(PORTFOLIO_KIND_CODE_RE);
    // o padrão da coluna (schema e banco) é o tipo protegido contra exclusão (r220 B-4)
    expect(readFileSync("prisma/schema.prisma", "utf8")).toMatch(new RegExp(`kind\\s+String\\s+@default\\("${PORTFOLIO_DEFAULT_KIND}"\\)`));
    expect(readFileSync("prisma/migrations/20261029090000_portfolio/migration.sql", "utf8")).toContain(`"kind"         TEXT        NOT NULL DEFAULT '${PORTFOLIO_DEFAULT_KIND}'`);
  });
  it("troca o CHECK fixo pela chave estrangeira (tipo em uso não sai) e o nome é único sem diferenciar maiúsculas", () => {
    expect(SQL).toContain(`DROP CONSTRAINT "portfolio_cases_kind_check"`);
    expect(SQL).toMatch(/FOREIGN KEY \("kind"\) REFERENCES "portfolio_kinds"\("code"\) ON UPDATE RESTRICT ON DELETE RESTRICT/);
    expect(SQL).toContain(`CREATE UNIQUE INDEX "portfolio_kinds_name_ci_key" ON "portfolio_kinds" (lower(btrim("name")))`);
    expect(SQL).toMatch(/char_length\(btrim\("name"\)\) BETWEEN 1 AND 40/);
  });
  it("o rollback volta o CHECK antigo sem apagar trabalho (os de tipo novo viram reparo e o tipo antigo fica na auditoria)", () => {
    expect(DOWN).toContain("'portfolio.kind.rollback'");
    expect(DOWN).toMatch(/UPDATE "portfolio_cases" SET "kind" = 'repair'/);
    expect(DOWN).toContain(`CHECK ("kind" IN ('repair','preventive'))`);
    expect(DOWN).not.toMatch(/DELETE FROM "portfolio_(cases|media)"/);
    // r220 B-1: o código antigo mostraria uma instalação publicada como "Reparo" na Manutenção → volta a rascunho; o antigo fica na auditoria
    expect(DOWN).toMatch(/SET "kind" = 'repair', "status" = 'draft', "published_at" = NULL/);
    expect(DOWN).toContain(`jsonb_build_object('kind', "kind", 'status', "status", 'published_at', "published_at")`);
  });
});

describe("tipos de serviço: textos e limites", () => {
  it("manutenção continua com problema/solução (trabalhos publicados não mudam de texto); os outros, necessidade/o que foi feito", () => {
    expect(kindText({ maintenance: true })).toMatchObject({ problem: "Problema encontrado", solution: "Solução aplicada", problemShort: "Problema", solutionShort: "Solução" });
    expect(kindText({ maintenance: false })).toMatchObject({ problem: "O que o cliente precisava", solution: "O que foi feito" });
    expect(kindText(null)).toBe(PORTFOLIO_TEXT.maintenance);
    for (const t of Object.values(PORTFOLIO_TEXT)) for (const v of Object.values(t)) expect(v.trim().length).toBeGreaterThan(0);
  });
  it("código do tipo: só minúsculas, números e hífen (é o endereço do filtro da loja)", () => {
    for (const ok of ["repair", "reforma-de-painel", "locacao-2"]) expect(ok).toMatch(PORTFOLIO_KIND_CODE_RE);
    for (const bad of ["", "Repair", "a b", "-x", "x-", "a--b", "<script>", "../x"]) expect(bad).not.toMatch(PORTFOLIO_KIND_CODE_RE);
    expect(portfolioKindLimits).toMatchObject({ nameMax: 40, codeMax: 40 });
  });
  it("SEO de /trabalhos: título absoluto até 60 caracteres e descrição até 155", () => {
    expect(PORTFOLIO_PAGE.absoluteTitle).toBe(true);
    expect(PORTFOLIO_PAGE.title.length).toBeLessThanOrEqual(60);
    expect(PORTFOLIO_PAGE.description.length).toBeLessThanOrEqual(155);
  });
});
