/**
 * Dicionário de rótulos em português (Etapa 23A). Nenhum enum técnico chega à tela:
 * toda situação exibida ao administrador passa por aqui. `tone` define a cor E o texto —
 * o estado nunca depende só de cor (acessibilidade).
 */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
export type LabelDef = { label: string; tone: Tone; help?: string };

export const productStatusLabels: Record<string, LabelDef> = {
  draft: { label: "Rascunho", tone: "neutral", help: "Ainda não aparece na loja" },
  active: { label: "Publicado", tone: "success", help: "Visível e vendável na loja" },
  inactive: { label: "Fora do ar", tone: "warning", help: "Existe, mas não aparece na loja" },
  archived: { label: "Arquivado", tone: "danger", help: "Fora de linha; mantido pelo histórico" },
};

export const orderStatusLabels: Record<string, LabelDef> = {
  awaiting_payment: { label: "Aguardando pagamento", tone: "warning" },
  paid: { label: "Pago", tone: "success" },
  preparing: { label: "Em preparação", tone: "info" },
  shipped: { label: "Enviado", tone: "info" },
  delivered: { label: "Entregue", tone: "success" },
  cancelled: { label: "Cancelado", tone: "neutral" },
  refunded: { label: "Estornado", tone: "danger" },
};

/** Painel › Clientes: situação (lista e ficha). */
export const customerSituationLabels: Record<"sem_conta" | "falta_confirmar" | "sumido" | "recorrente" | "comprou" | "nao_comprou", LabelDef> = {
  sem_conta: { label: "Sem conta", tone: "info" },
  falta_confirmar: { label: "Falta confirmar", tone: "warning" },
  sumido: { label: "Sumido", tone: "warning" },
  recorrente: { label: "Recorrente", tone: "success" },
  comprou: { label: "Comprou", tone: "success" },
  nao_comprou: { label: "Ainda não comprou", tone: "neutral" },
};

export const quoteStatusLabels: Record<string, LabelDef> = {
  new_: { label: "Novo", tone: "warning" },
  in_progress: { label: "Em análise", tone: "info" },
  sent: { label: "Enviado ao cliente", tone: "info" },
  accepted: { label: "Aceito", tone: "success" },
  rejected: { label: "Recusado", tone: "neutral" },
  expired: { label: "Expirado", tone: "neutral" },
  converted: { label: "Virou pedido", tone: "success" },
};

export const paymentStatusLabels: Record<string, LabelDef> = {
  pending: { label: "Aguardando", tone: "warning" },
  in_analysis: { label: "Em análise", tone: "info" },
  approved: { label: "Aprovado", tone: "success" },
  rejected: { label: "Recusado", tone: "danger" },
  cancelled: { label: "Cancelado", tone: "neutral" },
  refunded: { label: "Estornado", tone: "danger" },
  partially_refunded: { label: "Estorno parcial", tone: "warning" },
  chargeback: { label: "Contestado", tone: "danger" },
};

export const paymentMethodLabels: Record<string, LabelDef> = {
  pix: { label: "PIX", tone: "info" },
  credit_card: { label: "Cartão de crédito", tone: "info" },
  debit_card: { label: "Cartão de débito", tone: "info" },
  account_money: { label: "Saldo do Mercado Pago", tone: "info" },
  boleto: { label: "Boleto", tone: "info" },
};

export const shipmentStatusLabels: Record<string, LabelDef> = {
  pending: { label: "A preparar", tone: "warning" },
  label_created: { label: "Etiqueta criada", tone: "info" },
  posted: { label: "Postado", tone: "info" },
  in_transit: { label: "Em trânsito", tone: "info" },
  delivered: { label: "Entregue", tone: "success" },
  returned: { label: "Devolvido", tone: "danger" },
  lost: { label: "Extraviado", tone: "danger" },
};

export const importStatusLabels: Record<string, LabelDef> = {
  pending: { label: "Aguardando", tone: "neutral" },
  validating: { label: "Validando", tone: "info" },
  validated: { label: "Prévia pronta", tone: "info" },
  applied: { label: "Importada", tone: "success" },
  failed: { label: "Falhou", tone: "danger" },
  rolled_back: { label: "Desfeita", tone: "neutral" },
};

export const importRowStatusLabels: Record<string, LabelDef> = {
  ok: { label: "Sem problema", tone: "success" },
  warning: { label: "Atenção", tone: "warning" },
  error: { label: "Erro", tone: "danger" },
};

export const readinessStatusLabels: Record<string, LabelDef> = {
  READY: { label: "Pronto", tone: "success" },
  WARNING: { label: "Atenção", tone: "warning" },
  BLOCKED: { label: "Falta configurar", tone: "danger" },
};

/** Disponibilidade PÚBLICA em faixa (loja) — nunca o número de estoque. Reexportado por `components/store/ui` como `AVAILABILITY_LABEL`. */
export const publicAvailabilityLabels: Record<string, string> = { in_stock: "Disponível", low_stock: "Poucas unidades", out_of_stock: "Indisponível", backorder: "Sob encomenda", quote_only: "Sob consulta" };

