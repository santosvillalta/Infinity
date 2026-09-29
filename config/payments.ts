export const paymentsConfig = {
  gateways: ["mercadopago"] as const,
  methods: ["pix", "credit_card", "boleto"] as const,
  maxInstallmentsFallback: 12,
  /** Polling de status quando o webhook não chega (minutos). */
  pollingIntervalMinutes: 5,
  pixExpirationMinutes: 30,
  /**
   * 26C.3 — conciliação de estornos sem resultado final (`unknown` e `processing` antigo). Só CONSULTA o gateway; nunca cria
   * estorno. Backoff: base × 2^tentativas, limitado a `maxBackoffMinutes`; depois de `maxAutoAttempts` o job para e o estorno
   * continua reservado e visível (ação manual "Verificar situação" segue disponível).
   */
  refundReconcile: {
    /** `processing` mais velho que isto = processo pode ter caído entre o gateway e o banco → entra na conciliação. */
    staleProcessingMinutes: 10,
    /** Ausência do estorno na consulta só vira "não executado" depois desta janela (atraso de propagação no gateway). */
    notFoundGraceMinutes: 30,
    /** Estorno do gateway criado até este tanto ANTES do registro local ainda é candidato (relógios diferentes). */
    clockSkewMinutes: 5,
    baseBackoffMinutes: 2,
    maxBackoffMinutes: 360,
    maxAutoAttempts: 20,
    /** Por rodada do job (limita chamadas ao gateway). */
    batch: 20,
    /** Ação manual: intervalo mínimo entre verificações do MESMO estorno. */
    manualCooldownSeconds: 30,
  },
} as const;
