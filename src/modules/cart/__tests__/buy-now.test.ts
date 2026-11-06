import { describe, expect, it } from "vitest";
import { BUY_NOW_CHECKOUT_HREF, BUY_NOW_OTHERS_NOTICE, showBuyNowOthersNotice } from "../buy-now";

describe("R-210 — aviso do checkout depois do Comprar agora", () => {
  it("só aparece quando veio do Comprar agora E há outros itens no carrinho", () => {
    expect(showBuyNowOthersNotice("comprar-agora", 2)).toBe(true);
    expect(showBuyNowOthersNotice("comprar-agora", 1)).toBe(false);   // só o item escolhido: nada a avisar
    expect(showBuyNowOthersNotice(undefined, 3)).toBe(false);         // checkout pelo carrinho: sem aviso
    expect(showBuyNowOthersNotice("outra-coisa", 3)).toBe(false);
    expect(showBuyNowOthersNotice(["comprar-agora"], 3)).toBe(false); // parâmetro repetido na URL vira lista: não vale
  });
  it("o destino é o checkout de sempre, com o marcador; o texto diz como comprar só o item", () => {
    expect(BUY_NOW_CHECKOUT_HREF).toBe("/checkout?via=comprar-agora");
    expect(BUY_NOW_OTHERS_NOTICE).toMatch(/outros itens/);
    expect(BUY_NOW_OTHERS_NOTICE).toMatch(/volte ao carrinho/);
  });
});
