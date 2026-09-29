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
  /**
   * R-37 — conciliação de COBRANÇA com resultado desconhecido (`unknown`, ou `requesting` que ficou para trás). Só CONSULTA
   * o gateway pela referência exclusiva da tentativa; nunca cria cobrança. "Não encontrada" só vira `failed` depois da janela.
   */
  creationReconcile: {
    /** `requesting` mais velho que isto = o processo pode ter caído entre a gravação e a resposta. */
    staleRequestingMinutes: 2,
    /** Ausência na busca só prova "não criada" depois desta janela (indexação da busca do gateway). */
    notFoundGraceMinutes: 10,
    baseBackoffMinutes: 1,
    maxBackoffMinutes: 60,
    maxAutoAttempts: 30,
    batch: 20,
    /** Intervalo mínimo entre consultas da MESMA tentativa (cliente, painel, webhook e job juntos). */
    cooldownSeconds: 30,
  },
} as const;
