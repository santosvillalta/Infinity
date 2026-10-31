/**
 * Arquiteto 13-d — M-1 da revisão do #170 e B-4 da revisão do #169, escrito ANTES da mudança.
 *  - M-1: a prévia de impacto da tela de promoções tinha a SUA cópia da regra "a promoção vale para este produto?". O R-157 nasceu de a
 *    prévia e o preço cobrado seguirem textos diferentes; agora a prévia usa `promotionApplies`, a mesma do carrinho e da vitrine.
 *    A tabela abaixo prova que a troca não muda nenhuma resposta (a cópia antiga já dava o mesmo resultado).
 *  - B-4 do #169: o painel de Preços não pede mais o preço oferta por oferta.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { promotionApplies } from "@/modules/pricing/pricing.service";

/** A cópia que existia em promotions.service.ts (prévia de impacto), para provar a equivalência. */
const copiaAntiga = (o: { scope: string; categoryId: string | null; items: { productId: string }[] }, pid: string, cat: string | null | undefined) =>
  o.scope === "all" || (o.scope === "category" && o.categoryId === cat) || (o.scope === "products" && o.items.some((x) => x.productId === pid));

describe("Arq13-d — a prévia de promoções usa a regra única (M-1 do #170)", () => {
  it("mesma resposta da cópia antiga em todos os casos (escopo × categoria do produto × lista)", () => {
    const P = "p1"; const C = "c1"; const outra = "c2";
    const promos = [
      { scope: "all", categoryId: null, items: [] }, { scope: "category", categoryId: C, items: [] }, { scope: "category", categoryId: outra, items: [] },
      { scope: "products", categoryId: null, items: [{ productId: P }] }, { scope: "products", categoryId: null, items: [{ productId: "p2" }] },
      { scope: "desconhecido", categoryId: null, items: [] },
    ];
    for (const promo of promos) for (const cat of [C, outra, null]) {
      expect(promotionApplies(promo, { id: P, categoryId: cat }), `${promo.scope}/${promo.categoryId}/${cat}`).toBe(copiaAntiga(promo, P, cat));
    }
  });
  it("promotions.service não tem mais regra de escopo própria: chama promotionApplies", () => {
    const src = readFileSync("src/modules/promotions/promotions.service.ts", "utf8");
    expect(src).toContain("promotionApplies(");
    expect(src).not.toMatch(/o\.scope === "all" \|\| \(o\.scope === "category"/);
  });
});

describe("Arq13-d — painel de Preços pede o preço em lote (B-4 do #169)", () => {
  it("a página usa publicOfferPriceMany, não publicOfferPrice por oferta", () => {
    const src = readFileSync("src/app/(admin)/admin/precos/page.tsx", "utf8");
    expect(src).toContain("publicOfferPriceMany(");
    expect(src).not.toMatch(/offers\.map\(async \(o\) => \(\{ o, price: await publicOfferPrice/);
  });
});
