import { describe, expect, it } from "vitest";
import { availableText, deliveryPromise, etaLabel, formatZipInput, MAX_QUANTITY, perUnitLabel, physicalUnits, quantityNoun, savingsPercent, shippingPriceLabel, snapQuantity, stepQuantity, stockLabel } from "../purchase-model";

describe("página de produto — quantidade (ajuda; o servidor é a autoridade)", () => {
  it("ajusta ao mínimo e ao passo", () => {
    expect(snapQuantity(0, 1, 1)).toBe(1);
    expect(snapQuantity(-5, 2, 2)).toBe(2);
    expect(snapQuantity(3, 2, 2)).toBe(4);          // 3 não é válido com mínimo 2 e passo 2
    expect(snapQuantity(7, 5, 5)).toBe(5);
    expect(snapQuantity(Number.NaN, 3, 1)).toBe(3);
    expect(snapQuantity(10 ** 9, 1, 1)).toBe(MAX_QUANTITY);
  });
  it("−/+ andam um passo sem sair da faixa", () => {
    expect(stepQuantity(2, -1, 2, 2)).toBe(2);
    expect(stepQuantity(2, 1, 2, 2)).toBe(4);
    expect(stepQuantity(1, 1, 1, 1)).toBe(2);
    expect(stepQuantity(MAX_QUANTITY, 1, 1, 1)).toBe(MAX_QUANTITY);
  });
  it("o seletor conta pacotes (pack) ou unidades (oferta unitária); o total é em unidades", () => {
    const un = { one: "unidade", many: "unidades" };
    expect([quantityNoun(1, 500, un), physicalUnits(1, 500, un)]).toEqual(["pacote", "500 unidades"]);      // 1 pacote → 500
    expect([quantityNoun(2, 500, un), physicalUnits(2, 500, un)]).toEqual(["pacotes", "1.000 unidades"]);   // 2 pacotes → 1.000
    expect([quantityNoun(1, 1, un), quantityNoun(2, 1, un)]).toEqual(["unidade", "unidades"]);              // oferta unitária
  });
  it("pack mostra a quantidade física (é o mesmo produto)", () => {
    const un = { one: "unidade", many: "unidades" };
    expect(physicalUnits(2, 100, un)).toBe("200 unidades");
    expect(physicalUnits(1, 1000, un)).toBe("1.000 unidades");
    expect(physicalUnits(1, 1, un)).toBe("1 unidade");
  });
});

describe("página de produto — preço por unidade (só exibição)", () => {
  it("deriva do preço do pack que o servidor devolveu; sem pack não mostra", () => {
    const un = { one: "unidade" };
    expect(perUnitLabel(4975, 100, un)).toMatch(/≈ R\$\s?0,50 por unidade/);
    expect(perUnitLabel(34935, 1000, un)).toMatch(/≈ R\$\s?0,35 por unidade/);
    expect(perUnitLabel(300, 10000, un)).toMatch(/≈ R\$\s?0,0003 por unidade/);   // muito barato: não vira "R$ 0,00"
    expect(perUnitLabel(30000, 1, un)).toBeNull();
    expect(perUnitLabel(0, 100, un)).toBeNull();
  });
});