/** Estado público de UM pack/oferta na página de produto (derivado no servidor; nunca quantidade). */
export const publicOfferAvailabilityLabels: Record<string, string> = { in_stock: "Disponível", out_of_stock: "Indisponível no momento", backorder: "Sob encomenda", quote_only: "Sob consulta" };

/** Unidade física de estoque (`products.base_unit`) → texto na loja. Usado na página de produto e no carrinho. */
export const baseUnitLabels: Record<string, { one: string; many: string }> = {
  un: { one: "unidade", many: "unidades" }, kit: { one: "kit", many: "kits" }, m: { one: "metro", many: "metros" }, kg: { one: "kg", many: "kg" },
};

export const allLabelDicts = { productStatusLabels, orderStatusLabels, quoteStatusLabels, paymentStatusLabels, paymentMethodLabels, shipmentStatusLabels, importStatusLabels, importRowStatusLabels, readinessStatusLabels };

/** Rótulo de uma situação. Sem entrada no dicionário, devolve um texto neutro legível (nunca o enum cru). */
export function labelFor(dict: Record<string, LabelDef>, value: string | null | undefined): LabelDef {
  if (!value) return { label: "—", tone: "neutral" };
  return dict[value] ?? { label: value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()), tone: "neutral" };
}

/**
 * Lote L3 (docs/03-funcionalidades/UIUX_L3_PAINEL_QUEBRADO.md): frase do Histórico do pedido no painel a partir do código gravado na
 * auditoria. Só traduz o que tem significado claro; o resto continua aparecendo como CÓDIGO (nunca uma frase que diga mais do que o
 * registro diz — R-101).
 */
const HISTORY_EXACT: Record<string, string> = {
  "order.placed": "Pedido criado", "order.note.updated": "Observação interna alterada",
  "shipment.created": "Envio registrado", "shipment.tracking.status": "Rastreio atualizado",
  "refund.requested": "Estorno solicitado", "refund.succeeded": "Estorno concluído", "refund.unknown": "Estorno sem resultado confirmado",
  "email.failed": "Falha ao enviar e-mail",
};
const HISTORY_EMAIL: Record<string, string> = {
  order_placed: "pedido recebido", payment_approved: "pagamento aprovado", payment_reminder: "lembrete de pagamento", order_shipped: "pedido enviado",
  order_delivered: "pedido entregue", order_cancelled: "pedido cancelado", order_refunded: "pedido estornado",
};
export function orderHistoryLabel(action: string): string {
  if (HISTORY_EXACT[action]) return HISTORY_EXACT[action];
  const status = action.match(/^order\.status\.([a-z_]+)$/);
  if (status && orderStatusLabels[status[1]]) return `Situação: ${orderStatusLabels[status[1]].label}`;
  const email = action.match(/^email\.sent\.([a-z_]+)$/);
  if (email) return HISTORY_EMAIL[email[1]] ? `E-mail enviado ao cliente: ${HISTORY_EMAIL[email[1]]}` : "E-mail enviado ao cliente";
  return action;
}

/**
 * Lote L3: texto do problema de uma linha da importação, como o serviço gravou, só com os códigos internos trocados na TELA
 * (`"pending_confirmation"`, `"ambiguous"`, a marca `(NEEDS_REVIEW)` — a linha já está em "precisam de revisão"). O banco não muda.
 */
export function importProblemText(problem: string | null | undefined): string {
  if (!problem) return "";
  return problem.replace(/"pending_confirmation"/g, "aguardando sua confirmação").replace(/"ambiguous"/g, "ambíguo")
    .replace(/\s*\(NEEDS_REVIEW\)/g, "").replace(/\.\.$/, ".").trim();
}

/** Tipo do movimento de estoque, como o dono lê (Estoque → produto → histórico; Produtos → aba Estoque). Todo valor de `MovementType` tem texto
 *  (teste em config/__tests__/movement-labels.test.ts); nenhum nome interno (`in_`, `return_`) aparece na tela. */
export const movementTypeLabels: Record<string, string> = {
  in_: "Entrada", out: "Saída", adjustment: "Ajuste", sale: "Venda", cancellation: "Cancelamento de venda", return_: "Devolução",
  loss: "Perda", inventory_count: "Contagem", import: "Importação de planilha", bundle_assembly: "Montagem de kit",
};

/** De onde veio o movimento (coluna "Origem" do histórico). Origem que a tela não conhece vira "Outra origem" (o valor cru só no `title`); sem origem, em branco. */
export const movementOriginLabels: Record<string, string> = {
  stock_reservation: "Reserva de pedido", movement_reversal: "Estorno de movimento", return_decision: "Decisão de devolução",
};

/** Texto da coluna "Origem": o rótulo conhecido, "Outra origem" para um valor que a tela não conhece (linha antiga ou futura), ou vazio sem origem. */
export function movementOriginText(referenceType: string | null | undefined): string {
  if (!referenceType) return "";
  return movementOriginLabels[referenceType] ?? "Outra origem";
}
