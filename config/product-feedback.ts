/**
 * PERGUNTAS PÚBLICAS (PR 2) e AVALIAÇÕES (PR 3) da página do produto — limites, motivos e textos num lugar só.
 * Desenho aprovado pelo dono em 25/10/2026: docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md (§3.2, §4, §5, §6).
 * Valores de uma loja pequena; mudar é decisão do dono.
 */

/** Interruptor SEM deploy (§12): desligado por padrão. Desligado = nada na loja (seção, formulário) e nenhuma pergunta nova. */
export const PRODUCT_QUESTIONS_SETTING = "storefront.product_questions";
/** B-1 da revisão do #171: o texto da pergunta levada ao particular fica SÓ na conversa do Atendimento; aqui sobra este marcador. */
export const QUESTION_MOVED_TEXT = "[pergunta levada para a conversa particular]";

export const productQuestions = {
  /** texto da pergunta (depois de limpar controles e espaços) */
  bodyMin: 10,
  bodyMax: 500,
  /** resposta da equipe (pública) */
  answerMin: 2,
  answerMax: 1000,
  /** por cliente: memória (rajada) + banco (vale entre processos e reinícios) */
  rate: { perHour: { max: 5, windowMs: 60 * 60_000 }, perDayDb: 15, pendingPerProductDb: 3 },
  /** teto da fila da loja toda: protege a caixa do dono e o banco de uma enxurrada */
  maxPendingStore: 300,
  /** vitrine: quantas aparecem de cara e por página em "Ver todas" */
  showFirst: 5,
  pageSize: 20,
  /** painel */
  queuePageSize: 25,
  /** guarda (§6): texto da pergunta recusada, tirada da loja ou levada ao particular é apagado depois disto */
  retentionDays: 90,
} as const;

/** Motivos FECHADOS de recusa/retirada (§5). O cliente vê o rótulo; o texto da pergunta nunca vai no e-mail. */
export const QUESTION_REJECT_REASONS = [
  { code: "personal_data", label: "Tem dado pessoal (telefone, e-mail, endereço, documento)" },
  { code: "offensive", label: "Ofensa ou palavrão" },
  { code: "spam", label: "Propaganda, link ou spam" },
  { code: "off_topic", label: "Não é uma pergunta sobre o produto" },
  { code: "duplicate", label: "Pergunta repetida" },
] as const;
export type QuestionRejectReason = (typeof QUESTION_REJECT_REASONS)[number]["code"];
export const QUESTION_REJECT_CODES = QUESTION_REJECT_REASONS.map((r) => r.code) as unknown as readonly [QuestionRejectReason, ...QuestionRejectReason[]];
export const rejectReasonLabel = (code: string | null | undefined) => QUESTION_REJECT_REASONS.find((r) => r.code === code)?.label ?? null;

/**
 * Situações da pergunta. Só `published` aparece na loja. `private` = levada para uma conversa particular do Atendimento.
 * `removed` = apagada pelo próprio cliente (ou pela exclusão da conta). `unpublished` = tirada da loja pela equipe, com motivo.
 */
