/**
 * PÓS-VENDA (24B.3) — rótulos, motivos e limites num lugar só. Só o servidor decide elegibilidade (modules/after-sales).
 * NÃO há política automática de aprovação: toda solicitação vai para ANÁLISE de uma pessoa. O prazo de 7 dias do aviso
 * público de devolução é INFORMATIVO aqui (a elegibilidade legal depende de data de recebimento, natureza e política).
 */
import { SUPPORT_CATEGORIES, type SupportCategory } from "./support";

export const AFTER_SALES_TYPES = ["cancel", "return"] as const;
export type AfterSalesType = (typeof AFTER_SALES_TYPES)[number];

export const AFTER_SALES_STATUSES = ["open", "under_review", "approved", "rejected", "completed"] as const;
export type AfterSalesStatus = (typeof AFTER_SALES_STATUSES)[number];
export const ACTIVE_AFTER_SALES: readonly AfterSalesStatus[] = ["open", "under_review", "approved"];

/** Transições humanas (painel). Nenhuma delas dispara efeito externo. */
export const AFTER_SALES_TRANSITIONS: Record<AfterSalesStatus, readonly AfterSalesStatus[]> = {
  open: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: ["completed"],
  rejected: [],
  completed: [],
};

export const TYPE_LABEL: Record<AfterSalesType, string> = { cancel: "Cancelamento", return: "Devolução" };

/** R-87 (d): destaque do painel para o arrependimento em 7 dias (CDC art. 49; Decreto 7.962 art. 5º §3º). Só aviso. */
export const WITHDRAWAL_BADGE = "Arrependimento (7 dias) — estornar logo";
/** Mesmo destaque quando não há pagamento aprovado no pedido (nada a estornar — revisão do PR #38; decidido pelo PAGAMENTO). */
export const WITHDRAWAL_BADGE_UNPAID = "Arrependimento (7 dias)";
export const WITHDRAWAL_HINT = "Pedido dentro do prazo de arrependimento: ao aprovar, devolva o valor integral, inclusive o frete pago na compra, sem demora (no Checkout Pro, pelo painel do Mercado Pago). O frete de volta é da loja. Nada é estornado automaticamente.";
/**
 * R-103, decisão do dono (11/10/2026, F = opção 2; a coordenação recomendou a 1 citando o Decreto 7.962 art. 5º §3º e o dono
 * aceitou o risco): na DEVOLUÇÃO por arrependimento (a caminho ou depois de receber), o estorno é feito QUANDO O PRODUTO VOLTAR.
 * O cancelamento (antes de postar, nada a voltar) continua "estornar logo".
 */
export const WITHDRAWAL_BADGE_RETURN = "Arrependimento (7 dias) — estornar quando o produto voltar";
export const WITHDRAWAL_HINT_RETURN = "Devolução por arrependimento: devolva o valor integral, inclusive o frete pago na compra, assim que o produto voltar à loja (decisão do dono, 11/10) — no Checkout Pro, pelo painel do Mercado Pago. O frete de volta é da loja. Nada é estornado automaticamente.";
/** Selo do painel para o arrependimento em aberto, pelo TIPO e pelo dinheiro na loja (sem pagamento aprovado, nada a estornar). */
export const withdrawalBadge = (type: string, paid: boolean) => (!paid ? WITHDRAWAL_BADGE_UNPAID : type === "cancel" ? WITHDRAWAL_BADGE : WITHDRAWAL_BADGE_RETURN);
/** Aviso do painel (só com dinheiro na loja), pelo tipo. */
export const withdrawalHint = (type: string) => (type === "cancel" ? WITHDRAWAL_HINT : WITHDRAWAL_HINT_RETURN);

/**
 * R-103 (decisões da coordenação, 11/10/2026): desistir pelo site com o pedido A CAMINHO — vira devolução "pedida antes da
 * entrega". O texto ao cliente NÃO promete "recusar a entrega" (transportadora indefinida; recusar pode gerar custo).
 */
