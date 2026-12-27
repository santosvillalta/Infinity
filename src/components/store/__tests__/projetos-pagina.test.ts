import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * R-226 (desenho aprovado pelo dono em 27/12/2026): Projetos com cartão compacto 4:5 (UMA mídia, o "depois"; tipo e nome), 8 primeiros e
 * "Ver mais projetos" por link; filtros só com mais de um tipo. Testado com 0, 1, 2, 8 e 20 projetos inventados aqui (nada vem do banco).
 */
const h = vi.hoisted(() => ({ cases: [] as Record<string, unknown>[], filters: [] as unknown[] }));
vi.mock("@/modules/portfolio/portfolio.public-repo", () => {
  type C = { kind: { code: string; name: string; maintenance: boolean } };
  const all = () => h.cases as unknown as C[];
  return {
    listPublishedCases: async (limit?: number, filter: { maintenance?: boolean; kind?: string } = {}) => {
      h.filters.push(filter);
      const list = all().filter((c) => (filter.maintenance === undefined || c.kind.maintenance === filter.maintenance) && (filter.kind === undefined || c.kind.code === filter.kind));
      return limit ? list.slice(0, limit) : list;
    },
    publishedCaseCount: async () => all().filter((c) => !c.kind.maintenance).length,
    publishedKindFilters: async () => [...new Map(all().filter((c) => !c.kind.maintenance).map((c) => [c.kind.code, c.kind])).values()]
      .map((k) => ({ ...k, count: all().filter((c) => c.kind.code === k.code).length })),
  };
});
vi.mock("@/modules/seo/seo.service", () => ({ breadcrumbJsonLd: () => ({}), pageMetadata: (x: unknown) => x }));

import PortfolioPage, { generateMetadata } from "@/app/(storefront)/trabalhos/page";

const INSTALL = { code: "installation", name: "Instalação", maintenance: false };
const OTHER = { code: "other", name: "Outro serviço", maintenance: false };
const media = (id: string, video: boolean) => ({ id, src: `/m/${id}`, poster: video ? `/m/${id}?v=capa` : null, video, width: 540, height: 960, alt: `Mídia ${id}`, durationMs: video ? 12000 : null });
const project = (n: number, over: Record<string, unknown> = {}) => ({ id: `id${n}`, slug: `projeto-${n}`, panelType: `Projeto número ${n}`, kind: INSTALL,
  problem: `Necessidade secreta ${n}`, solution: `Solução secreta ${n}`, updatedAt: new Date(), before: media(`antes${n}`, false), after: media(`depois${n}`, true), photos: 1, videos: 1, ...over });
