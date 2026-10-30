/**
 * PERGUNTAS PÚBLICAS (PR 2) e AVALIAÇÕES (PR 3) da página do produto — limites, motivos e textos num lugar só.
 * Desenho aprovado pelo dono em 25/10/2026: docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md (§3.2, §4, §5, §6).
 * Valores de uma loja pequena; mudar é decisão do dono.
 */

/** Interruptor SEM deploy (§12): desligado por padrão. Desligado = nada na loja (seção, formulário) e nenhuma pergunta nova. */
export const PRODUCT_QUESTIONS_SETTING = "storefront.product_questions";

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
