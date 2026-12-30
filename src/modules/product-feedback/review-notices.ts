/**
 * E-mails das AVALIAÇÕES ao CLIENTE (PR 3 — desenho §8): convite "Como foi sua compra?" (um por pedido, D-7; R-218) e "o texto da sua avaliação
 * foi ocultado" (só o motivo da lista). NUNCA o texto da avaliação (R-120). Montado na hora do envio, lendo o estado atual.
 * O convite lista os produtos do pedido com um botão "Avaliar" por produto (link com token de uso único, vale 30 dias) e o link de descadastro.
 */
import { db } from "@/lib/db";
import { publicBaseUrl, renderEmail, type RenderedEmail } from "@/modules/notifications/email-layout";
import { loadEmailBrand } from "@/modules/notifications/email-brand";
import { hideReasonLabel } from "@config/product-feedback";
import { planInviteEmail } from "./review-invites.service";

export const REVIEW_TEMPLATES = ["review_invite", "review_text_hidden"] as const;
export type ReviewTemplate = (typeof REVIEW_TEMPLATES)[number];
export const isReviewTemplate = (t: string): t is ReviewTemplate => (REVIEW_TEMPLATES as readonly string[]).includes(t);

/** Foto do produto como endereço completo (o layout só aceita o próprio site ou a origem pública de imagens). */
const absolute = (base: string, url: string | null) => (url ? (url.startsWith("/") ? `${base}${url}` : url) : null);

/** `createdAt` = quando o aviso nasceu: os links do convite valem a partir DELE (r288 B2), então a mesma mensagem sai igual a cada tentativa. */
export async function renderReviewNotice(template: ReviewTemplate, entityId: string, createdAt?: Date): Promise<{ to: string; mail: RenderedEmail } | { error: "no_recipient" | "no_public_url" | "entity_missing" }> {
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" };
  if (template === "review_invite") {
    const plan = await planInviteEmail(entityId, new Date(), createdAt);
    if ("error" in plan) return { error: plan.error };
    const brand = await loadEmailBrand();
    const intro = plan.kind === "pickup" ? `Você retirou o pedido nº ${plan.orderNumber} na loja.`
      : plan.kind === "delivered" ? `Seu pedido nº ${plan.orderNumber} foi entregue.` : `Já faz alguns dias que enviamos o seu pedido nº ${plan.orderNumber}.`;
    // r230 M-1: 1 clique do próprio programa de e-mail (RFC 8058) — POST na rota da API; o GET dela só redireciona para a página de confirmação
    const unsubscribe = `${base}/api/avaliar/descadastro/${plan.optOutToken}`;
    const mail = renderEmail({
      subject: "Como foi sua compra?", title: "Como foi sua compra?", brand,
      blocks: [
        { kind: "lead", text: intro },
        { kind: "p", text: plan.products.length > 1 ? "Se quiser, conte para outros clientes o que achou de cada produto — leva um minuto." : "Se quiser, conte para outros clientes o que achou do produto — leva um minuto." },
        { kind: "items", photos: true, noQty: true, rows: plan.products.map((p) => ({ name: p.name, qty: 1, imageUrl: absolute(base, p.photo), action: { label: "Avaliar", href: `${base}/avaliar/${p.token}` } })) },
        { kind: "note", text: ["Mandamos este convite uma vez só. Avaliar é opcional e não muda nada no seu pedido. ", { a: "Não quero receber pedidos de avaliação", href: `${base}/avaliar/nao-quero/${plan.optOutToken}` }, "."] },
      ],
      footer: `${brand.name} — convite único para avaliar a sua compra.` });
    return { to: plan.to, mail: { ...mail, headers: { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } };
  }
  const r = await db.productReview.findUnique({ where: { id: entityId }, select: { status: true, textHiddenReason: true, customer: { select: { email: true, deletedAt: true } }, product: { select: { name: true } } } });
  if (!r || r.status !== "published" || !r.textHiddenReason) return { error: "entity_missing" };          // mostrado de novo antes do envio: não avisa
  if (!r.customer || r.customer.deletedAt || !r.customer.email) return { error: "no_recipient" };
  const brand = await loadEmailBrand();
  return { to: r.customer.email, mail: renderEmail({
    subject: "O texto da sua avaliação foi ocultado", title: "O texto da sua avaliação foi ocultado", brand,
    paragraphs: [`O texto da avaliação que você fez sobre ${r.product.name} foi ocultado na loja.`, `Motivo: ${hideReasonLabel(r.textHiddenReason)}.`,
      "A sua nota continua valendo e aparecendo. Se quiser, edite o texto em \"Avaliações\" na sua conta: a equipe confere o texto novo antes de mostrar de novo."],
    cta: { label: "Ver minhas avaliações", href: `${base}/minha-conta/avaliacoes` },
    footer: `${brand.name} — aviso automático sobre a sua avaliação. O texto não vai no e-mail.` }) };
}