const many = (n: number) => Array.from({ length: n }, (_, i) => project(i + 1));
const render = async (query: Record<string, string> = {}) => renderToStaticMarkup((await PortfolioPage({ searchParams: Promise.resolve(query) })) as React.ReactElement);
const cards = (html: string) => (html.match(/<article/g) ?? []).length;
const moreHref = (html: string) => /<a[^>]*href="([^"]*)"[^>]*>Ver mais projetos</.exec(html)?.[1] ?? /href="([^"]*)"[^<]*>Ver mais projetos</.exec(html)?.[1] ?? null;

beforeEach(() => { h.cases = []; h.filters.length = 0; });

describe("quantidade na tela", () => {
  it.each([[0, 0], [1, 1], [2, 2], [8, 8], [20, 8]])("com %i projetos aparecem %i cartões", async (n, shown) => {
    h.cases = many(n);
    const html = await render();
    expect(cards(html)).toBe(shown);
    expect(html.includes("Ver mais projetos")).toBe(n > 8);
    expect(html.includes("Nenhum projeto publicado ainda.")).toBe(n === 0);
  });
  it("\"Ver mais\" é um link que soma 8 e leva ao primeiro cartão novo; a última página não tem o link", async () => {
    h.cases = many(20);
    const first = await render();
    expect(moreHref(first)).toBe("/trabalhos?pagina=2#projeto-9");
    const second = await render({ pagina: "2" });
    expect(cards(second)).toBe(16);
    expect(second).toContain('id="projeto-9"');
    expect(moreHref(second)).toBe("/trabalhos?pagina=3#projeto-17");
    const third = await render({ pagina: "3" });
    expect(cards(third)).toBe(20);
    expect(third).not.toContain("Ver mais projetos");
  });
  it.each(["0", "-3", "abc", "1.5", "", "99999999999999999999"])("?pagina=%s nunca quebra nem esvazia a lista", async (pagina) => {
    h.cases = many(20);
    const html = await render({ pagina });
    expect([8, 20]).toContain(cards(html));
  });
});

describe("reparo fora de Projetos (R-225)", () => {
  const repair = project(99, { panelType: "Painel consertado", kind: { code: "repair", name: "Reparo", maintenance: true } });
  it("o reparo não aparece, nem pelo filtro do tipo dele", async () => {
    h.cases = [project(1), repair];
    for (const q of [{}, { tipo: "repair" }] as Record<string, string>[]) {
      const html = await render(q);
      expect(html).not.toContain("Painel consertado");
      expect(cards(html)).toBe(1);
    }
  });
  it("só com reparo publicado: aviso de vazio e sem ir ao Google", async () => {
    h.cases = [repair];
    expect(await render()).toContain("Nenhum projeto publicado ainda.");
    expect(await generateMetadata()).toMatchObject({ index: false });
  });
  it("com um projeto, a página vai ao Google e os textos não falam em conserto", async () => {
    h.cases = [project(1)];
    const meta = (await generateMetadata()) as unknown as { index: boolean; title: string; description: string };
    expect(meta.index).toBe(true);
    const html = await render();
    expect(html).toContain("Projetos de LED feitos pela Infinity: veja o que o cliente precisava e o que foi entregue.");
    expect(`${meta.title} ${meta.description}`).not.toMatch(/consert|repar|manuten/i);
  });
});

describe("filtros", () => {
  it("só com mais de um tipo na página (o tipo de reparo não conta)", async () => {
    h.cases = [project(1), project(2, { kind: { code: "repair", name: "Reparo", maintenance: true } })];
    expect(await render()).not.toContain("Filtrar por tipo de serviço");
    h.cases = [project(1), project(2, { kind: OTHER })];
    expect(await render()).toContain("Filtrar por tipo de serviço");
  });
  it("\"Ver mais\" mantém o filtro escolhido", async () => {
    h.cases = [...many(10), project(50, { kind: OTHER })];
    expect(moreHref(await render({ tipo: "installation" }))).toBe("/trabalhos?tipo=installation&amp;pagina=2#projeto-9");
  });
});

describe("cartão compacto", () => {
  it("UMA mídia (o depois), tipo e nome, o cartão inteiro é um link; vídeo vira só a capa (nada baixa sozinho)", async () => {
    h.cases = [project(1)];
    const card = /<article[\s\S]*?<\/article>/.exec(await render())![0];
    expect(card.match(/<img /g)).toHaveLength(1);
    expect(card).toContain("/m/depois1?v=capa");
    expect(card).not.toContain("/m/antes1");
    expect(card).not.toMatch(/<video|<button/);
    expect(card.match(/<a /g)).toHaveLength(1);
    expect(card).toContain('href="/manutencao/trabalhos/projeto-1"');
    expect(card).toContain("Instalação");
    expect(card).toContain("Projeto número 1");
    expect(card).not.toMatch(/secreta/);                       // os textos ficam na página do projeto
    expect(card).toContain("aspect-[4/5]");
  });
  it("foto no depois: usa a foto; sem depois: usa o antes; sem mídia: ilustração, sem link quebrado de imagem", async () => {
    h.cases = [project(1, { after: media("foto", false) })];
    expect(await render()).toContain('src="/m/foto"');
    h.cases = [project(1, { after: null })];
    expect(await render()).toContain('src="/m/antes1"');
    h.cases = [project(1, { after: null, before: null })];
    expect(/<article[\s\S]*?<\/article>/.exec(await render())![0]).not.toContain("<img");
  });
  it("capas da 1ª tela carregam já (4; as 2 primeiras com prioridade); as outras esperam a rolagem", async () => {
    h.cases = many(8);
    const imgs = (await render()).match(/<img [^>]*>/g)!;
    expect(imgs.map((t) => /loading="(\w+)"/.exec(t)![1])).toEqual(["eager", "eager", "eager", "eager", "lazy", "lazy", "lazy", "lazy"]);
    expect(imgs.map((t) => t.includes('fetchPriority="high"'))).toEqual([true, true, false, false, false, false, false, false]);
  });
  it("2 colunas no celular, 3 no tablet, 4 no computador", () => {
    expect(readFileSync("src/app/(storefront)/trabalhos/page.tsx", "utf8")).toContain("grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4");
  });
});

describe("a página do projeto continua com tudo o que saiu do cartão", () => {
  const page = readFileSync("src/app/(storefront)/manutencao/trabalhos/[slug]/page.tsx", "utf8");
  it("mostra os dois textos e todas as mídias de antes e depois", () => {
    expect(page).toContain("[[kt.problem, c.problem], [kt.solution, c.solution]]");
    expect(page).toContain("c.media.filter((m) => m.phase === p).map");
  });
});
