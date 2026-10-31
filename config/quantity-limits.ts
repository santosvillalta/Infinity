/**
 * Tetos de quantidade e de valor na ENTRADA (Revisor Geral RG-5, 31/10/2026). Os valores em dinheiro do banco são `int4` (centavos): o
 * máximo é 2.147.483.647 (≈ R$ 21,4 milhões). Sem teto, "R$ 350 × 100.000" virava um pedido de R$ 35 milhões que estourava o banco com
 * um erro cru. O teto por LINHA é escolhido para que `maxItemsPerCart` (50) linhas cheias (+ frete) ainda caibam no inteiro:
 * 50 × R$ 400.000,00 = R$ 20 milhões (testado em tests/db/arq15-preco-piso-quantidade.test.ts). A conta única está em
 * `src/modules/pricing/line-limits.ts` (carrinho, orçamento e conversão do orçamento em pedido usam a MESMA função).
 */
export const quantityLimits = {
  /** unidades/pacotes por linha do carrinho (já valia no carrinho; agora também no mínimo e no passo da oferta) */
  maxPerLine: 100_000,
  /** unidades por pacote de uma oferta (painel e planilha) */
  maxPackQty: 1_000_000,
  /** valor máximo de UMA linha (centavos): R$ 400.000,00 */
  maxLineTotalCents: 40_000_000,
  /** total de unidades físicas de UMA linha (quantidade × pacote): `order_items.base_units`, reservas e movimentos são `int4` (≈ 2,1 bilhões) — margem grande */
  maxBaseUnitsPerLine: 10_000_000,
  /** preço unitário máximo (centavos): R$ 1.000.000,00 — o mesmo teto da planilha */
  maxUnitPriceCents: 100_000_000,
} as const;
