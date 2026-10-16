/**
 * TEMPLATES TRANSACIONAIS (Etapa 26) — um lugar só para o formato dos e-mails novos. Service decide O QUE avisar;
 * aqui só se monta texto simples + HTML mínimo (sem imagem, legível no celular, tudo ESCAPADO). Nunca recebem o corpo
 * de mensagens do atendimento, nota interna, valores internos ou dados de outra pessoa.
 * (Os e-mails anteriores à Etapa 26 continuam em notifications.service.ts — migrá-los é melhoria futura sem pressa.)
 */
import { env } from "@config/env";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { categoryLabel } from "@config/support";

export type RenderedEmail = { subject: string; text: string; html: string };

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Base pública dos links. Em produção, localhost/IP local = sem link (a entrega falha com código, nunca manda link quebrado). */
export function publicBaseUrl(): string | null {
  const raw = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  let host = "";
  try { host = new URL(raw).hostname; } catch { return null; }
  if (isProductionRuntime() && /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?)/i.test(host)) return null;
  return raw;
}

/** Layout único: título, parágrafos, botão de ação (link HTTPS/HTTP do próprio site) e rodapé fixo. */
export function renderEmail(p: { subject: string; title: string; paragraphs: string[]; cta?: { label: string; href: string }; footer?: string }): RenderedEmail {
  const footer = p.footer ?? "Infinity Technology — este é um aviso automático sobre o seu atendimento. Para responder, use a sua conta no site.";
  const text = [p.title, "", ...p.paragraphs.flatMap((x) => [x, ""]), ...(p.cta ? [`${p.cta.label}: ${p.cta.href}`, ""] : []), footer].join("\n");
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f7f7f5">`
    + `<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;color:#1f2328;line-height:1.5">`
    + `<p style="font-size:18px;font-weight:bold;margin:0 0 16px">${escapeHtml(p.title)}</p>`
    + p.paragraphs.map((x) => `<p style="margin:0 0 12px">${escapeHtml(x)}</p>`).join("")
    + (p.cta ? `<p style="margin:20px 0"><a href="${escapeHtml(p.cta.href)}" style="display:inline-block;background:#1f2328;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px">${escapeHtml(p.cta.label)}</a></p>`
      + `<p style="margin:0 0 12px;font-size:12px;color:#5b616b">Se o botão não abrir, copie o endereço: ${escapeHtml(p.cta.href)}</p>` : "")
    + `<p style="margin:24px 0 0;font-size:12px;color:#5b616b">${escapeHtml(footer)}</p></div></body></html>`;
  return { subject: p.subject, text, html };
}

// ---------------------------------------------------------------- atendimento (contexto MÍNIMO: nº, assunto, link)
type CaseCtx = { number: string; category: string; orderNumber: string | null; link: string };
const about = (c: CaseCtx) => `${categoryLabel(c.category).toLowerCase()}${c.orderNumber ? ` do pedido #${c.orderNumber}` : ""}`;

export const supportTemplates = {
  support_case_created: (c: CaseCtx) => renderEmail({
    subject: `Recebemos seu atendimento #${c.number}`, title: `Atendimento #${c.number} recebido`,
    paragraphs: [`Recebemos sua mensagem sobre ${about(c)}.`, "A equipe Infinity responde pela sua conta — você recebe um aviso por e-mail quando houver resposta."],
    cta: { label: "Acompanhar atendimento", href: c.link } }),
  support_reply: (c: CaseCtx & { resolved: boolean }) => renderEmail({
    subject: `Nova resposta no atendimento #${c.number}`, title: "A equipe Infinity respondeu",
    paragraphs: [`Há uma nova resposta no seu atendimento sobre ${about(c)}.`,
      c.resolved ? "A equipe também marcou o atendimento como resolvido. Se ainda precisar de ajuda, é só responder pela sua conta." : "Leia a resposta e continue a conversa pela sua conta."],
    cta: { label: "Ver resposta", href: c.link } }),
  support_case_resolved: (c: CaseCtx) => renderEmail({
    subject: `Atendimento #${c.number} resolvido`, title: `Atendimento #${c.number} resolvido`,
    paragraphs: [`Seu atendimento sobre ${about(c)} foi marcado como resolvido.`, "Se ainda precisar de ajuda, responda pela sua conta: o atendimento é reaberto."],
    cta: { label: "Ver atendimento", href: c.link } }),
} as const;
/**
 * "Falar com o cliente" — aviso da conversa INICIADA PELA LOJA. NUNCA leva o texto da mensagem (mesmo motivo do R-111/C1: um
 * e-mail digitado errado não entrega o conteúdo); só o vínculo e o link, que pede a conta ou o código (`viaCode`).
 */
export function staffConversationEmail(c: { kind: "quote" | "order" | "after_sales"; number: string; link: string; viaCode: boolean; afterSalesType?: "cancel" | "return" }): RenderedEmail {
  // parte 2: a solicitação de pós-venda (`number` = o pedido dela)
  const sol = `a sua solicitação de ${c.afterSalesType === "cancel" ? "cancelamento" : "devolução"} do pedido nº ${c.number}`;
  const what = c.kind === "quote" ? `o seu orçamento nº ${c.number}` : c.kind === "after_sales" ? sol : `o seu pedido nº ${c.number}`;
  const body = c.kind === "quote"
    ? `A equipe que está preparando o seu orçamento nº ${c.number} precisa de mais algumas informações. Toque para ver a mensagem e responder.`
    : c.kind === "after_sales" ? `A equipe da Infinity enviou uma mensagem sobre ${sol}. Toque para ver a mensagem e responder.`
    : `A equipe da Infinity enviou uma mensagem sobre o seu pedido nº ${c.number}. Toque para ver a mensagem e responder.`;
  return renderEmail({
    subject: `Mensagem da equipe sobre ${what}`, title: "Você tem uma mensagem da equipe Infinity",
    paragraphs: [body, ...(c.viaCode ? ["Para proteger seus dados, a página pede um código que enviamos para este e-mail."] : [])],
    cta: { label: "Ver a mensagem", href: c.link },
    footer: "Infinity Technology — aviso automático. A mensagem não vai no e-mail: para ler e responder, abra o link acima.",
  });
}

export type SupportTemplate = keyof typeof supportTemplates | "staff_conversation";
