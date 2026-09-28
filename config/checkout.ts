export const checkoutConfig = {
  steps: ["cart", "identification", "address", "shipping", "payment", "review", "confirmation"] as const,
  /** Tempo que uma reserva de estoque vive sem pagamento aprovado. */
  reservationTtlMinutes: 30,
  /** Pedido mínimo é comercial → `settings.checkout.min_order_cents`; aqui só o fallback. */
  minOrderCentsFallback: 0,
  maxItemsPerCart: 50,
} as const;
