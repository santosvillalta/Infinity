import { describe, expect, it } from "vitest";
import { BUY_NOW_CHECKOUT_HREF, BUY_NOW_OTHERS_NOTICE, buyNowCheckoutHref, buyNowQuantityNotice, showBuyNowOthersNotice } from "../buy-now";

describe("R-210 — aviso do checkout depois do Comprar agora", () => {
  it("só aparece quando veio do Comprar agora E há outros itens no carrinho", () => {
    expect(showBuyNowOthersNotice("comprar-agora", 2)).toBe(true);
    expect(showBuyNowOthersNotice("comprar-agora", 1)).toBe(false);   // só o item escolhido: nada a avisar
    expect(showBuyNowOthersNotice(undefined, 3)).toBe(false);         // checkout pelo carrinho: sem aviso
    expect(showBuyNowOthersNotice("outra-coisa", 3)).toBe(false);
    expect(showBuyNowOthersNotice(["comprar-agora"], 3)).toBe(false); // parâmetro repetido na URL vira lista: não vale
  });
  const OFFER = "6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7";
  const line = { offerId: OFFER, productName: "Pixel P3.9", quantity: 1, packQty: 100 };

  it("M-1 (r218): destino leva a quantidade anterior só quando a mesma opção já estava no carrinho com OUTRA quantidade", () => {
    expect(buyNowCheckoutHref({ offerId: OFFER, previousQuantity: 0, quantity: 2 })).toBe("/checkout?via=comprar-agora");    // linha nova
    expect(buyNowCheckoutHref({ offerId: OFFER, previousQuantity: 2, quantity: 2 })).toBe("/checkout?via=comprar-agora");    // clique repetido
    expect(buyNowCheckoutHref({ offerId: OFFER, previousQuantity: 10, quantity: 1 })).toBe(`/checkout?via=comprar-agora&item=${OFFER}&antes=10`);
    expect(buyNowCheckoutHref({ offerId: "x&antes=1", previousQuantity: 10, quantity: 1 })).toBe("/checkout?via=comprar-agora");   // nunca injeta parâmetro
  });

  it("M-1 (r218): aviso 'tinha N, agora M' usa a quantidade ATUAL do carrinho; parâmetro estranho ou sem troca = sem aviso", () => {
    const ok = { via: "comprar-agora", item: OFFER, antes: "10" };
    expect(buyNowQuantityNotice(ok, [line])).toBe("Você já tinha 10 pacotes de Pixel P3.9 no carrinho; agora são 1 pacote, a quantidade que você escolheu. Se quiser outra quantidade, ajuste no carrinho antes de pagar.");
    expect(buyNowQuantityNotice({ ...ok, antes: "3" }, [{ ...line, packQty: 1, quantity: 5 }])).toMatch(/tinha 3 unidades .* agora são 5 unidades/);
    expect(buyNowQuantityNotice({ ...ok, antes: "1" }, [line])).toBeNull();                          // igual à atual: nada mudou
    expect(buyNowQuantityNotice({ ...ok, via: undefined }, [line])).toBeNull();                       // não veio do Comprar agora
    expect(buyNowQuantityNotice({ ...ok, item: "6f1c2a3b-0000-4f60-8a71-92b3c4d5e6f7" }, [line])).toBeNull();   // opção fora do carrinho
    for (const antes of ["0", "-1", "1.5", "abc", "9999999", ["10"]]) expect(buyNowQuantityNotice({ ...ok, antes }, [line]), String(antes)).toBeNull();
    expect(buyNowQuantityNotice({ ...ok, item: "<script>" }, [line])).toBeNull();
  });

  it("o destino é o checkout de sempre, com o marcador; o texto diz como comprar só o item", () => {
    expect(BUY_NOW_CHECKOUT_HREF).toBe("/checkout?via=comprar-agora");
    expect(BUY_NOW_OTHERS_NOTICE).toMatch(/outros itens/);
    expect(BUY_NOW_OTHERS_NOTICE).toMatch(/volte ao carrinho/);
  });
});
