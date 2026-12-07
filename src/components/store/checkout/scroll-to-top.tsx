"use client";
import { useEffect } from "react";

/**
 * O /checkout SEMPRE abre no topo, com o título "Finalizar pedido" e as etapas à vista (pedido do dono, 06/12/2026, com captura do iPhone: a página
 * abria rolada, só os campos aparecendo). Quem chega pelo "Comprar agora" ou pelo "Finalizar compra" vinha rolado de uma página comprida, e o
 * Next só volta ao topo quando o 1º elemento da página nova está FORA da tela naquela rolagem (layout-router: "se a borda de cima já está na
 * janela, sai cedo"); em alguns navegadores do celular a rolagem antiga sobrevivia. Aqui é à prova: ao montar, sobe para 0 (direto, sem
 * animação) e confirma no quadro seguinte. Só roda ao abrir; depois disso a rolagem é da pessoa. Docs: UX_FRETE_CHECKOUT_CONTA.md §4.
 */
export function ScrollToTop() {
  useEffect(() => {
    const top = () => window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    top();
    const id = requestAnimationFrame(top);
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
}
