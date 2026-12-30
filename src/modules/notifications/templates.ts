/**
 * TEMPLATES TRANSACIONAIS (Etapa 26) — um lugar só para o formato dos e-mails novos. Service decide O QUE avisar;
 * aqui só se monta o conteúdo (tudo ESCAPADO). Nunca recebem o corpo de mensagens do atendimento, nota interna, valores
 * internos ou dados de outra pessoa.
 * O VISUAL (marca Infinity, ~600 px, celular, modo escuro, texto, rodapé com contatos) mora em `email-layout.ts` — fonte única
 * de TODOS os e-mails da loja; o `renderEmail` abaixo é a mesma função, reexportada para quem já a importava daqui.
 */
import { categoryLabel } from "@config/support";
import { escapeHtml, publicBaseUrl, renderEmail, type EmailBrand, type RenderedEmail } from "./email-layout";
import { storeDefaults } from "@config/store";
import { brand } from "@config/brand-text";

export { escapeHtml, publicBaseUrl, renderEmail };
export type { RenderedEmail };

// ---------------------------------------------------------------- atendimento (contexto MÍNIMO: nº, assunto, link)
type CaseCtx = { number: string; category: string; orderNumber: string | null; link: string; brand?: EmailBrand };
const about = (c: CaseCtx) => `${categoryLabel(c.category).toLowerCase()}${c.orderNumber ? ` do pedido #${c.orderNumber}` : ""}`;
const SUPPORT_FOOTER = `${storeDefaults.name} — este é um aviso automático sobre o seu atendimento. Para responder, use a sua conta no site.`;

export const supportTemplates = {
  support_case_created: (c: CaseCtx) => renderEmail({
    subject: `Recebemos seu atendimento #${c.number}`, title: `Atendimento #${c.number} recebido`, brand: c.brand, footer: SUPPORT_FOOTER,
    paragraphs: [`Recebemos sua mensagem sobre ${about(c)}.`, `A equipe ${brand.name} responde pela sua conta — você recebe um aviso por e-mail quando houver resposta.`,
      "Você não precisa fazer nada agora. Se quiser acrescentar alguma informação, escreva na mesma conversa, pela sua conta."],
    cta: { label: "Acompanhar atendimento", href: c.link } }),
  support_reply: (c: CaseCtx & { resolved: boolean }) => renderEmail({
    subject: `Nova resposta no atendimento #${c.number}`, title: `A equipe ${brand.name} respondeu`, brand: c.brand, footer: SUPPORT_FOOTER,
    paragraphs: [`Há uma nova resposta no seu atendimento sobre ${about(c)}.`,
      c.resolved ? "A equipe também marcou o atendimento como resolvido. Se ainda precisar de ajuda, é só responder pela sua conta." : "Leia a resposta e continue a conversa pela sua conta.",
      "Por segurança, o texto da resposta não vai por e-mail: ele fica na sua conta."],
    cta: { label: "Ver resposta", href: c.link } }),
  support_case_resolved: (c: CaseCtx) => renderEmail({
    subject: `Atendimento #${c.number} resolvido`, title: `Atendimento #${c.number} resolvido`, brand: c.brand, footer: SUPPORT_FOOTER,
    paragraphs: [`Seu atendimento sobre ${about(c)} foi marcado como resolvido.`, "Se ainda precisar de ajuda, responda pela sua conta: o atendimento é reaberto.",
      "Se o problema voltar ou algo ficou sem resposta, responda na mesma conversa: o atendimento é reaberto e a equipe volta a ver."],
    cta: { label: "Ver atendimento", href: c.link } }),
} as const;
/**
 * "Falar com o cliente" — aviso da conversa INICIADA PELA LOJA. NUNCA leva o texto da mensagem (mesmo motivo do R-111/C1: um
 * e-mail digitado errado não entrega o conteúdo); só o vínculo e o link, que pede a conta ou o código (`viaCode`).
 */
export function staffConversationEmail(c: { kind: "quote" | "order" | "after_sales"; number: string; link: string; viaCode: boolean; afterSalesType?: "cancel" | "return"; brand?: EmailBrand }): RenderedEmail {
  // parte 2: a solicitação de pós-venda (`number` = o pedido dela) — sem o texto da conversa, como as outras variantes
  const sol = `a sua solicitação de ${c.afterSalesType === "cancel" ? "cancelamento" : "devolução"} do pedido nº ${c.number}`;
  const what = c.kind === "quote" ? `o seu orçamento nº ${c.number}` : c.kind === "after_sales" ? sol : `o seu pedido nº ${c.number}`;
  const body = c.kind === "quote"
    ? `A equipe que está preparando o seu orçamento nº ${c.number} precisa de mais algumas informações. Toque para ver a mensagem e responder.`
    : c.kind === "after_sales" ? `A equipe ${brand.of} enviou uma mensagem sobre ${sol}. Toque para ver a mensagem e responder.`
    : `A equipe ${brand.of} enviou uma mensagem sobre o seu pedido nº ${c.number}. Toque para ver a mensagem e responder.`;
  return renderEmail({
    subject: `Mensagem da equipe sobre ${what}`, title: `Você tem uma mensagem da equipe ${brand.name}`, brand: c.brand,
    blocks: [
      { kind: "p", text: body },
      { kind: "p", text: [{ b: "Por que você recebeu este e-mail?" }, ` A equipe ${brand.of} iniciou uma conversa sobre ${what}. Por segurança, a mensagem não vai neste e-mail: ela fica no site, na página que o botão abre.`] },
      ...(c.viaCode ? [{ kind: "p", text: "Para proteger seus dados, a página pede um código que enviamos para este e-mail." } as const] : []),
      { kind: "p", text: [{ b: "Se você não esperava esta mensagem," }, ` não clique no botão: acesse o site digitando o endereço no navegador e entre pela sua conta. ${brand.The} nunca pede sua senha nem dados de cartão por e-mail.`] },
      // M-1 da revisão do PR #79: a conversa da solicitação é o canal natural do estorno — o e-mail diz o que a Infinity NÃO faz nele
      ...(c.kind === "after_sales" ? [{ kind: "p", text: `Se o assunto for estorno: o estorno volta pelo mesmo meio de pagamento da compra, e ${brand.the} nunca cobra taxa nem pede Pix, depósito ou dados bancários para estornar.` } as const] : []),
    ],
    cta: { label: "Ver a mensagem", href: c.link },
    footer: `${storeDefaults.name} — aviso automático. A mensagem não vai no e-mail: para ler e responder, abra o link acima.`,
  });
}

export type SupportTemplate = keyof typeof supportTemplates | "staff_conversation";
