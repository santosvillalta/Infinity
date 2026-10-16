/**
 * TEMPLATES TRANSACIONAIS (Etapa 26) — um lugar só para o formato dos e-mails novos. Service decide O QUE avisar;
 * aqui só se monta o conteúdo (tudo ESCAPADO). Nunca recebem o corpo de mensagens do atendimento, nota interna, valores
 * internos ou dados de outra pessoa.
 * O VISUAL (marca Infinity, ~600 px, celular, modo escuro, texto, rodapé com contatos) mora em `email-layout.ts` — fonte única
 * de TODOS os e-mails da loja; o `renderEmail` abaixo é a mesma função, reexportada para quem já a importava daqui.
 */
import { categoryLabel } from "@config/support";
import { escapeHtml, publicBaseUrl, renderEmail, type EmailBrand, type RenderedEmail } from "./email-layout";

export { escapeHtml, publicBaseUrl, renderEmail };
export type { RenderedEmail };

// ---------------------------------------------------------------- atendimento (contexto MÍNIMO: nº, assunto, link)
type CaseCtx = { number: string; category: string; orderNumber: string | null; link: string; brand?: EmailBrand };
const about = (c: CaseCtx) => `${categoryLabel(c.category).toLowerCase()}${c.orderNumber ? ` do pedido #${c.orderNumber}` : ""}`;
const SUPPORT_FOOTER = "Infinity Technology — este é um aviso automático sobre o seu atendimento. Para responder, use a sua conta no site.";

export const supportTemplates = {
  support_case_created: (c: CaseCtx) => renderEmail({
    subject: `Recebemos seu atendimento #${c.number}`, title: `Atendimento #${c.number} recebido`, brand: c.brand, footer: SUPPORT_FOOTER,
    paragraphs: [`Recebemos sua mensagem sobre ${about(c)}.`, "A equipe Infinity responde pela sua conta — você recebe um aviso por e-mail quando houver resposta."],
    cta: { label: "Acompanhar atendimento", href: c.link } }),
  support_reply: (c: CaseCtx & { resolved: boolean }) => renderEmail({
    subject: `Nova resposta no atendimento #${c.number}`, title: "A equipe Infinity respondeu", brand: c.brand, footer: SUPPORT_FOOTER,
    paragraphs: [`Há uma nova resposta no seu atendimento sobre ${about(c)}.`,
      c.resolved ? "A equipe também marcou o atendimento como resolvido. Se ainda precisar de ajuda, é só responder pela sua conta." : "Leia a resposta e continue a conversa pela sua conta."],
    cta: { label: "Ver resposta", href: c.link } }),
  support_case_resolved: (c: CaseCtx) => renderEmail({
    subject: `Atendimento #${c.number} resolvido`, title: `Atendimento #${c.number} resolvido`, brand: c.brand, footer: SUPPORT_FOOTER,
    paragraphs: [`Seu atendimento sobre ${about(c)} foi marcado como resolvido.`, "Se ainda precisar de ajuda, responda pela sua conta: o atendimento é reaberto."],
    cta: { label: "Ver atendimento", href: c.link } }),
} as const;
export type SupportTemplate = keyof typeof supportTemplates;
