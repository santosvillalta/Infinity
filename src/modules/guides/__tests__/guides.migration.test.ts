/** Os 3 rascunhos que a migration grava, lidos do próprio SQL (sem banco): passam na validação e não prometem o que não devem. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE_TEXT_DEFAULTS } from "@config/guides";
import { parseGuide, publishProblems } from "../guides.model";

const sql = readFileSync("prisma/migrations/20261222140000_guides/migration.sql", "utf8");
const raw = [...sql.matchAll(/\$guide\$([\s\S]*?)\$guide\$/g)].map((m) => m[1]);
// como no banco: cada marcador vira um identificador (ou vazio) antes de o JSON existir
const drafts = raw.map((j) => parseGuide(JSON.parse(j.replace(/@@[cp]:[a-z0-9-]+@@/g, "00000000-0000-4000-8000-000000000000"))));

describe("migration dos guias", () => {
  it("três rascunhos, válidos, com o endereço aprovado; nada publicado pela migration", () => {
    expect(drafts.map((d) => d?.slug)).toEqual(["faixa-apagada-painel-de-led", "qual-ci-o-modulo-usa", "diferenca-p2-5-p3-9-p4"]);
    expect(sql).not.toMatch(/'published',\s*\d/);
    expect(sql.match(/^ON CONFLICT DO NOTHING;/gm)).toHaveLength(3);
    for (const id of new Set(GUIDE_TEXT_DEFAULTS.categoryLines.map((l) => l.guideId))) expect(sql).toContain(`'${id}'`);
  });

  it("só aditiva: não altera nem apaga nada que já existe", () => {
    const comandos = sql.replace(/\$guide\$[\s\S]*?\$guide\$/g, "''").replace(/--.*$/gm, "");
    expect(comandos).not.toMatch(/\b(DROP|DELETE FROM|TRUNCATE|UPDATE\s+")/i);
    expect([...comandos.matchAll(/ALTER TABLE "(\w+)"/g)].every((m) => m[1].startsWith("guide"))).toBe(true);
  });

  it("toda publicação começa travada: cada rascunho tem itens 'Confira antes de publicar' sem marcar (P1 a P7)", () => {
    for (const d of drafts) {
      expect(d!.checks.every((c) => !c.done)).toBe(true);
      expect(publishProblems(d).length).toBeGreaterThan(0);
    }
    expect(drafts.map((d) => d!.checks.map((c) => c.id))).toEqual([["P1", "P2", "P3", "P7"], ["P4", "P5", "P7"], ["P6", "P7"]]);
    expect(drafts.flatMap((d) => d!.checks).filter((c) => c.sentence).map((c) => c.id)).toEqual(["P1", "P6"]);
  });

  it("Merchant Center em análise: sem preço, sem estoque e sem frete grátis; as frases de P1 e P6 não entram no texto", () => {
    for (const [i, d] of drafts.entries()) {
      const publico = { ...d!, checks: [] };
      expect(JSON.stringify(publico), `guia ${i + 1}`).not.toMatch(/R\$|estoque|frete gr[aá]tis|reencaixar|reencaixe|etiqueta do módulo/i);
    }
  });

  it("todo link de peça aponta por identificador, resolvido pelo endereço na própria migration", () => {
    const placeholders = [...new Set(raw.join("").match(/@@[cp]:[a-z0-9-]+@@/g))];
    expect(placeholders.length).toBeGreaterThan(8);
    for (const p of placeholders) {
      const [, kind, slug] = /@@([cp]):([a-z0-9-]+)@@/.exec(p)!;
      expect(sql).toContain(`'${p}', COALESCE((SELECT "id"::text FROM "${kind === "c" ? "categories" : "products"}" WHERE "slug" = '${slug}'), '')`);
    }
  });

  it("a volta apaga só as duas tabelas e a linha da migration", () => {
    const down = readFileSync("docs/rollback/20261222140000_guides.down.sql", "utf8").replace(/--.*$/gm, "");
    expect([...down.matchAll(/DROP TABLE "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(["guide_old_slugs", "guides"]);
    expect(down).toContain(`DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222140000_guides'`);
  });
});
