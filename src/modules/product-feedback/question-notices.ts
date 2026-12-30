/**
 * E-mails das PERGUNTAS PÚBLICAS ao CLIENTE (PR 2 — desenho §8): "Sua pergunta foi respondida" (link para o produto) e "Sua pergunta não
 * foi publicada" (só o motivo da lista). NUNCA o texto da pergunta nem da resposta (R-120: e-mail não carrega conteúdo).
 * Montado na hora do envio, lendo o estado atual; conta excluída ou sem e-mail = não envia.
 */
import { db } from "@/lib/db";
import { publicBaseUrl, renderEmail, type RenderedEmail } from "@/modules/notifications/email-layout";
import { loadEmailBrand } from "@/modules/notifications/email-brand";
import { rejectReasonLabel } from "@config/product-feedback";
import { storeDefaults } from "@config/store";
import { brand as brandText } from "@config/brand-text";

export const QUESTION_TEMPLATES = ["product_question_answered", "product_question_rejected"] as const;
export type QuestionTemplate = (typeof QUESTION_TEMPLATES)[number];
export const isQuestionTemplate = (t: string): t is QuestionTemplate => (QUESTION_TEMPLATES as readonly string[]).includes(t);

const FOOTER = `${storeDefaults.name} — aviso automático sobre a sua pergunta. O texto não vai no e-mail: ele fica na página do produto e na sua conta.`;

export async function renderQuestionNotice(template: QuestionTemplate, questionId: string): Promise<{ to: string; mail: RenderedEmail } | { error: "no_recipient" | "no_public_url" | "entity_missing" }> {
  const q = await db.productQuestion.findUnique({ where: { id: questionId }, select: { status: true, rejectReason: true,
    customer: { select: { email: true, deletedAt: true } }, product: { select: { name: true, slug: true, status: true, deletedAt: true } } } });
  if (!q) return { error: "entity_missing" };
  // estado mudou antes do envio (ex.: o cliente apagou, a equipe tirou da loja): não manda aviso que não vale mais
  if ((template === "product_question_answered" && q.status !== "published") || (template === "product_question_rejected" && q.status !== "rejected")) return { error: "entity_missing" };
  if (!q.customer || q.customer.deletedAt || !q.customer.email) return { error: "no_recipient" };
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" };
  const brand = await loadEmailBrand();
  const published = q.product.status === "active" && !q.product.deletedAt;
  if (template === "product_question_answered") return { to: q.customer.email, mail: renderEmail({
    subject: "Sua pergunta foi respondida", title: `${brandText.The} respondeu sua pergunta`, brand, footer: FOOTER,
    paragraphs: [`Respondemos a pergunta que você fez sobre ${q.product.name}. A pergunta e a resposta estão na página do produto, sem o seu nome.`,
      "Se quiser apagar a sua pergunta, é só abrir \"Perguntas\" na sua conta."],
    cta: published ? { label: "Ver a resposta", href: `${base}/p/${q.product.slug}#perguntas` } : { label: "Ver na minha conta", href: `${base}/minha-conta/perguntas` } }) };
  return { to: q.customer.email, mail: renderEmail({
    subject: "Sua pergunta não foi publicada", title: "Sua pergunta não foi publicada", brand, footer: FOOTER,
    paragraphs: [`A pergunta que você fez sobre ${q.product.name} não foi publicada na loja.`, `Motivo: ${rejectReasonLabel(q.rejectReason) ?? "fora das regras da loja"}.`,
      "Se ainda tiver dúvida, use \"Tire sua dúvida sobre este produto\" na página dele: é uma conversa particular com a equipe."],
    cta: { label: "Ver na minha conta", href: `${base}/minha-conta/perguntas` } }) };
}
