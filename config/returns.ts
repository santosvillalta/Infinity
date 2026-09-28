/**
 * DEVOLUÇÃO OPERACIONAL, INSPEÇÃO, ESTOQUE E ESTORNO (Etapa 25) — estados, rótulos e limites num lugar só.
 * Separação obrigatória: solicitação (after_sales) ≠ devolução (return_cases) ≠ envio reverso ≠ recebimento ≠ inspeção
 * ≠ estoque ≠ estorno. Nenhuma transição daqui dispara estorno, etiqueta ou estoque sozinha.
 */
export const RETURN_STATUSES = ["authorized", "in_transit", "received", "inspecting", "resolved", "cancelled"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

/** Transições possíveis (as ações do serviço conferem esta tabela sob lock). */
export const RETURN_TRANSITIONS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  authorized: ["in_transit", "received", "cancelled"],
  in_transit: ["received", "cancelled"],
  received: ["inspecting", "resolved"],
  inspecting: ["resolved"],
  resolved: [],
  cancelled: [],
};
export const canReturnTransition = (from: string, to: ReturnStatus) => (RETURN_TRANSITIONS[from as ReturnStatus] ?? []).includes(to);

/** O que o CLIENTE lê (sem linguagem interna, sem prazo inventado). */
export const RETURN_STATUS_PUBLIC: Record<ReturnStatus, { label: string; hint: string }> = {
  authorized: { label: "Devolução autorizada", hint: "Aguardando o envio do produto de volta para a loja." },
  in_transit: { label: "Em retorno", hint: "O produto está a caminho da loja." },
  received: { label: "Recebida pela loja", hint: "Recebemos o produto. Ele vai passar por análise." },
  inspecting: { label: "Em análise", hint: "Estamos analisando o produto recebido." },
  resolved: { label: "Análise concluída", hint: "A análise do produto devolvido foi concluída." },
  cancelled: { label: "Devolução cancelada", hint: "Esta devolução foi cancelada. Se precisar, fale com o atendimento." },
};
/** Etapas mostradas ao cliente, na ordem (só as que já aconteceram ou a atual aparecem como feitas/atual). */
export const RETURN_PUBLIC_STEPS: readonly Exclude<ReturnStatus, "cancelled" | "inspecting">[] = ["authorized", "in_transit", "received", "resolved"];

export const RETURN_STATUS_ADMIN: Record<ReturnStatus, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  authorized: { label: "Autorizada — aguardando envio do cliente", tone: "warning" },
  in_transit: { label: "Em retorno", tone: "info" },
  received: { label: "Recebida — aguardando inspeção", tone: "warning" },
  inspecting: { label: "Em inspeção", tone: "info" },
  resolved: { label: "Inspeção concluída", tone: "success" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

export const RETURN_SHIPMENT_STATUS_LABEL: Record<string, string> = {
  label_created: "Etiqueta gerada — aguardando postagem", posted: "Postado", in_transit: "Em trânsito", delivered: "Entregue na loja", cancelled: "Cancelado",
};

/** Condição física registrada na inspeção (painel). */
export const RETURN_CONDITIONS = [
  { code: "as_new", label: "Sem sinais de uso" }, { code: "opened", label: "Embalagem aberta" }, { code: "damaged", label: "Danificado" },
  { code: "missing_parts", label: "Faltando partes" }, { code: "wrong_item", label: "Item diferente do vendido" }, { code: "other", label: "Outra" },
] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number]["code"];

/**
 * Decisão de estoque por quantidade (explícita — nunca inferida da condição):
 *  restock → vendável (movimento `return_`) · quarantine → separado, não vendável · damaged → não vendável.
 *  Da quarentena: release → vendável (movimento) · discard → não vendável.
 */
export const INSPECTION_DECISIONS = ["restock", "quarantine", "damaged"] as const;
export const QUARANTINE_DECISIONS = ["quarantine_release", "quarantine_discard"] as const;
export type InspectionDecision = (typeof INSPECTION_DECISIONS)[number];
export type QuarantineDecision = (typeof QUARANTINE_DECISIONS)[number];
export const DECISION_LABEL: Record<InspectionDecision | QuarantineDecision, string> = {
  restock: "Voltar ao estoque vendável", quarantine: "Quarentena (não vendável)", damaged: "Danificado / não vendável",
  quarantine_release: "Liberar da quarentena para venda", quarantine_discard: "Descartar da quarentena (não vendável)",
};

export const REFUND_STATUS_LABEL: Record<string, { admin: string; public: string }> = {
  processing: { admin: "Enviando ao meio de pagamento", public: "Reembolso solicitado" },
  succeeded: { admin: "Concluído", public: "Reembolso concluído" },
  failed: { admin: "Falhou — nada foi devolvido", public: "" },
  manual_pending: { admin: "Pendente — devolução manual (sem gateway)", public: "Reembolso em andamento" },
};

export const returnsConfig = {
  /** Fotos do cliente na solicitação (JPEG/PNG/WebP; conteúdo verificado no servidor; metadados removidos). */
  attachments: { maxFiles: 6, maxBytes: 5 * 1024 * 1024, maxRequestBytes: 26 * 1024 * 1024 },
  /** Envios de foto por cliente. */
  attachmentRate: { max: 20, windowMs: 60 * 60_000 },
  /** Nota interna da inspeção. */
  inspectionNoteMax: 1000,
  /**
   * FRETE no estorno de devolução: fora da automação (NEEDS_REVIEW — não há política definida). O teto sugerido cobre só
   * o valor dos ITENS devolvidos; incluir frete exige decisão e é feito manualmente como ajuste, sempre dentro do pago.
   */
  refundIncludesShipping: false,
  /** Chave de setting com a instrução REAL de envio manual da devolução (vazia = nenhuma instrução é inventada). */
  instructionsSettingKey: "returns.instructions",
} as const;
