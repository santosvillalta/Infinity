import { quoteStatusLabels } from "@config/labels";

/** Rótulos dos estados do orçamento (compartilhados entre a lista e o detalhe). */
export const LABEL: Record<string, string> = { new_: "Novos", in_progress: "Em análise", sent: "Enviados", accepted: "Aceitos", rejected: "Recusados", expired: "Expirados", converted: "Convertidos" };

/** Histórico em linguagem humana (o código técnico fica no título, para quem precisa). */
const HISTORY: Record<string, string> = {
  "quote.requested": "Cliente pediu o orçamento", "quote.maintenance_requested": "Cliente pediu orçamento de manutenção", "quote.item.added": "Item adicionado",
  "quote.item.updated": "Item alterado (quantidade/preço)", "quote.item.removed": "Item removido", "quote.terms.updated": "Condições alteradas (desconto, frete, validade, nota)",
  "quote.converted": "Convertido em pedido", "quote.status.expired": "Expirou",
  // B-10: aviso ao cliente no envio
  "email.sent.quote_notice": "Aviso por e-mail enviado ao cliente", "email.failed": "Falha no aviso por e-mail",
  // revisão do PR #55 (BAIXA-2): interruptor da consulta fechado → o aviso não sai
  "email.skipped.quote_notice": "Aviso por e-mail não enviado (consulta do site fechada)",
};
export const historyLabel = (a: string) => HISTORY[a] ?? (a.startsWith("quote.status.") ? `Situação: ${quoteStatusLabels[a.slice(13)]?.label ?? a.slice(13)}` : a);
