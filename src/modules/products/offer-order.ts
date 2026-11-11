/**
 * ORDEM ÚNICA das opções de venda de um produto (pedido do dono, 10/11/2026 — docs/03-funcionalidades/OPCAO_PADRAO_PAINEL.md): a da página
 * do produto (`PUBLIC_PRODUCT_SELECT`), a da aba Venda do painel (`adminProductInclude`) e a das setas (`moveOffer`). O `packQty` desempata
 * opções com a mesma `sortOrder` (antes das setas todas nasciam com 0 e a ordem ficava a critério do banco).
 */
export const OFFER_ORDER = [{ sortOrder: "asc" as const }, { packQty: "asc" as const }];
