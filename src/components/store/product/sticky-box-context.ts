import { createContext } from "react";

/**
 * Ponte entre a caixa fixa (StickyBox) e o painel de compra (PurchasePanel). Só existe `slot` quando a caixa inteira NÃO cabe na tela
 * (opção B, `sticky-box-math.ts`): é o elemento, logo abaixo da caixa, onde o painel desenha a versão compacta (portal) — assim ela usa o
 * MESMO estado e as MESMAS ações do painel (pack, quantidade, "Comprar agora", "Adicionar"), sem duplicar regra. `shown`: a caixa inteira
 * já saiu da tela por cima, então a compacta aparece.
 */
export type CompactSlot = { slot: HTMLElement | null; shown: boolean };
export const CompactSlotContext = createContext<CompactSlot>({ slot: null, shown: false });
