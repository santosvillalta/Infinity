import { describe, expect, it } from "vitest";
import { couponsConfig } from "@config/coupons";
import { percentOf } from "@/lib/money";
import { DEFAULT_LOGO_OPTIONS, DEFAULT_POSITIONS, PARTNER_POSITIONS } from "../partner-display";
import { lookFormValues, partnerLook } from "../partner-look";
import { PREVIEW_PRODUCTS, partnerPreview, typedPercent, type PreviewInput } from "../partner-preview";
import { TOPO_WITHOUT_PRICES } from "../partner-text";

const NO_TEXTS = Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, null])) as Record<(typeof PARTNER_POSITIONS)[number], null>;
const form = () => lookFormValues({ texts: NO_TEXTS, color: null, logoOptions: DEFAULT_LOGO_OPTIONS });
const input = (o: Partial<PreviewInput> = {}): PreviewInput => ({ name: "RGBTech", percent: "10", cookieDays: "7", positions: DEFAULT_POSITIONS, look: form(), logo: null, ...o });
const NOW = new Date("2026-12-21T15:00:00Z");

describe("prévia do editor do parceiro (Arq 49, LINK_PARCEIRO.md §19)", () => {
  it("sem mudança nenhuma, a aparência é a MESMA que a loja monta", () => {
    expect(partnerPreview(input(), 10, NOW).look).toEqual(partnerLook({ texts: NO_TEXTS, color: null, logo: null, logoOptions: DEFAULT_LOGO_OPTIONS, positions: DEFAULT_POSITIONS }, "28/12"));
  });
  it("carrinho: o desconto é o do motor sobre o total, e as linhas somam o total", () => {
    for (const percent of [1, 7, 10, 13, couponsConfig.maxPercent]) {
      const { cart } = partnerPreview(input({ percent: String(percent) }), 10, NOW);
      const total = PREVIEW_PRODUCTS.reduce((s, p) => s + p.priceCents, 0);
      expect(cart.discountCents).toBe(percentOf(total, percent));
      expect(cart.deals.reduce((s, d) => s + (d?.finalCents ?? 0), 0)).toBe(cart.totalCents);
    }
  });
  it("% que o servidor recusaria: usa o último válido e avisa", () => {
    for (const bad of ["", "0", "abc", "10,5", "-3", String(couponsConfig.maxPercent + 1)]) {
      expect(typedPercent(bad), bad).toBeNull();
      expect(partnerPreview(input({ percent: bad }), 12, NOW), bad).toMatchObject({ percent: 12, percentInvalid: true });
    }
  });
  it("texto com erro (HTML, variável de outra posição) nunca chega à prévia: vale o padrão", () => {
    const look = form(); look.texts.topo = "<b>oi</b>"; look.texts.produto = "Só {parceiro}!";
    const m = partnerPreview(input({ look }), 10, NOW);
    expect(m.look.texts.topo).toBe(partnerPreview(input(), 10, NOW).look.texts.topo);
    expect(m.look.texts.produto).toBe("Só {parceiro}!");
  });
  it("cor livre ilegível aparece (para ele ver), e a incompleta não quebra", () => {
    expect(partnerPreview(input({ look: { ...form(), color: "livre", colorBg: "#777777", colorFg: "claro" } }), 10, NOW).look.color?.bg.toLowerCase()).toBe("#777777");
    expect(partnerPreview(input({ look: { ...form(), color: "livre", colorBg: "#77" } }), 10, NOW).look.color).toBeNull();
  });
  it("logo ainda não enviada (blob:) entra sem versão leve; posições desligadas mudam a frase da faixa como na loja", () => {
    expect(partnerPreview(input({ logo: { url: "blob:http://localhost/x" } }), 10, NOW).look.logo).toEqual({ src: "blob:http://localhost/x", srcSet: null, plate: "escura" });
    const m = partnerPreview(input({ positions: { ...DEFAULT_POSITIONS, produto: false, carrinho: false } }), 10, NOW);
    expect(m.look.texts.topo).toBe(TOPO_WITHOUT_PRICES); expect(m.cart.deals).toEqual([null, null]);
  });
  it("produtos da prévia são identificados como exemplo", () => { for (const p of PREVIEW_PRODUCTS) expect(p.name).toMatch(/exemplo/i); });
});