describe("página de produto — preço e frete", () => {
  it("economia só com promoção real (atual < regular)", () => {
    expect(savingsPercent(4500, 5000)).toBe(10);
    expect(savingsPercent(5000, 5000)).toBeNull();
    expect(savingsPercent(5200, 5000)).toBeNull();
    expect(savingsPercent(100, 0)).toBeNull();
  });
  it("frete: zero só é 'Grátis' se o servidor disse; sem cotação é 'A combinar'", () => {
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: "free" })).toBe("Grátis");
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: "not_quoted" })).toBe("A combinar");
    expect(shippingPriceLabel({ priceCents: 2590, priceStatus: "quoted" })).toMatch(/25,90/);
  });
  it("prazo e máscara de CEP", () => {
    expect(etaLabel(null, false)).toBeNull();
    expect(etaLabel(1, false)).toBe("até 1 dia útil");
    expect(etaLabel(5, true)).toBe("até 5 dias úteis (estimativa)");
    // R-183: despacho + transporte; sem despacho, o texto de antes; retirada; frete sem prazo; nada inventado
    // M2 da revisão do #190: com despacho, o total é SEMPRE "prazo estimado" (o prazo da transportadora não é da loja), venha ou não marcado
    expect(deliveryPromise(15, 3, false)).toBe("até 18 dias úteis depois do pagamento, prazo estimado (despacho em até 15 dias úteis + entrega em até 3 dias úteis)");
    expect(deliveryPromise(1, 0, true)).toBe("até 1 dia útil depois do pagamento, prazo estimado (despacho em até 1 dia útil + entrega no mesmo dia do envio)");
    expect(deliveryPromise(null, 3, false)).toBe("até 3 dias úteis");
    expect(deliveryPromise(15, null, false, true)).toBe("pronto para retirar em até 15 dias úteis depois do pagamento");
    expect(deliveryPromise(15, null, false)).toBe("despacho em até 15 dias úteis depois do pagamento");
    expect(deliveryPromise(null, null, false)).toBeNull();
    expect(formatZipInput("01310100")).toBe("01310-100");
    expect(formatZipInput("0131a0-1009999")).toBe("01310-100");
  });
});

describe("quantidade limitada ao estoque (o cliente não escolhe o que não existe)", () => {
  it("digitar mais do que há leva ao máximo válido (3 em estoque, digitou 7 → 3)", () => {
    expect(snapQuantity(7, 1, 1, 3)).toBe(3);
    expect(snapQuantity(2, 1, 1, 3)).toBe(2);
    expect(snapQuantity(10 ** 6, 1, 1, 3)).toBe(3);
  });
  it("com mínimo/passo, o teto é o último valor válido que cabe", () => {
    expect(snapQuantity(99, 2, 2, 6)).toBe(6);
    expect(snapQuantity(99, 2, 2, 7)).toBe(6);       // teto 7 não é válido (2,4,6) → 6
    expect(snapQuantity(99, 5, 5, 12)).toBe(10);
  });
  it("o botão + para no máximo e não passa dele", () => {
    expect(stepQuantity(2, 1, 1, 1, 3)).toBe(3);
    expect(stepQuantity(3, 1, 1, 1, 3)).toBe(3);
    expect(stepQuantity(4, 1, 1, 1, 3)).toBe(3);     // já estava acima (estoque caiu): volta ao teto
    expect(stepQuantity(3, -1, 1, 1, 3)).toBe(2);
    expect(stepQuantity(6, 1, 2, 2, 7)).toBe(6);
  });
  it("sem teto (encomenda) tudo como antes", () => {
    expect(snapQuantity(7, 1, 1, null)).toBe(7);
    expect(stepQuantity(7, 1, 1, 1, null)).toBe(8);
  });
  it("texto curto de quantas há: unidades ou pacotes, singular/plural", () => {
    const un = { one: "unidade", many: "unidades" };
    expect(availableText(3, 1, un)).toBe("3 unidades disponíveis");
    expect(availableText(1, 1, un)).toBe("1 unidade disponível");
    expect(availableText(7, 100, un)).toBe("7 pacotes disponíveis");
    expect(availableText(1, 500, un)).toBe("1 pacote disponível");
    expect(availableText(12450, 1, un)).toBe("12.450 unidades disponíveis");
    expect(availableText(null, 1, un)).toBeNull();
  });
});

describe("stockLabel — o que o cliente lê sobre o estoque", () => {
  const un = { one: "unidade", many: "unidades" };
  it("pouco estoque: o número; muito: 'Em estoque'; encomenda/sem dado: nada", () => {
    expect(stockLabel({ maxQuantity: 3, plenty: false }, 1, un)).toBe("3 unidades disponíveis");
    expect(stockLabel({ maxQuantity: 1, plenty: false }, 500, un)).toBe("1 pacote disponível");
    expect(stockLabel({ maxQuantity: null, plenty: true }, 1, un)).toBe("Em estoque");
    expect(stockLabel({ maxQuantity: null, plenty: false }, 1, un)).toBeNull();
  });
});
