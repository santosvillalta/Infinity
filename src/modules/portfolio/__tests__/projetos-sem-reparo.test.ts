import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * R-225 (dono, 27/12/2026): reparo não é projeto. A página Projetos (`/trabalhos`: lista, filtros, total, indexação e sitemap) conta só tipos
 * com "É manutenção" desmarcado; o reparo continua em /manutencao, na própria página e no sitemap dela.
 */
const h = vi.hoisted(() => ({ wheres: [] as unknown[], kinds: [] as { code: string; name: string; maintenance: boolean }[], grouped: [] as unknown[] }));
vi.mock("@/lib/db", () => ({ db: {
  portfolioCase: {
    findMany: async (a: { where: unknown }) => { h.wheres.push(a.where); return []; },
    count: async (a: { where: unknown }) => { h.wheres.push(a.where); return 0; },
    groupBy: async () => h.grouped,
  },
  portfolioKind: { findMany: async (a: { where: { maintenance?: boolean } }) => h.kinds.filter((k) => a.where.maintenance === undefined || k.maintenance === a.where.maintenance) },
} }));

import { listPublishedCases, publishedCaseCount, publishedKindFilters } from "@/modules/portfolio/portfolio.public-repo";
import { composeSitemap } from "@/modules/seo/seo.service";

beforeEach(() => {
  h.wheres.length = 0;
  h.kinds = [{ code: "repair", name: "Reparo", maintenance: true }, { code: "installation", name: "Instalação", maintenance: false }];
  h.grouped = [{ kind: "repair", _count: { _all: 3 } }, { kind: "installation", _count: { _all: 2 } }];
});

describe("leitura pública da página Projetos", () => {
  it("o total (\"Todos\" e a indexação) conta só o que não é manutenção", async () => {
    await publishedCaseCount();
    expect(h.wheres[0]).toEqual({ status: "published", kindRef: { maintenance: false } });
  });
  it("os filtros não trazem tipo de manutenção", async () => {
    expect((await publishedKindFilters()).map((k) => [k.code, k.count])).toEqual([["installation", 2]]);
  });
  it("a lista pode pedir só manutenção, só projetos ou tudo", async () => {
    await listPublishedCases(undefined, { maintenance: false });
    await listPublishedCases(undefined, { maintenance: true });
    await listPublishedCases();
    expect(h.wheres).toEqual([
      { status: "published", kindRef: { maintenance: false } },
      { status: "published", kindRef: { maintenance: true } },
      { status: "published" },
    ]);
  });
});

describe("sitemap", () => {
  const urls = (portfolio: { slug: string; updatedAt: Date; maintenance: boolean }[]) => composeSitemap({ products: [], categories: [], institutional: [], portfolio })
    .map((e) => [new URL(e.url).pathname, e.lastModified?.toISOString().slice(0, 10)]);
  const repair = { slug: "reparo", updatedAt: new Date("2026-12-20T00:00:00Z"), maintenance: true };
  const project = { slug: "projeto", updatedAt: new Date("2026-12-01T00:00:00Z"), maintenance: false };

  it("só com reparo publicado, /trabalhos fica fora (a página estaria vazia e sem indexar)", () => {
    expect(urls([repair]).map((u) => u[0])).not.toContain("/trabalhos");
  });
  it("a data de /trabalhos é a do projeto mais recente, não a do reparo", () => {
    expect(urls([repair, project])).toContainEqual(["/trabalhos", "2026-12-01"]);
  });
  it("a página do reparo continua no sitemap", () => {
    expect(urls([repair, project]).map((u) => u[0])).toContain("/manutencao/trabalhos/reparo");
  });
});
