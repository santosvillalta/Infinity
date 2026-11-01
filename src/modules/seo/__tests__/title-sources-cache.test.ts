import { beforeEach, describe, expect, it, vi } from "vitest";

/** M4 da revisão do #194: a lista de títulos publicados não é relida a cada página — vale 60 s, e erro de leitura nunca fica guardado. */
const h = vi.hoisted(() => ({ calls: 0, fail: false, rows: [{ slug: "a", sku: "A-1", name: "Produto A", seoTitle: null, brand: null }] as unknown[] }));
vi.mock("@/lib/db", () => ({ db: { product: { findMany: async () => {
  h.calls += 1;
  if (h.fail) throw new Error("banco fora");
  return h.rows;
} } } }));
vi.mock("@/modules/products/products.public-repo", () => ({ publicWhere: { status: "active", deletedAt: null } }));
vi.mock("@/modules/portfolio/portfolio.public-repo", () => ({ publishedCasesForSitemap: async () => [] }));

import { publishedProductTitleSources, resetTitleSourcesCache, TITLE_SOURCES_TTL_MS } from "../seo.public-repo";

beforeEach(() => { resetTitleSourcesCache(); h.calls = 0; h.fail = false; });

describe("lista de títulos dos produtos publicados (cache curto)", () => {
  it("várias páginas seguidas leem o banco UMA vez dentro de 60 s", async () => {
    const t0 = 1_000_000;
    const a = await publishedProductTitleSources(t0);
    const b = await publishedProductTitleSources(t0 + 1_000);
    const c = await publishedProductTitleSources(t0 + TITLE_SOURCES_TTL_MS - 1);
    expect(h.calls).toBe(1);
    expect(b).toBe(a); expect(c).toBe(a);
  });
  it("passados 60 s, lê de novo e enxerga a mudança (produto novo/renomeado)", async () => {
    const t0 = 1_000_000;
    await publishedProductTitleSources(t0);
    h.rows = [{ slug: "a", sku: "A-1", name: "Produto A renomeado", seoTitle: null, brand: null }];
    const depois = await publishedProductTitleSources(t0 + TITLE_SOURCES_TTL_MS);
    expect(h.calls).toBe(2);
    expect(depois).toEqual(h.rows);
  });
  it("erro do banco não é guardado: a próxima chamada tenta de novo", async () => {
    h.fail = true;
    await expect(publishedProductTitleSources(1)).rejects.toThrow("banco fora");
    h.fail = false;
    await expect(publishedProductTitleSources(2)).resolves.toBeTruthy();
    expect(h.calls).toBe(2);
  });
  it("resetTitleSourcesCache esquece a lista guardada", async () => {
    await publishedProductTitleSources(1);
    resetTitleSourcesCache();
    await publishedProductTitleSources(2);
    expect(h.calls).toBe(2);
  });
});
