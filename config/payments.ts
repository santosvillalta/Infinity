import { brand } from "@config/brand-text";

export const paymentsConfig = {
  gateways: ["mercadopago"] as const,
  methods: ["pix", "credit_card", "boleto"] as const,
  maxInstallmentsFallback: 12,
  /** Polling de status quando o webhook não chega (minutos). */
  pollingIntervalMinutes: 5,
  pixExpirationMinutes: 30,
  /**
   * A-8 (homologação local): notificação de recurso que o gateway NÃO conhece (404). Responde 200 sem efeito e o evento fica
   * reprocessável, mas as consultas são LIMITADAS: o MESMO evento reentregue consulta no máximo 2 vezes (o 2º 404 o encerra) e o
   * MESMO id de recurso consulta no máximo `maxLookupsPerResource` vezes na janela — depois disso, sem consulta (200, encerrado).
   * Conta SÓ consultas que deram 404; nunca limita id que a loja já conhece (cobrança local ou observação do Checkout Pro) nem
   * consulta bem-sucedida. Pagamento que só passe a existir depois continua coberto pela descoberta/conciliação periódica.
   */
  webhookNotFound: { maxLookupsPerResource: 5, windowHours: 24 },
  /**
   * 26C.3 — conciliação de estornos sem resultado final (`unknown` e `processing` antigo). Só CONSULTA o gateway; nunca cria
   * estorno. Backoff: base × 2^tentativas, limitado a `maxBackoffMinutes`; depois de `maxAutoAttempts` o job para e o estorno
   * continua reservado e visível (ação manual "Verificar situação" segue disponível).
   */
  refundReconcile: {
    /** `processing` mais velho que isto = processo pode ter caído entre o gateway e o banco → entra na conciliação. */
    staleProcessingMinutes: 10,
    // R-38: sem janela "não encontrado ⇒ failed" nem casamento por valor/data — identidade só pelo id do estorno no gateway.
    baseBackoffMinutes: 2,
    maxBackoffMinutes: 360,
    maxAutoAttempts: 20,
    /** Por rodada do job (limita chamadas ao gateway). */
    batch: 20,
    /** Ação manual: intervalo mínimo entre verificações do MESMO estorno. */
    manualCooldownSeconds: 30,
    /** R-38: estorno concluído com efeitos ainda pendentes há mais que isto = processo caiu entre a conclusão e os efeitos → o job completa. */
    effectsGraceSeconds: 60,
  },
  /**
   * R-37 — conciliação de COBRANÇA com resultado desconhecido (`unknown`, ou `requesting` que ficou para trás). Só CONSULTA
   * o gateway pela referência exclusiva da tentativa; nunca cria cobrança. "Não encontrada" só vira `failed` depois da janela.
   */
  creationReconcile: {
    /** `requesting` mais velho que isto = o processo pode ter caído entre a gravação e a resposta. */
    staleRequestingMinutes: 2,
    // (revisão do PR #4) NÃO existe mais janela "não encontrada ⇒ failed": ausência na busca nunca encerra a tentativa.
    baseBackoffMinutes: 1,
    maxBackoffMinutes: 60,
    /** Depois destas consultas com backoff, a tentativa continua viva e consultada a cada `reviewBackoffMinutes`. */
    maxAutoAttempts: 30,
    reviewBackoffMinutes: 360,
    batch: 20,
    /** Intervalo mínimo entre consultas da MESMA tentativa (cliente, painel, webhook e job juntos). */
    cooldownSeconds: 30,
    /**
     * Reserva PRESERVADA enquanto a cobrança do pedido tem resultado desconhecido (`requesting`/`unknown`): o job de expiração
     * não libera a reserva — o dinheiro pode já existir no gateway. TETO RÍGIDO contado da criação da tentativa: 60 min
     * = tempo em que a conciliação resolve quase todos os casos + margem para indisponibilidade do gateway. O prazo é do
     * ESTOQUE, não da cobrança: liberar a reserva NÃO encerra a tentativa nem libera nova cobrança. Depois disso a reserva expira normalmente
     * (estoque não fica preso indefinidamente) e uma aprovação tardia segue a política de pagamento sem estoque.
     */
    reservationHoldMaxMinutes: 60,
    /** Tentativas de cobrança por pedido (anti-abuso: cada nova tentativa realoca estoque por mais um TTL). */
    maxAttemptsPerOrder: 5,
  },
} as const;

/** R-37: resultado da criação ainda desconhecido — pode existir cobrança no gateway. Fonte única (serviços, SQL, UI). */
export const UNCONFIRMED_CREATION = ["requesting", "unknown"] as const;

/**
 * Exceções financeiro-operacionais (R-37): dinheiro recebido que NÃO pode seguir o fluxo normal. Nunca resolvidas por
 * estorno/cancelamento automático — só por resolução de domínio (estoque alocado, estorno concluído ou decisão registrada).
 */
export const PAYMENT_EXCEPTION_KINDS = ["paid_without_stock", "paid_on_cancelled_order", "unmatched_provider_payment"] as const;
export type PaymentExceptionKind = (typeof PAYMENT_EXCEPTION_KINDS)[number];
export const PAYMENT_EXCEPTION_LABEL: Record<PaymentExceptionKind, { title: string; action: string }> = {
  // conferência do delta do PR #53 (BAIXA-6): diz ONDE estornar — no Checkout Pro, só pelo painel do Mercado Pago (A-10)
  paid_without_stock: { title: "Pagamento recebido sem estoque disponível", action: "Não prepare nem envie. Reponha o estoque e use “Alocar estoque agora”, ou estorne o pagamento por inteiro — no Checkout Pro, pelo painel do Mercado Pago, e depois use “Verificar devolução no Mercado Pago”. Estorno parcial ou ciência registrada NÃO liberam o envio." },
  // R-101 (b): diz ONDE devolver — pelo painel do Mercado Pago: a Infinity não estorna pagamento de pedido cancelado, em nenhum
  // canal (`refundSummary`/`orderRefundTargetId` excluem; A-10 no Checkout Pro) — revisão do PR #53, BAIXA-5
  paid_on_cancelled_order: { title: "Pagamento recebido em pedido cancelado", action: `O pedido continua cancelado (não reabre nem é enviado). Devolva o pagamento pelo painel do Mercado Pago (${brand.the} não estorna pagamento de pedido cancelado) e depois use “Verificar devolução no Mercado Pago”. A pendência só encerra com o valor devolvido.` },
  unmatched_provider_payment: { title: "Cobrança no Mercado Pago sem vínculo com o pedido", action: "Confira a cobrança no painel do Mercado Pago e devolva o valor por lá se não for devida; depois use “Verificar devolução no Mercado Pago” — a pendência só encerra com o valor devolvido." },
};
