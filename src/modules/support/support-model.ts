/**
 * ATENDIMENTO — regras PURAS (sem banco): texto seguro, leitura/não lida, efeito de cada mensagem no estado, decisão de
 * notificação e assunto gerado pelo servidor. Testado em `__tests__/support-model.test.ts`.
 */
import { categoryLabel, PRODUCT_QUESTION, supportConfig, type SupportStatus } from "@config/support";
import { brand } from "@config/brand-text";

/**
 * Texto de mensagem: TEXTO SIMPLES. Remove controles (menos quebra de linha/tab), caracteres de direção (bidi — usados
 * para disfarçar texto) e zero-width; normaliza quebras. `<`, `>`, `&` e "javascript:" ficam como TEXTO — a tela escapa
 * (React) e nada é renderizado como HTML/Markdown/link. Retorna null se sobrar menos que o mínimo.
 */
export function cleanMessage(raw: unknown, max: number = supportConfig.messageMax): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (s.length < supportConfig.messageMin || s.length > max) return null;
  return s;
}

/** Há algo novo para quem lê? (último do OUTRO lado depois da última leitura). */
export function hasUnread(lastFromOtherSide: Date | null | undefined, lastRead: Date | null | undefined): boolean {
  if (!lastFromOtherSide) return false;
  return !lastRead || lastFromOtherSide.getTime() > lastRead.getTime();
}

/** Cliente escreveu: sempre volta para a equipe; se estava resolvido, REABRE (política simples, documentada). */
export function onCustomerMessage(status: SupportStatus): { to: SupportStatus; reopened: boolean } {
  return { to: "waiting_staff", reopened: status === "resolved" };
}

/**
 * 26A.2 — relógio da equipe quando o CLIENTE escreve: se a equipe já devia resposta, a espera CONTINUA (mensagens
 * seguidas não zeram o tempo — nem escondem atraso, nem viram forma de "furar a fila"); senão começa agora.
 */
export function waitingSinceOnCustomerMessage(status: SupportStatus, current: Date | null, now: Date): Date {
  return status === "waiting_staff" && current ? current : now;
}

/** Equipe respondeu: aguarda o cliente — ou fica resolvido quando a pessoa marcou "responder e resolver". */
export function onStaffReply(resolveAfter: boolean): { to: SupportStatus } {
  return { to: resolveAfter ? "resolved" : "waiting_customer" };
}

/**
 * E-mail de "nova resposta": um por resposta, MAS sem empilhar avisos que a pessoa ainda não viu. Se já houve aviso de
 * resposta e o cliente não abriu o atendimento desde então, a nova resposta não gera outro e-mail (ela aparece na conta).
 */
export function shouldNotifyCustomer(previousNotifiedAt: Date | null | undefined, customerLastReadAt: Date | null | undefined): boolean {
  if (!previousNotifiedAt) return true;
  return !!customerLastReadAt && customerLastReadAt.getTime() >= previousNotifiedAt.getTime();
}

export type StaffNoticeReason = "first" | "customer_replied" | "unseen_after_gap" | "within_gap" | "seen";
/**
 * "Falar com o cliente" (§3 do doc): aviso por e-mail da conversa INICIADA PELA LOJA. Primeira mensagem avisa; o cliente
 * respondeu depois do último aviso → avisa (a contagem recomeça); senão, só com 12 h desde o último aviso E o cliente sem ter
 * visto a conversa desde ele. Viu e não respondeu → não avisa (leitura literal da regra; ponto aberto para o dono).
 */
export function staffNoticeDecision(p: { lastNoticeAt: Date | null; lastCustomerMessageAt: Date | null; customerLastReadAt: Date | null; now: Date }): { notify: boolean; reason: StaffNoticeReason } {
  if (!p.lastNoticeAt) return { notify: true, reason: "first" };
  const last = p.lastNoticeAt.getTime();
  if (p.lastCustomerMessageAt && p.lastCustomerMessageAt.getTime() > last) return { notify: true, reason: "customer_replied" };
  if (p.now.getTime() - last < supportConfig.staffConversation.noticeGapHours * 3_600_000) return { notify: false, reason: "within_gap" };
  if (p.customerLastReadAt && p.customerLastReadAt.getTime() >= last) return { notify: false, reason: "seen" };
  return { notify: true, reason: "unseen_after_gap" };
}

/**
 * M-3 da revisão do PR #62: aviso FIXO em toda página de conversa com a loja (bloco do pedido/orçamento e conversa pela conta) —
 * o texto da equipe aparece numa página legítima, então quem tomar uma sessão da equipe não pode usar a página para golpe.
 */
export const STAFF_CONVERSATION_SAFETY_NOTE = `${brand.The} nunca pede senha, código de acesso ou pagamento por aqui. Pagamento, só no checkout do site. `
  // M-1 da revisão do PR #79: a conversa da solicitação é o canal natural do estorno — o que a Infinity NÃO faz nele
  + `O estorno volta pelo mesmo meio de pagamento da compra: ${brand.the} nunca cobra taxa nem pede Pix, depósito ou dados bancários para estornar ou devolver.`;

/** Assunto da conversa iniciada pela loja (gerado no servidor): "Orçamento #3", "Pedido #8". */
export function staffConversationSubject(kind: "quote" | "order" | "after_sales", number: string, afterSalesType?: "cancel" | "return"): string {
  if (kind === "after_sales") return `${afterSalesType === "cancel" ? "Cancelamento" : "Devolução"} do pedido #${number}`;
  return kind === "quote" ? `Orçamento #${number}` : `Pedido #${number}`;
}

/** Assunto gerado no servidor (sem texto livre): "Entrega · Pedido #123", "Devolução do pedido #123", "Manutenção de painel". */
export function subjectFor(category: string, orderNumber: string | null, isReturn = false): string {
  if (isReturn && orderNumber) return `Devolução do pedido #${orderNumber}`;
  return orderNumber ? `${categoryLabel(category)} · Pedido #${orderNumber}` : categoryLabel(category);
}

/** Assunto da dúvida sobre produto (gerado no servidor): "Dúvida sobre <nome>", cortado no limite do banco (CHECK 1–160). */
export function productQuestionSubject(productName: string): string {
  const { subjectPrefix, subjectMax } = PRODUCT_QUESTION;
  const name = productName.replace(/\s+/g, " ").trim() || "produto";
  const full = `${subjectPrefix}${name}`;
  return full.length > subjectMax ? `${full.slice(0, subjectMax - 1).trimEnd()}…` : full;
}

/**
 * Chave do aviso "nova dúvida sobre produto" ao DONO: uma por HORA (UTC) — revisão do #141. A 1ª dúvida da hora gera o e-mail; as seguintes
 * ficam só no Atendimento (badge/fila). `event_key` único na fila = no máximo 1 e-mail por hora, entre processos e reinícios.
 */
export const ownerDoubtHourKey = (now: Date) => `owner.product_doubt:${now.toISOString().slice(0, 13)}`;

/** Trecho curto da última mensagem (só painel). */
export function snippet(body: string, max: number = supportConfig.snippetMax): string {
  const one = body.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Textos das mensagens de SISTEMA (só eventos úteis). O texto vem daqui, nunca do usuário. */
export const SYSTEM_TEXT: Record<string, string> = {
  reopened_by_customer: "Atendimento reaberto pela sua nova mensagem.",
  reopened_by_staff: "Atendimento reaberto pela equipe.",
  resolved: "Atendimento marcado como resolvido.",
};
