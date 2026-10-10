/**
 * LOGÍSTICA (Etapa 25) — rastreamento, envio reverso e travas operacionais. Valores só aqui (sem números soltos no código).
 *
 * ORDEM DE LOCK (toda transação que toca mais de um destes segue esta ordem — evita deadlock):
 *   orders → after_sales_requests → return_cases → shipments / return_shipments → payments → products (estoque)
 */
export const logisticsConfig = {
  /** Intervalo mínimo entre duas sincronizações do MESMO envio (botão "Atualizar rastreio" e job). */
  trackingCooldownMs: 10 * 60_000,
  /** Job `sync-tracking`: envios vivos por rodada. */
  trackingJobBatch: 50,
  /** Tempo máximo de uma chamada ao provider (o serviço corta mesmo se o adapter não respeitar). */
  providerTimeoutMs: 8_000,
  /** Atualizações manuais de rastreio por usuário do painel. */
  adminRefreshRate: { max: 30, windowMs: 10 * 60_000 },
  /**
   * Evento "entregue" do provider move o PEDIDO para entregue? DESLIGADO (NEEDS_REVIEW): hoje "entregue" continua sendo
   * confirmação manual auditada. O rastreio atualiza só o ENVIO. Ligar exige decisão do negócio + provider real validado.
   */
  autoDeliverOrderFromTracking: false,
  /**
   * Hosts HTTPS aceitos para link externo de rastreio vindo do provider. Vazio = nenhum link (só o código).
   * Nenhuma URL de transportadora é "chutada": só entra aqui host confirmado (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md — pendência de logística).
   */
  trackingUrlHosts: [] as readonly string[],
} as const;

/** Mensagem única do HOLD de expedição (cancelamento em análise). Usada no serviço e na tela. */
export const SHIPPING_HOLD_MESSAGE = "Existe uma solicitação de cancelamento em andamento. Resolva a solicitação antes de registrar a expedição.";

/** Status NORMALIZADO de evento de rastreio (igual ao CHECK do banco). */
export const TRACKING_EVENT_STATUSES = ["posted", "in_transit", "out_for_delivery", "delivered", "delivery_failed", "returned_to_sender", "exception", "info"] as const;
export type TrackingEventStatus = (typeof TRACKING_EVENT_STATUSES)[number];

/** O que o CLIENTE lê para cada status normalizado (a descrição do provider só aparece se for texto seguro). */
export const TRACKING_EVENT_LABEL: Record<TrackingEventStatus, string> = {
  posted: "Postado", in_transit: "Em trânsito", out_for_delivery: "Saiu para entrega", delivered: "Entregue",
  delivery_failed: "Tentativa de entrega sem sucesso", returned_to_sender: "Em devolução ao remetente", exception: "Ocorrência no transporte", info: "Atualização",
};

export const TRACKING_ERROR_CODES = ["not_configured", "unsupported", "unavailable", "timeout", "not_found", "invalid_response"] as const;
export type TrackingErrorCode = (typeof TRACKING_ERROR_CODES)[number];
/** Resumo operacional do erro (painel). O cliente nunca vê erro técnico — continua vendo o último estado válido. */
export const TRACKING_ERROR_LABEL: Record<TrackingErrorCode, string> = {
  not_configured: "Rastreio automático não configurado para esta transportadora.",
  unsupported: "Esta integração não oferece rastreio automático.",
  unavailable: "Transportadora indisponível na última tentativa.",
  timeout: "A transportadora demorou demais para responder.",
  not_found: "Código não encontrado na transportadora.",
  invalid_response: "Resposta inválida da transportadora.",
};
