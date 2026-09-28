import { describe, expect, it } from "vitest";
import { parseCatalogQuery } from "@/modules/catalog/catalog.query";
import type { CatalogFacets } from "@/modules/catalog/catalog.service";
import { activeChips, categoryNav, emptyKind, formatAttributeValue, showDemo, sortOptions } from "../catalog-view-model";
import { ProductArt } from "../../product-tile";
import { tileFromCard } from "../../tile-model";

const facets: CatalogFacets = {
  categories: [{ name: "Placas receptoras", slug: "placas-receptoras", count: 2 }, { name: "Fontes", slug: "fontes", count: 0 }],
  brands: [{ name: "Novastar", slug: "novastar", count: 1 }],
  attributes: [{ slug: "pitch", name: "Pitch", unit: "mm", values: [{ value: "3.9", count: 1 }] }],
  hasPrices: false,
};

describe("catálogo — ordenação oferecida", () => {
  it("sem preço público, 'menor/maior preço' não aparece; relevância só com busca", () => {
    const semBusca = sortOptions("/c", parseCatalogQuery({}), false).options.map((o) => o.value);
    expect(semBusca).toEqual(["featured", "newest", "name"]);
    const comBusca = sortOptions("/buscar", parseCatalogQuery({ q: "x" }), true).options.map((o) => o.value);
    expect(comBusca).toEqual(["relevance", "featured", "newest", "name", "price_asc", "price_desc"]);
  });
});

describe("catálogo — filtros ativos", () => {
  it("cada chip remove só o próprio filtro; busca removida na /buscar volta ao catálogo", () => {
    const s = parseCatalogQuery({ q: "rcv", marca: "novastar", pitch: "3.9", disp: "1" }, ["pitch"]);
    const chips = activeChips("/buscar", s, facets, "search");
    expect(chips.map((c) => c.label)).toEqual(["Busca: “rcv”", "Marca: Novastar", "Pitch: 3,9 mm", "Só disponíveis"]);
    expect(chips[0].href).toBe("/c?marca=novastar&pitch=3.9&disp=1");
    expect(chips[1].href).toBe("/buscar?q=rcv&pitch=3.9&disp=1");
  });
  it("número em pt-BR com unidade", () => {
    expect(formatAttributeValue("3.9", "mm")).toBe("3,9 mm");
    expect(formatAttributeValue("Outdoor", null)).toBe("Outdoor");
  });
});

describe("catálogo — categorias", () => {
  it("só categorias com produto; trocar de categoria mantém busca e descarta marca/atributo", () => {
    const s = parseCatalogQuery({ q: "rcv", marca: "novastar", pitch: "3.9" }, ["pitch"]);
    const nav = categoryNav(s, facets, "placas-receptoras", false);
    expect(nav.items.map((i) => i.slug)).toEqual(["placas-receptoras"]);
    expect(nav.items[0]).toMatchObject({ current: true, count: 2, href: "/c/placas-receptoras?q=rcv" });
    expect(nav.all).toEqual({ href: "/c?q=rcv", current: false });
  });
  it("nenhuma com produto: prévia só em desenvolvimento", () => {
    const vazias = { ...facets, categories: facets.categories.map((c) => ({ ...c, count: 0 })) };
    expect(categoryNav(parseCatalogQuery({}), vazias, null, true).preview).toBe(true);
    expect(categoryNav(parseCatalogQuery({}), vazias, null, false).items).toEqual([]);
  });
});

describe("catálogo — estados vazios e demonstração", () => {
  it("escolhe a mensagem certa", () => {
    expect(emptyKind("search", parseCatalogQuery({}), 0, 0)).toBe("prompt");
    expect(emptyKind("search", parseCatalogQuery({ q: "x" }), 0, 0)).toBe("search");
    expect(emptyKind("catalog", parseCatalogQuery({ disp: "1" }), 0, 0)).toBe("filters");
    expect(emptyKind("category", parseCatalogQuery({}), 0, 0)).toBe("category");
    expect(emptyKind("catalog", parseCatalogQuery({ page: "9" }), 5, 0)).toBe("page");
    expect(emptyKind("catalog", parseCatalogQuery({}), 5, 5)).toBeNull();
  });
  it("exemplos só no catálogo limpo, vazio, em desenvolvimento — nunca com busca/filtro, nunca em produção", () => {
    expect(showDemo("catalog", parseCatalogQuery({}), 0, true)).toBe(true);
    expect(showDemo("catalog", parseCatalogQuery({}), 0, false)).toBe(false);
    expect(showDemo("catalog", parseCatalogQuery({ q: "x" }), 0, true)).toBe(false);
    expect(showDemo("catalog", parseCatalogQuery({ disp: "1" }), 0, true)).toBe(false);
    expect(showDemo("category", parseCatalogQuery({}), 0, true)).toBe(false);
    expect(showDemo("catalog", parseCatalogQuery({}), 3, true)).toBe(false);
  });
});

describe("catálogo — card sem imagem", () => {
  it("sem foto: usa ilustração do tipo de peça (não finge fotografia) e mantém o link", () => {
    const t = tileFromCard({ id: "1", sku: "RCV", name: "Receptora", slug: "rcv", imageUrl: null, imageAlt: null, categoryName: "Placas receptoras", brandName: null,
      fromPriceCents: null, fromRegularCents: null, onSale: false, availability: "quote_only", purchasable: false, quoteOnly: true });
    expect(t).toMatchObject({ imageUrl: null, art: "card", href: "/p/rcv", priceCents: null, availabilityLabel: "Sob consulta" });
    expect(typeof ProductArt).toBe("function");
  });
});
