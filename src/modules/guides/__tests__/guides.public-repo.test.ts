import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  guide: { findMany: vi.fn(), findFirst: vi.fn() }, guideOldSlug: { findUnique: vi.fn() },
  category: { findMany: vi.fn() }, product: { findMany: vi.fn() }, setting: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ whatsappUrl: "https://wa.me/5511000000000" }) }));

import { categoryGuideLines, footerGuideLabel, getPublishedGuide, guidesForSitemap, listPublishedGuides, maintenanceGuides, resolveOldGuideSlug } from "../guides.public-repo";

const ID = "00000000-0000-4000-8000-0000000000a2";
const doc = (over: object = {}) => ({
  kind: "peca", crumb: "Qual CI", title: "Qual CI o módulo usa", cardTitle: "Qual CI", cardSummary: "resumo", seoTitle: "t", seoDescription: "d",
  slug: "endereco-do-rascunho", answer: "a", checks: [],
  blocks: [{ type: "links", title: "Peças", items: [
    { label: "Fontes", target: { type: "category", id: "c1" } }, { label: "Sumiu", target: { type: "category", id: "c2" } },
    { label: "CI", target: { type: "product", id: "p1" } }, { label: "Desativado", target: { type: "product", id: "p2" } },
    { label: "Sem destino", target: { type: "product", id: "" } }, { label: "Foto", target: { type: "whatsapp" } },
  ] }],
  ...over,
});
const row = (over: object = {}) => ({ id: ID, slug: "qual-ci-o-modulo-usa", published: doc(), publishedAt: new Date("2026-12-23T12:00:00Z"), ...over });

beforeEach(() => {
  vi.resetAllMocks();
  db.guide.findMany.mockResolvedValue([row()]);
  db.guide.findFirst.mockResolvedValue(row());
  db.category.findMany.mockResolvedValue([{ id: "c1", slug: "fontes" }]);
  db.product.findMany.mockResolvedValue([{ id: "p1", slug: "ci-x" }]);
  db.setting.findUnique.mockResolvedValue(null);
});

describe("guias: leitura pública", () => {
  it("toda leitura de guia exige situação publicado", async () => {
    await listPublishedGuides(); await getPublishedGuide("qual-ci-o-modulo-usa"); await guidesForSitemap();
    for (const call of [...db.guide.findMany.mock.calls, ...db.guide.findFirst.mock.calls]) expect(call[0].where).toMatchObject({ status: "published" });
    expect(db.guide.findMany.mock.calls[0][0].select).not.toHaveProperty("draft");
  });

  it("produto, categoria ou destino fora do ar: o link some; o resto fica", async () => {
    const g = await getPublishedGuide("qual-ci-o-modulo-usa");
    const items = (g!.doc.blocks[0] as { items: { label: string; href: string }[] }).items;
    expect(items.map((i) => [i.label, i.href])).toEqual([["Fontes", "/c/fontes"], ["CI", "/p/ci-x"], ["Foto", "https://wa.me/5511000000000"]]);
    expect(db.product.findMany.mock.calls[0][0].where).toMatchObject({ status: "active", deletedAt: null });
    expect(db.category.findMany.mock.calls[0][0].where).toMatchObject({ isActive: true, deletedAt: null });
  });

  it("o endereço é o da coluna (no ar), não o do JSON", async () => {
    expect((await listPublishedGuides())[0].slug).toBe("qual-ci-o-modulo-usa");
  });

  it("endereço inventado não consulta o banco; publicado estragado some de tudo", async () => {
    expect(await getPublishedGuide("../x")).toBeNull();
    expect(db.guide.findFirst).not.toHaveBeenCalled();
    db.guide.findFirst.mockResolvedValue(row({ published: { lixo: 1 } }));
    db.guide.findMany.mockResolvedValue([row({ published: { lixo: 1 } })]);
    expect(await getPublishedGuide("qual-ci-o-modulo-usa")).toBeNull();
    expect(await listPublishedGuides()).toEqual([]);
    expect(await footerGuideLabel()).toBeNull();
  });

  it("banco fora do ar: rodapé, Manutenção, categoria e sitemap abrem sem os guias; a página do guia dá erro (nunca 404 falso)", async () => {
    db.guide.findMany.mockRejectedValue(new Error("fora"));
    db.guide.findFirst.mockRejectedValue(new Error("fora"));
    expect(await footerGuideLabel()).toBeNull();
    expect(await maintenanceGuides()).toBeNull();
    expect(await categoryGuideLines({ id: "c1", slug: "fontes" })).toEqual([]);
    expect(await guidesForSitemap()).toEqual([]);
    await expect(getPublishedGuide("qual-ci-o-modulo-usa")).rejects.toThrow("fora");
    await expect(listPublishedGuides()).rejects.toThrow("fora");
  });

  it("linha da categoria só quando o guia dela está no ar, por endereço ou identificador da categoria", async () => {
    expect((await categoryGuideLines({ id: "x", slug: "insumos-manutencao" }))[0]).toMatchObject({ href: "/guias/qual-ci-o-modulo-usa" });
    expect(await categoryGuideLines({ id: "x", slug: "cabos" })).toEqual([]);
    expect(await categoryGuideLines({ id: "x", slug: "fontes" })).toEqual([]);   // o guia da faixa não está publicado aqui
  });

  it("sem guia publicado: sem rodapé, sem bloco na Manutenção e fora do sitemap", async () => {
    db.guide.findMany.mockResolvedValue([]);
    expect([await footerGuideLabel(), await maintenanceGuides(), await guidesForSitemap()]).toEqual([null, null, []]);
  });

  it("endereço antigo leva ao atual só se o guia estiver no ar", async () => {
    db.guideOldSlug.findUnique.mockResolvedValue({ guide: { status: "published", slug: "novo", published: doc() } });
    expect(await resolveOldGuideSlug("velho")).toBe("novo");
    db.guideOldSlug.findUnique.mockResolvedValue({ guide: { status: "draft", slug: "novo", published: doc() } });
    expect(await resolveOldGuideSlug("velho")).toBeNull();
    db.guideOldSlug.findUnique.mockResolvedValue({ guide: { status: "published", slug: "novo", published: { lixo: 1 } } });
    expect(await resolveOldGuideSlug("velho")).toBeNull();
    db.guideOldSlug.findUnique.mockResolvedValue(null);
    expect(await resolveOldGuideSlug("velho")).toBeNull();
    expect(await resolveOldGuideSlug("A B")).toBeNull();
  });
});