export const QUESTION_STATUSES = ["pending", "published", "private", "rejected", "removed", "unpublished"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** O que o CLIENTE vê na conta dele (nunca motivo interno além do rótulo fechado). */
export const QUESTION_STATUS_CUSTOMER: Record<QuestionStatus, string> = {
  pending: "Aguardando resposta da Infinity",
  published: "Respondida e publicada",
  private: "Respondida em particular (veja no Atendimento)",
  rejected: "Não publicada",
  removed: "Apagada",
  unpublished: "Tirada da loja",
};

/**
 * Palavrões (pt-BR), comparados como PALAVRA INTEIRA, sem acento e sem caixa (`text-guard.ts`). Lista curta de propósito: o que
 * escapar fica com a moderação (a pergunta só vai ao ar depois da resposta; a avaliação pode ter o texto oculto com motivo).
 */
export const PROFANITY = [
  "porra", "caralho", "merda", "bosta", "puta", "puto", "putaria", "fdp", "vsf", "pqp", "cacete", "buceta", "cu", "cuzao", "arrombado",
  "arrombada", "viado", "otario", "otaria", "babaca", "idiota", "imbecil", "corno", "vagabundo", "vagabunda", "desgracado", "desgracada", "foder", "fodase", "foda",
] as const;

// ================================================================================================ AVALIAÇÕES (PR 3 — desenho §3.3, §5, §6)
/** Interruptor SEM deploy (§12): desligado por padrão. Desligado = nada na loja, nos dados do Google, nem avaliação nova, nem convite. */
export const PRODUCT_REVIEWS_SETTING = "storefront.product_reviews";
/** Convite por e-mail (R-218): interruptor PRÓPRIO, desligado por padrão — só envia com as avaliações ligadas E este ligado. Ao ligar, grava o instante em
 *  `...since`: só pedidos entregues (ou enviados, sem data de entrega) DEPOIS dele recebem convite — nunca pedido antigo em massa. */
export const REVIEW_INVITES_SETTING = "storefront.review_invites";
export const REVIEW_INVITES_SINCE_SETTING = "storefront.review_invites_since";

export const productReviews = {
  bodyMax: 1000,
  replyMin: 2,
  replyMax: 1000,
  /** quem pode avaliar: até N dias depois da 1ª entrega conhecida (D-6: devolvido/estornado também pode) */
  windowDays: 365,
  /** convite por e-mail (D-7): uma vez por pedido, N dias depois da entrega (depois do prazo de arrependimento) */
  inviteAfterDays: 7,
  /** convites por rodada do job (o resto fica para a próxima) */
  inviteBatch: 50,
  /** sem data de entrega conhecida: N dias depois do ENVIO (postagem) — o e-mail não diz "entregue" */
  inviteFallbackAfterShipDays: 10,
  /** o convite só sai até N dias depois do dia marcado (job parado não convida compra antiga) */
  inviteWindowDays: 30,
  /** validade do link de avaliar (uso único por pedido + produto) */
  inviteTokenDays: 30,
  /** produtos por e-mail (pedido enorme não vira e-mail enorme) */
  inviteMaxProducts: 8,
  /** limites por cliente: rajada (memória) e no BANCO (criar + editar por dia) */
  rate: { perHour: { max: 10, windowMs: 60 * 60_000 }, writesPerDayDb: 10 },
  /** vitrine e painel */
  showFirst: 5,
  pageSize: 20,
  queuePageSize: 25,
  /** dados para o Google (JSON-LD): quantas avaliações com texto vão junto da nota média */
  jsonLdReviews: 5,
  /** guarda (§6): texto oculto é apagado depois disto */
  hiddenTextRetentionMonths: 24,
} as const;

/** Notas: rótulo de cada estrela (rádio com texto — teclado e leitor de tela). */
export const RATING_LABELS = ["Péssimo", "Ruim", "Regular", "Bom", "Excelente"] as const;

/** Motivos FECHADOS para ocultar SÓ o texto (§5). Nota baixa, crítica ao produto, ao prazo ou ao atendimento NÃO são motivo. */
export const REVIEW_HIDE_REASONS = [
  { code: "personal_data", label: "Tem dado pessoal (telefone, e-mail, endereço, documento)", public: "dado pessoal" },
  { code: "offensive", label: "Ofensa ou palavrão", public: "ofensa" },
  { code: "spam", label: "Propaganda, link ou spam", public: "propaganda" },
  { code: "off_topic", label: "Não fala do produto", public: "assunto fora do produto" },
] as const;
export type ReviewHideReason = (typeof REVIEW_HIDE_REASONS)[number]["code"];
export const REVIEW_HIDE_CODES = REVIEW_HIDE_REASONS.map((r) => r.code) as unknown as readonly [ReviewHideReason, ...ReviewHideReason[]];
export const hideReasonLabel = (code: string | null | undefined) => REVIEW_HIDE_REASONS.find((r) => r.code === code)?.label ?? null;
export const hideReasonPublic = (code: string | null | undefined) => REVIEW_HIDE_REASONS.find((r) => r.code === code)?.public ?? null;
/** Nome mostrado quando o cliente escolhe ficar sem nome, ou não tem nome na conta, ou excluiu a conta. */
export const REVIEW_ANON_NAME = "Cliente da Infinity";
