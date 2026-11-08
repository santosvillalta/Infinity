/**
 * Cupons — limites da tela Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md). O SERVIDOR confere tudo isto ao criar e ao
 * editar (`coupons.service.ts`); a tela só repete o limite no texto de ajuda. Tetos propostos pelo Arquiteto 34 (08/11) para
 * evitar erro de digitação que vira prejuízo (ex.: 90% ou R$ 5.000,00): mudar aqui é decisão do dono.
 */
export const couponsConfig = {
  /** porcentagem: de 1% a este teto */
  maxPercent: 50,
  /** valor fixo: de R$ 1,00 a este teto (centavos); e a compra mínima precisa ser MAIOR que o valor (nunca zera o pedido) */
  minFixedCents: 100,
  maxFixedCents: 50_000,
  /** fim no máximo daqui a N dias (evita ano digitado errado, ex.: 2207) */
  maxDaysAhead: 3 * 366,
  /** limites numéricos de usos (o banco guarda inteiro) */
  maxUsesCeiling: 1_000_000,
} as const;