export const WITHDRAW_IN_TRANSIT = {
  button: "Desistir da compra",
  title: "Desistir da compra",
  intro: "O pedido já está a caminho. Você pode desistir agora: quando ele chegar, é só devolvê-lo sem custo — a equipe envia as instruções por e-mail.",
  // decisão do dono (11/10, F = opção 2): o estorno sai quando o produto voltar — o texto diz isso
  next: "Registramos sua desistência. Quando o pedido chegar, você pode devolvê-lo sem custo; a equipe envia as instruções por e-mail. O valor integral é devolvido assim que o produto voltar à loja; a equipe confirma o estorno por e-mail.",
  /** Ajuste do dono (11/10): "Como fazer a devolução" — janela com o passo a passo (pedido a caminho). */
  howTo: {
    button: "Como fazer a devolução",
    title: "Como fazer a devolução",
    steps: [
      "Receba o pedido normalmente.",
      "Aguarde o e-mail da nossa equipe com as instruções e o código de postagem pago pela loja — você não paga o frete de volta.",
      "Embale o produto com todos os itens, de preferência na embalagem original.",
      "Poste no local indicado no e-mail, usando o código de postagem.",
      "Quando o produto voltar à loja, devolvemos o valor integral, inclusive o frete pago na compra, e confirmamos o estorno por e-mail.",
    ],
    close: "Fechar",
  },
  emailType: "Desistência (devolução)",
  badge: "Pedida antes da entrega",
  teamNote: "O cliente desistiu com o pedido a caminho. Confira no rastreio se ele já foi entregue. Se for possível, tente interceptar ou recusar a entrega com a transportadora; se não, autorize a devolução quando o pedido chegar, mandando ao cliente um código de postagem pago pela loja — nunca peça para ele pagar o frete de volta.",
  /** Revisão do PR #48 (M-4): sem a confirmação da entrega, quem já recebeu com defeito não deve virar "desistência". */
  receivedHelp: "Já recebeu e o produto veio com defeito ou diferente do pedido?",
  cancelPosted: "O pedido já foi postado: use “Desistir da compra”.",
  /** Motivos de DESISTÊNCIA antes de receber: sem "chegou danificado"/"recebi um produto diferente" (só depois de receber) nem troca (não é desistência). */
  reasons: ["changed_mind", "incompatible", "other"],
} as const;

/** O que o CLIENTE lê (sem nota interna). */
export const STATUS_PUBLIC: Record<AfterSalesStatus, { label: string; hint: string }> = {
  open: { label: "Solicitação recebida", hint: "Recebemos sua solicitação. Em breve ela entra em análise." },
  under_review: { label: "Em análise", hint: "Nossa equipe está analisando. Você recebe um e-mail quando houver decisão." },
  approved: { label: "Aprovada", hint: "Sua solicitação foi aprovada. Vamos informar os próximos passos por e-mail." },
  rejected: { label: "Não aprovada", hint: "Sua solicitação não foi aprovada. Se precisar, fale com o atendimento." },
  completed: { label: "Concluída", hint: "O atendimento desta solicitação foi concluído." },
};

export const REASONS: Record<AfterSalesType, { code: string; label: string }[]> = {
  cancel: [
    { code: "changed_mind", label: "Desisti da compra" }, { code: "delay", label: "Demora no pagamento ou na preparação" },
    { code: "payment_issue", label: "Problema com o pagamento" }, { code: "wrong_product", label: "Comprei o item errado" }, { code: "other", label: "Outro motivo" },
  ],
  return: [
    // R-87 (decisão do dono): troca = motivo da devolução, combinada na análise (sem tipo novo)
    { code: "changed_mind", label: "Desistência" }, { code: "exchange", label: "Quero trocar o produto" }, { code: "wrong_product", label: "Recebi um produto diferente do pedido" },
    { code: "damaged", label: "Produto chegou danificado" }, { code: "incompatible", label: "Não é compatível com meu equipamento" }, { code: "other", label: "Outro motivo" },
  ],
};
/** Rótulo do motivo NO CONTEXTO do tipo ("changed_mind" é "Desisti da compra" no cancelamento e "Desistência" na devolução). */
export const reasonLabel = (type: string, code: string) => REASONS[type as AfterSalesType]?.find((r) => r.code === code)?.label ?? "Outro motivo";

export const afterSalesConfig = {
  detailsMax: 500,
  internalNoteMax: 2000,
  /** prazo INFORMATIVO do aviso público (dias corridos após o recebimento) */
  returnNoticeDays: 7,
  /** R-87: prazo do direito de arrependimento (CDC art. 49) — só para DESTACAR no painel; nenhuma automação de estorno */
  withdrawalDays: 7,
  /** solicitações criadas por cliente por hora (a idempotência já impede duplicatas por pedido/tipo) */
  rate: { perCustomer: { max: 10, windowMs: 60 * 60_000 } },
  /** Tópicos de ajuda do pedido (suporte contextual). Etapa 26: derivados da fonte única `config/support.ts`. */
  supportTopics: SUPPORT_CATEGORIES.filter((c) => c.orderContext).map(({ code, label }) => ({ code, label })),
} as const;
export type SupportTopic = SupportCategory;

/**
 * Rastreamento externo: SÓ transportadoras com URL pública conhecida e segura entram aqui (código validado por regex e
 * codificado; host fixo — sem open redirect). Vazio de propósito: nenhuma URL foi confirmada nesta etapa (Etapa 25).
 */
export const TRACKING_LINKS: { provider: RegExp; code: RegExp; url: (code: string) => string }[] = [];
