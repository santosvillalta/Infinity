import { createContext } from "react";

/**
 * Ponte entre a caixa fixa (StickyBox) e o painel de compra (PurchasePanel). Só existe `slot` quando a caixa inteira NÃO cabe na tela
 * (opção B, `sticky-box-math.ts`): é o elemento, logo abaixo da caixa, onde o painel desenha a versão compacta (portal) — assim ela usa o
 * MESMO estado e as MESMAS ações do painel (pack, quantidade, "Comprar agora", "Adicionar"), sem duplicar regra. `shown`: a caixa inteira
 * já saiu da tela por cima, então a compacta aparece (agora: assim que os botões da caixa inteira saem).
 */
export type CompactSlot = { slot: HTMLElement | null; shown: boolean; /** a compacta informa a altura real (muda com "Adicionado"/erro) para o slot, o espaço no fim da coluna e o foco do teclado */ reportHeight: (px: number) => void };
export const CompactSlotContext = createContext<CompactSlot>({ slot: null, shown: false, reportHeight: () => {} });
