import { describe, expect, it } from "vitest";
import { activeFilterCount, catalogHref, effectiveSort, isFilteredListing, parseCatalogQuery, MAX_PAGE, MAX_QUERY_LENGTH } from "../catalog.query";

const ATTRS = ["pitch", "ambiente", "q"]; // "q" é reservado: nunca vira atributo

describe("catálogo — estado da URL", () => {
  it("lê parâmetros válidos", () => {
    const s = parseCatalogQuery({ q: "  PCB   P3.9 ", marca: "novastar", pitch: "3.9", disp: "1", sort: "name", page: "2" }, ATTRS);
    expect(s).toEqual({ q: "PCB P3.9", brandSlug: "novastar", attributes: { pitch: "3.9" }, onlyAvailable: true, sort: "name", page: 2 });
  });
  it("ignora o que está fora da allowlist ou é inválido (padrão seguro)", () => {
    const s = parseCatalogQuery({ sort: "DROP", page: "-1", marca: "<script>alert(1)</script>", foo: "bar", tensao: "5", disp: "true", q: "" }, ATTRS);
    expect(s).toEqual({ q: undefined, brandSlug: undefined, attributes: {}, onlyAvailable: false, sort: undefined, page: 1 });
  });
  it("limita tamanho da busca e da página; remove caracteres de controle", () => {
    expect(parseCatalogQuery({ q: "a".repeat(500) }).q).toHaveLength(MAX_QUERY_LENGTH);
    expect(parseCatalogQuery({ page: "999999" }).page).toBe(MAX_PAGE);
    expect(parseCatalogQuery({ q: "pcb\u0000\u0007p3.9" }).q).toBe("pcb p3.9");
    expect(parseCatalogQuery({ page: "abc" }).page).toBe(1);
  });
  it("parâmetro repetido: vale o primeiro", () => {
    expect(parseCatalogQuery({ q: ["MRV208", "outro"] }).q).toBe("MRV208");
  });
  it("ordenação efetiva: relevância só com busca; sem busca, destaques", () => {
    expect(effectiveSort(parseCatalogQuery({ q: "x" }))).toBe("relevance");
    expect(effectiveSort(parseCatalogQuery({}))).toBe("featured");
    expect(effectiveSort(parseCatalogQuery({ sort: "relevance" }))).toBe("featured");
  });
});

describe("catálogo — links (estado preservado, filtro removível)", () => {
  const s = parseCatalogQuery({ q: "p3.9", marca: "novastar", pitch: "3.9", disp: "1", page: "3" }, ATTRS);
  it("URL canônica em ordem fixa, preservando o estado", () => {
    expect(catalogHref("/c", s)).toBe("/c?q=p3.9&marca=novastar&pitch=3.9&disp=1&page=3");
  });
  it("remover um filtro mantém os outros e volta à página 1", () => {
    expect(catalogHref("/c", s, { brandSlug: null })).toBe("/c?q=p3.9&pitch=3.9&disp=1");
    expect(catalogHref("/c", s, { attributes: { pitch: null } })).toBe("/c?q=p3.9&marca=novastar&disp=1");
  });
  it("limpar filtros mantém a busca", () => {
    expect(catalogHref("/c", s, { clearFilters: true })).toBe("/c?q=p3.9");
  });
  it("trocar de página mantém filtros; padrão não vai para a URL", () => {
    expect(catalogHref("/c", s, { page: 1 })).toBe("/c?q=p3.9&marca=novastar&pitch=3.9&disp=1");
    expect(catalogHref("/c", parseCatalogQuery({}), { sort: "featured" })).toBe("/c");
    expect(catalogHref("/c", parseCatalogQuery({}), { sort: "name" })).toBe("/c?sort=name");
  });
  it("valores com caracteres especiais são codificados", () => {
    expect(catalogHref("/buscar", parseCatalogQuery({}), { q: "fonte 5V & cabo" })).toBe("/buscar?q=fonte+5V+%26+cabo");
  });
  it("contagem de filtros e listagem filtrada (para noindex)", () => {
    expect(activeFilterCount(s)).toBe(3);
    expect(isFilteredListing(parseCatalogQuery({}))).toBe(false);
    expect(isFilteredListing(parseCatalogQuery({ page: "2" }))).toBe(true);
  });
});
