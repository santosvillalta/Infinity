export const checkoutConfig = {
  steps: ["cart", "identification", "address", "shipping", "payment", "review", "confirmation"] as const,
  /** Tempo que uma reserva de estoque vive sem pagamento aprovado. */
  reservationTtlMinutes: 30,
  /**
   * R-180 (docs/03-funcionalidades/R-180_R-181_RESERVA_VISITANTE_TOTAL_ZERO.md): pedidos SEM CONTA não pagos seguram, juntos, no máximo
   * esta fração do físico de cada produto de prateleira (sempre ao menos uma unidade de venda). `1` desliga.
   */
  guestShelfHoldShare: 0.5,
  /**
   * Lembrete de pagamento por e-mail (decisão do dono, 12/10/2026; docs/04-pagamentos/LEMBRETE_PAGAMENTO.md): UM e-mail quando
   * faltam entre `leadMinutes` e `minMinutesLeft` para o fim da reserva; nunca para pedido com menos de `minOrderAgeMinutes`.
   */
  paymentReminder: { leadMinutes: 10, minMinutesLeft: 5, minOrderAgeMinutes: 10, batch: 100 },
  /** Pedido mínimo é comercial → `settings.checkout.min_order_cents`; aqui só o fallback. */
  minOrderCentsFallback: 0,
  maxItemsPerCart: 50,
  /** R-149: tentativas de aplicar cupom (toda tentativa conta; quem compra aplica 1 ou 2 vezes) — por carrinho e por IP confiável. */
  couponAttempts: { perCart: { max: 10, windowMs: 15 * 60_000 }, perIp: { max: 30, windowMs: 15 * 60_000 } },
  /** R-236: gravações seguidas no carrinho — por carrinho e por IP confiável. "Comprar agora" usa os mesmos tetos em contador próprio. */
  cartWrites: { perCart: { max: 30, windowMs: 60_000 }, perIp: { max: 300, windowMs: 60_000 } },
} as const;
