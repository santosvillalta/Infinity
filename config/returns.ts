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
  processing: { admin: "Em processamento no meio de pagamento", public: "Reembolso em processamento" },
  succeeded: { admin: "Concluído", public: "Reembolso concluído" },
  // `failed` (26C.3) = há EVIDÊNCIA de que o meio de pagamento não devolveu (recusa, requisição não enviada, ausência confirmada)
  failed: { admin: "Não executado — nada foi devolvido", public: "" },
  manual_pending: { admin: "Pendente — devolução manual (sem gateway)", public: "Reembolso em andamento" },
  // 26C.3: resposta perdida (timeout/queda/erro do gateway). NUNCA "falhou": o valor fica reservado até a verificação
  unknown: { admin: "Resultado ainda não confirmado", public: "Reembolso em processamento" },
};

/** Motivo técnico normalizado (failure_code / last_reconcile_code) → texto para a equipe. Sem detalhe do gateway. */
export const REFUND_CODE_LABEL: Record<string, string> = {
  timeout: "o meio de pagamento não respondeu a tempo", connection_reset: "a conexão caiu durante o envio", response_lost: "a resposta se perdeu",
  network_error: "falha de rede durante o envio", invalid_response: "resposta ilegível do meio de pagamento", unexpected_error: "erro inesperado durante o envio",
  amount_mismatch: "valor informado pelo meio de pagamento difere do pedido", provider_status_unrecognized: "situação não reconhecida no meio de pagamento",
  provider_in_process: "o meio de pagamento aceitou e ainda está processando", provider_id_conflict: "identificador do meio de pagamento em conflito",
  not_found_yet: "ainda não aparece na consulta", identity_unproven: "há estorno no meio de pagamento, mas nada prova que é este (sem id na resposta) — valor segue reservado; confira no painel do meio de pagamento", legacy_not_found: "cobrança antiga (sem referência própria) ainda não localizada — verifique no painel do meio de pagamento", not_listed_by_id: "aceito antes, mas não aparece na consulta", gateway_unavailable: "meio de pagamento indisponível para consulta",
  query_failed: "a consulta falhou", found_approved: "confirmado no meio de pagamento", found_in_process: "em processamento no meio de pagamento",
  not_found_at_provider: "não existe no meio de pagamento após a janela de verificação", provider_rejected: "recusado pelo meio de pagamento",
  provider_cancelled: "cancelado no meio de pagamento", found_rejected: "recusado pelo meio de pagamento", found_cancelled: "cancelado no meio de pagamento",
  gateway_rejected: "recusado pelo meio de pagamento", cancelled_by_operator: "cancelado pela equipe",
  operator_closed_not_executed: "encerrado pela equipe como não executado (justificativa e prova na auditoria)",
  // R-38 (identidade, legado e lista incompleta)
  query_incomplete_list: "a consulta voltou incompleta (estorno sem valor legível) — nada foi concluído", incomplete_list: "a consulta voltou incompleta (estorno sem valor legível)",
  legacy_reclassified: "registro antigo sem prova de não execução — valor voltou a ficar reservado; revisar no painel do meio de pagamento",
  review_required_rejected: "o meio de pagamento mostra recusa, mas o registro está em revisão (identidade antiga não comprovada) — valor segue reservado",
  review_required_cancelled: "o meio de pagamento mostra cancelamento, mas o registro está em revisão (identidade antiga não comprovada) — valor segue reservado",
  // R-37 (criação de cobrança)
  multiple_found: "mais de uma cobrança com a mesma referência — revisar no Mercado Pago", attach_refused: "cobrança do meio de pagamento não confere com o pedido",
  legacy_no_external_id: "cobrança antiga sem identificador do meio de pagamento", found: "confirmado no meio de pagamento", amount_mismatch_payment: "valor divergente",
};
export function refundCodeLabel(code: string | null | undefined) {
  if (!code) return null;
  const base = REFUND_CODE_LABEL[code] ? code : code.startsWith("query_") ? "query_failed" : code;
  if (REFUND_CODE_LABEL[base]) return REFUND_CODE_LABEL[base];
  if (/^http_5\d\d$/.test(code)) return "erro no servidor do meio de pagamento";
  if (code === "http_429") return "limite de requisições do meio de pagamento";
  if (["http_408", "http_409", "http_425"].includes(code)) return "o meio de pagamento não confirmou o processamento";
  if (/^http_\d{3}$/.test(code)) return "o meio de pagamento recusou a requisição";
  if (code.startsWith("not_sent_")) return "a requisição não chegou a ser enviada";
  return "motivo técnico registrado na auditoria";
}

export const returnsConfig = {
  /** Fotos do cliente na solicitação (JPEG/PNG/WebP; conteúdo verificado no servidor; metadados removidos). */
  attachments: { maxFiles: 6, maxBytes: 5 * 1024 * 1024, maxRequestBytes: 26 * 1024 * 1024 },
  /** Envios de foto por cliente. */
  attachmentRate: { max: 20, windowMs: 60 * 60_000 },
  /** Nota interna da inspeção. */
  inspectionNoteMax: 1000,
  /**
   * FRETE no teto do estorno de devolução (R-107): na desistência em 7 dias (CDC art. 49; `withdrawalWindow`) o frete de ida
   * pago entra, na proporção do valor líquido recebido (tudo voltou → o frete todo). Troca ou fora do prazo: só os itens; um
   * frete além disso continua como ajuste manual, sempre dentro do pago. Desenho: docs/04-pagamentos/R-146_R-148_CUPOM_E_FRETE.md.
   */
  refundIncludesShipping: "withdrawal" as "withdrawal" | "never",
  /** Chave de setting com a instrução REAL de envio manual da devolução (vazia = nenhuma instrução é inventada). */
  instructionsSettingKey: "returns.instructions",
} as const;
