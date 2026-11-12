import { describe, expect, it } from "vitest";
import { artForCategory, homeCategoryView, pickSection, portfolioCaseView, tileFromCard } from "../home-content";
import type { PublicCard } from "@/modules/catalog/catalog.service";

const card = (over: Partial<PublicCard> = {}): PublicCard => ({
  id: "p1", sku: "PIX-P39-OUT", name: "Pixel P3.9", slug: "pixel-p39", imageUrl: null, imageAlt: null, categoryName: "Pixels / Lâmpadas LED", brandName: null,
  fromPriceCents: 4975, fromRegularCents: 4975, onSale: false, availability: "in_stock", purchasable: true, quoteOnly: false, ...over,
});

describe("Home — dado real sempre vence a demonstração", () => {
  it("usa o real quando existe, mesmo com demonstração habilitada", () => {
    expect(pickSection(["real"], ["demo"], true)).toEqual({ items: ["real"], demo: false });
  });
  it("usa a demonstração só quando o real está vazio E ela está habilitada", () => {
    expect(pickSection([], ["demo"], true)).toEqual({ items: ["demo"], demo: true });
  });
  it("em produção (demonstração desligada) seção vazia não aparece", () => {
    expect(pickSection([], ["demo"], false)).toBeNull();
  });
});

describe("Home — categorias", () => {
  const cats = [{ name: "Pixels", slug: "pixels-lampadas", hasProducts: false }, { name: "Fontes", slug: "fontes", hasProducts: true }];
  it("com produto publicado, mostra só as categorias que têm produto", () => {
    expect(homeCategoryView(cats, true)).toEqual({ items: [{ ...cats[1], href: "/c/fontes" }], preview: false });
  });
  it("sem produto nenhum: prévia em desenvolvimento, nada em produção", () => {
    const empty = cats.map((c) => ({ ...c, hasProducts: false }));
    expect(homeCategoryView(empty, true)?.preview).toBe(true);
    expect(homeCategoryView(empty, false)).toBeNull();
  });
});

describe("Home — card real → tile", () => {
  it("leva ao produto, mantém preço resolvido no servidor e mostra disponibilidade em faixa", () => {
    const t = tileFromCard(card());
    expect(t).toMatchObject({ href: "/p/pixel-p39", priceCents: 4975, availabilityLabel: "Disponível", purchasable: true, art: "pixel" });
    expect(t.demo).toBeFalsy();
  });
  it("não inventa descrição nem aplicação", () => {
    const t = tileFromCard(card());
    expect(t.summary).toBeNull();
    expect(t.application).toBeNull();
  });
  it("não carrega SKU nem campos internos para a exibição", () => {
    expect(JSON.stringify(tileFromCard(card()))).not.toContain("PIX-P39-OUT");
  });
  it("escolhe a ilustração pelo tipo de categoria", () => {
    expect(artForCategory("Placas receptoras")).toBe("card");
    expect(artForCategory("Receiver Card")).toBe("card");   // nome da categoria na loja (dono, 10/11)
    expect(artForCategory("Receiving cards")).toBe("card");
    expect(artForCategory("Fontes")).toBe("psu");
    expect(artForCategory(null)).toBe("module");
  });
});

describe("Trabalhos publicados → card", () => {
  const m = (video = false) => ({ src: "/manutencao/trabalhos/midia/x", poster: video ? "/manutencao/trabalhos/midia/x?v=capa" : null, video, alt: "a", width: 4, height: 3, durationMs: video ? 12_000 : null });
  const base = { id: "c1", slug: "painel-p10-abc123", panelType: "Painel P10", problem: "p", solution: "s", kind: { code: "repair", name: "Reparo", maintenance: true } };
  it("leva à página do trabalho e conta o que existe além das duas capas", () => {
    const v = portfolioCaseView({ ...base, before: m(), after: m(true), photos: 4, videos: 2 });
    expect(v).toMatchObject({ key: "c1", href: "/manutencao/trabalhos/painel-p10-abc123", kind: { code: "repair", name: "Reparo", maintenance: true }, more: "+3 fotos · 1 vídeo" });
    expect(portfolioCaseView({ ...base, before: m(), after: m(), photos: 2, videos: 0 }).more).toBeNull();
    expect(portfolioCaseView({ ...base, before: m(), after: m(), photos: 3, videos: 1 }).more).toBe("+1 foto · 1 vídeo");
    expect(portfolioCaseView({ ...base, before: m(), after: m(), photos: 2, videos: 2 }).more).toBe("+2 vídeos");
    expect(portfolioCaseView({ ...base, before: m(), after: m(), photos: 2, videos: 0 }).demo).toBeUndefined();
  });
});
