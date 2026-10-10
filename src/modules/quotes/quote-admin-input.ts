/**
 * Revisão do trilho (A5): estado do orçamento que o atendente VIU — campo oculto `from` de todo formulário do painel.
 * Sem ele, ou com valor desconhecido, a ação FALHA FECHADA (conflito → recarregar) em vez de seguir sem a conferência de
 * tela antiga: uma requisição montada à mão (ou um formulário esquecido) não pula a proteção do `expectedFrom`.
 */
import { ConflictError } from "@/lib/errors";
import { QuoteStatus } from "@/generated/prisma/enums";

const KNOWN = new Set<string>(Object.values(QuoteStatus));
const UNSEEN = "Não foi possível conferir a situação do orçamento que você viu. Recarregue a página e tente de novo.";

export function seenQuoteStatus(fd: FormData): { expectedFrom: QuoteStatus } {
  const from = String(fd.get("from") ?? "");
  if (!KNOWN.has(from)) throw new ConflictError(UNSEEN, "status");
  return { expectedFrom: from as QuoteStatus };
}
