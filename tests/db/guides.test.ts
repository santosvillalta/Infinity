/**
 * Guias para o Google (docs/03-funcionalidades/GUIAS.md) no banco de verdade: os 3 rascunhos da migration, o que a loja enxerga, e o ensaio
 * ida, volta e ida do rollback num banco DESCARTÁVEL criado só para este teste (nome termina em `_test`; removido no fim).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { categoryGuideLines, footerGuideLabel, getPublishedGuide, listPublishedGuides, resolveOldGuideSlug } from "@/modules/guides/guides.public-repo";
import { publishProblems } from "@/modules/guides/guides.model";
import * as Seo from "@/modules/seo/seo.service";
import { GUIDE_IDS } from "@config/guides";

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };
const base = new URL(process.env.DATABASE_URL!);
const tmpName = `${base.pathname.slice(1)}_guidesrb${process.pid}_test`;
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpUrl = Object.assign(new URL(base.href), { pathname: `/${tmpName}` }).href;
const DOWN = readFileSync(path.resolve("docs/rollback/20261222140000_guides.down.sql"), "utf8");
const deploy = () => execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  { env: { ...process.env, DATABASE_URL: tmpUrl }, stdio: "pipe", encoding: "utf8" });

describe("rollback: ida, volta e ida", () => {
  let c: PgClient;
  const rows = async (sql: string) => (await c.query(sql)).rows;
  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect(); await admin.query(`CREATE DATABASE "${tmpName}"`); await admin.end();
    deploy();
    c = new pg.Client({ connectionString: tmpUrl }); await c.connect();
  }, 240_000);
  afterAll(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect(); await admin.query(`DROP DATABASE IF EXISTS "${tmpName}" WITH (FORCE)`); await admin.end();
  });

  it("a migration deixa 3 rascunhos, nada publicado; a volta apaga só as tabelas; a segunda ida grava de novo e liga a peça que existe", async () => {
    expect(await rows(`SELECT "slug", "status", "published" FROM "guides" ORDER BY "sort_order"`)).toEqual([
      { slug: "faixa-apagada-painel-de-led", status: "draft", published: null },
      { slug: "qual-ci-o-modulo-usa", status: "draft", published: null },
      { slug: "diferenca-p2-5-p3-9-p4", status: "draft", published: null },
    ]);
    const products = await rows(`SELECT count(*)::int AS n FROM "products"`);
    await c.query(DOWN);
    expect(await rows(`SELECT to_regclass('guides') AS g, to_regclass('guide_old_slugs') AS o`)).toEqual([{ g: null, o: null }]);
    expect(await rows(`SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261222140000_guides'`)).toEqual([]);
    expect(await rows(`SELECT count(*)::int AS n FROM "products"`)).toEqual(products);

    await c.query(`INSERT INTO "categories" ("id", "name", "slug", "updated_at") VALUES ('00000000-0000-4000-8000-00000000f0e5', 'Fontes', 'fontes', now())`);
    deploy();
    expect((await rows(`SELECT count(*)::int AS n FROM "guides" WHERE "status" = 'draft'`))[0].n).toBe(3);
    const draft = JSON.stringify((await rows(`SELECT "draft" FROM "guides" WHERE "slug" = 'faixa-apagada-painel-de-led'`))[0].draft);
    expect(draft).toContain("00000000-0000-4000-8000-00000000f0e5");
    expect(draft).not.toContain("@@");
    // o banco recusa "publicado" sem texto publicado
    await expect(c.query(`UPDATE "guides" SET "status" = 'published'`)).rejects.toThrow(/guides_published_complete/);
  }, 240_000);
});

describe("o que a loja enxerga", () => {
  let product = ""; let category = ""; let supplies = { id: "", slug: "" };
  const doc = (slug: string) => ({
    kind: "peca", crumb: "Qual CI", title: "Qual CI o módulo usa", cardTitle: "Qual CI o módulo usa", cardSummary: "resumo", seoTitle: "Qual CI", seoDescription: "desc", slug,
    answer: "a", checks: [{ id: "P7", question: "Pode?", done: true }],
    blocks: [{ type: "links", title: "Peças", items: [{ label: "Pixel", target: { type: "product", id: product } }, { label: "Fontes", target: { type: "category", id: category } }] }],
  });
  const urls = async () => (await Seo.buildSitemap()).map((e) => e.url.replace(/^https?:\/\/[^/]+/, ""));
  const links = async () => ((await getPublishedGuide("qual-ci"))!.doc.blocks[0] as { items: { href: string }[] }).items.map((i) => i.href);

  beforeAll(async () => {
    process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
    await truncateAll(); await runSeed();
    const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    product = p.id;
    await db.product.update({ where: { id: p.id }, data: { status: "active" } });
    category = (await db.category.findUniqueOrThrow({ where: { slug: "fontes" } })).id;
    supplies = await db.category.findUniqueOrThrow({ where: { slug: "insumos-manutencao" }, select: { id: true, slug: true } });
    await db.guide.create({ data: { id: GUIDE_IDS.ci, slug: "qual-ci", draft: doc("qual-ci") } });
  }, 240_000);
  afterAll(async () => { await truncateAll(); });
  // loja ABERTA aos buscadores (como em seo.test.ts): com ela fechada o sitemap é vazio
  const original = { url: env.NEXT_PUBLIC_SITE_URL, indexing: env.SEARCH_INDEXING };
  beforeEach(() => { env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.com.br"; env.SEARCH_INDEXING = "on"; });
  afterEach(() => { env.NEXT_PUBLIC_SITE_URL = original.url; env.SEARCH_INDEXING = original.indexing; });

  it("rascunho: não aparece na loja, no rodapé, na categoria nem no sitemap, mesmo com texto em `published`", async () => {
    await db.guide.update({ where: { id: GUIDE_IDS.ci }, data: { published: doc("qual-ci"), publishedAt: new Date() } });
    for (const status of ["draft", "archived"]) {
      await db.guide.update({ where: { id: GUIDE_IDS.ci }, data: { status } });
      expect(await listPublishedGuides()).toEqual([]);
      expect(await getPublishedGuide("qual-ci")).toBeNull();
      expect(await footerGuideLabel()).toBeNull();
      expect(await categoryGuideLines(supplies)).toEqual([]);
      expect((await urls()).filter((u) => u.startsWith("/guias"))).toEqual([]);
    }
  });

  it("publicado: aparece com os links; produto desativado depois some do guia; endereço antigo leva ao novo", async () => {
    await db.guide.update({ where: { id: GUIDE_IDS.ci }, data: { status: "published" } });
    expect(await footerGuideLabel()).toBe("Guias");
    expect(await links()).toEqual(["/p/pixel-led-p3-9-outdoor", "/c/fontes"]);
    expect(await categoryGuideLines(supplies)).toEqual([{ lead: "Em dúvida sobre qual CI comprar?", link: "Veja o guia: qual CI o módulo usa", href: "/guias/qual-ci" }]);
    expect((await urls()).filter((u) => u.startsWith("/guias"))).toEqual(["/guias", "/guias/qual-ci"]);
    await db.product.update({ where: { id: product }, data: { status: "inactive" } });
    expect(await links()).toEqual(["/c/fontes"]);
    await db.guideOldSlug.create({ data: { oldSlug: "nome-antigo", guideId: GUIDE_IDS.ci } });
    expect(await resolveOldGuideSlug("nome-antigo")).toBe("qual-ci");
    await db.guide.update({ where: { id: GUIDE_IDS.ci }, data: { status: "draft" } });
    expect(await resolveOldGuideSlug("nome-antigo")).toBeNull();
  });

  it("JSON estragado no banco: o guia some e nada quebra", async () => {
    await db.guide.update({ where: { id: GUIDE_IDS.ci }, data: { status: "published", published: { lixo: true } } });
    expect(await listPublishedGuides()).toEqual([]);
    expect(await getPublishedGuide("qual-ci")).toBeNull();
    expect(publishProblems({ lixo: true }).length).toBeGreaterThan(0);
  });
});
