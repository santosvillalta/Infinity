export const paymentsConfig = {
  gateways: ["mercadopago"] as const,
  methods: ["pix", "credit_card", "boleto"] as const,
  maxInstallmentsFallback: 12,
  /** Polling de status quando o webhook não chega (minutos). */
  pollingIntervalMinutes: 5,
  pixExpirationMinutes: 30,
} as const;
