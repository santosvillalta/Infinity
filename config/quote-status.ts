/** Máquina de estados do orçamento. O enum vem do Prisma (fonte única); aqui só as transições (mesmo padrão de order-status). */
import type { QuoteStatus } from "@/generated/prisma/enums";

export const quoteTransitions: Record<QuoteStatus, readonly QuoteStatus[]> = {
  new_: ["in_progress", "rejected", "expired"],
  in_progress: ["sent", "rejected", "expired"],
  sent: ["accepted", "rejected", "expired"],
  accepted: ["converted", "rejected", "expired"],
  // 26A: recusar é uma DECISÃO sem efeito externo (nem dinheiro, nem estoque, nem e-mail) → pode ser reconsiderada:
  // volta para análise, e a recusa antiga continua no histórico (auditoria). `converted` segue terminal (virou pedido).
  rejected: ["in_progress"],
  expired: ["in_progress"],
  converted: [],
};
export const canQuoteTransition = (from: QuoteStatus, to: QuoteStatus) => quoteTransitions[from].includes(to);
