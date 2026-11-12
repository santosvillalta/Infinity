/**
 * E-mails das AVALIAÇÕES ao CLIENTE (PR 3 — desenho §8): convite "Como foi sua compra?" (um por pedido, D-7) e "o texto da sua avaliação
 * foi ocultado" (só o motivo da lista). NUNCA o texto da avaliação (R-120). Montado na hora do envio, lendo o estado atual.
 */
import { db } from "@/lib/db";
import { publicBaseUrl, renderEmail, type RenderedEmail } from "@/modules/notifications/email-layout";
import { loadEmailBrand } from "@/modules/notifications/email-brand";
import { hideReasonLabel } from "@config/product-feedback";
import { productReviewsEnabled } from "./flags";
import { storeDefaults } from "@config/store";

export const REVIEW_TEMPLATES = ["review_invite", "review_text_hidden"] as const;
export type ReviewTemplate = (typeof REVIEW_TEMPLATES)[number];
export const isReviewTemplate = (t: string): t is ReviewTemplate => (REVIEW_TEMPLATES as readonly string[]).includes(t);

export async function renderReviewNotice(template: ReviewTemplate, entityId: string): Promise<{ to: string; mail: RenderedEmail } | { error: "no_recipient" | "no_public_url" | "entity_missing" }> {
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" };
  if (template === "review_invite") {
    if (!(await productReviewsEnabled())) return { error: "entity_missing" };
    const o = await db.order.findUnique({ where: { id: entityId }, select: { number: true, status: true, placedWithoutAccount: true, customer: { select: { email: true, deletedAt: true } } } });
    if (!o || o.status === "cancelled" || o.placedWithoutAccount) return { error: "entity_missing" };
    if (!o.customer || o.customer.deletedAt || !o.customer.email) return { error: "no_recipient" };
    return { to: o.customer.email, mail: renderEmail({
      subject: "Como foi sua compra?", title: "Como foi sua compra?", brand: await loadEmailBrand(),
      paragraphs: [`Seu pedido nº ${o.number} foi entregue. Se quiser, conte para outros clientes o que achou dos produtos — leva um minuto.`,
        "Mandamos este convite uma vez só. Avaliar é opcional e não muda nada no seu pedido."],
      cta: { label: "Avaliar os produtos", href: `${base}/minha-conta/avaliacoes` },
      footer: `${storeDefaults.name} — convite único para avaliar a sua compra. Avaliar é opcional.` }) };
  }
  const r = await db.productReview.findUnique({ where: { id: entityId }, select: { status: true, textHiddenReason: true, customer: { select: { email: true, deletedAt: true } }, product: { select: { name: true } } } });
  if (!r || r.status !== "published" || !r.textHiddenReason) return { error: "entity_missing" };          // mostrado de novo antes do envio: não avisa
  if (!r.customer || r.customer.deletedAt || !r.customer.email) return { error: "no_recipient" };
  return { to: r.customer.email, mail: renderEmail({
    subject: "O texto da sua avaliação foi ocultado", title: "O texto da sua avaliação foi ocultado", brand: await loadEmailBrand(),
    paragraphs: [`O texto da avaliação que você fez sobre ${r.product.name} foi ocultado na loja.`, `Motivo: ${hideReasonLabel(r.textHiddenReason)}.`,
      "A sua nota continua valendo e aparecendo. Se quiser, edite o texto em \"Avaliações\" na sua conta: a equipe confere o texto novo antes de mostrar de novo."],
    cta: { label: "Ver minhas avaliações", href: `${base}/minha-conta/avaliacoes` },
    footer: `${storeDefaults.name} — aviso automático sobre a sua avaliação. O texto não vai no e-mail.` }) };
}
