/**
 * Avisos por e-mail para o DONO (docs/03-funcionalidades/AVISO_DE_VENDA.md): NOVA VENDA (no mesmo ponto em que o pedido vira
 * pago e sai o "pagamento aprovado" ao cliente) e NOVO PEDIDO de orçamento/manutenção (opção, ligada por padrão).
 *  - Uma vez por evento: fila de avisos da Etapa 26 (`notification_deliveries`, `event_key` único + claim atômico + retry).
 *  - Venda ao dono e ao parceiro: gravada logo DEPOIS do commit do pagamento (`order-notices.ts`, R-241 B-2/r291; a tarefa completa o que faltar) e enviada em seguida; falha de envio
 *    nunca mexe em pedido, pagamento ou estoque. `notifyOwnerSale` (chamada direta pós-commit) continua para reparo e testes, com as mesmas chaves.
 *  - Montado na hora do envio, lendo o estado atual. Do cliente, só cidade/UF; nunca nome, endereço, contato, documento ou
 *    texto livre (orçamento).
 *  - Layout ÚNICO do #68 (blocos, sem HTML cru) e textos explicativos (docs/03-funcionalidades/AVISO_DE_VENDA.md §10): o que aconteceu,
 *    o que fazer agora, de onde vem o prazo, por que o cliente não aparece, onde ver. Aviso interno: SEM os contatos de Empresa no rodapé.
 */
import { db } from "@/lib/db";
import { PICKUP_EXPRESS_PROVIDER } from "@config/pickup-express";
import { pickupClosedDates, pickupSchedule } from "@/modules/pickup-express";
import { formatBRL } from "@/lib/money";
import { getSetting } from "@/modules/settings/settings.service";
import { PRODUCT_THUMB_SELECT, toThumb } from "@/modules/orders/order-thumbs";
import { groupByCode } from "@config/maintenance";
import { loadEmailBrand } from "./email-brand";
import { publicBaseUrl, renderEmail, type EmailBlock, type EmailBrand, type RenderedEmail } from "./email-layout";
import { storeDefaults } from "@config/store";

export const OWNER_SETTINGS = { email: "notifications.owner_email", quoteRequests: "notifications.owner_quote_requests" } as const;
/** `owner_product_doubt`: dúvida nova pela página do produto (enfileirada pelo Atendimento, na transação da conversa). */
/** `owner_partner_sale` (Arq 51): venda PAGA que veio do link de um parceiro — vai ao e-mail do parceiro no painel (vazio = e-mail de avisos). */
export const OWNER_TEMPLATES = ["owner_sale", "owner_quote_request", "owner_product_doubt", "owner_product_question", "owner_ml_sale", "owner_ml_sale_cancelled", "owner_partner_sale"] as const;
export type OwnerTemplate = (typeof OWNER_TEMPLATES)[number];
export const isOwnerTemplate = (t: string): t is OwnerTemplate => (OWNER_TEMPLATES as readonly string[]).includes(t);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** E-mail do dono para avisos (vazio, marcador "[CONFIGURAR…]" ou inválido = não envia). */
export async function ownerNoticeEmail(client?: Parameters<typeof getSetting>[2]): Promise<string | null> {
  const v = String(await getSetting<string>(OWNER_SETTINGS.email, "", client) ?? "").trim();
  return v && !v.startsWith("[CONFIGURAR") && EMAIL.test(v) ? v.toLowerCase() : null;
}
/** Avisar também novos pedidos de orçamento e manutenção? Ligado por padrão (sem configuração = ligado). */
export async function ownerQuoteRequestsOn(): Promise<boolean> {
  return (await getSetting<unknown>(OWNER_SETTINGS.quoteRequests, true)) !== false;
}

// ------------------------------------------------------------------ montagem (pura; exportada para teste)
export type SaleView = {
  /** Retirada expressa: quando o motorista pode chegar ("a partir de 14h40"); `null`/ausente = venda comum. */
  pickupWhen?: string | null;
  number: string; deadline: Date | null; totalCents: number; shipping: string | null; city: string | null; uf: string | null; adminUrl: string;
  items: { name: string; option: string | null; quantity: number; unitPriceCents: number; totalCents: number; photoUrl: string | null }[];
};
export type QuoteRequestView = { kind: "products" | "maintenance"; number: string; adminUrl: string;
  /** `name: null` = item descrito pelo cliente (o texto livre não vai no e-mail) */
  items: { name: string | null; quantity: number }[]; issueGroups: string[]; photos: number };

const brl = (c: number) => formatBRL(c).replace(/\s/g, " ");
const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

const bold = (text: string) => ({ b: text });
const para = (...text: (string | { b: string })[]): EmailBlock => ({ kind: "p", text });
const SALE_FOOTER = `${storeDefaults.name} — aviso automático de venda para a loja. Dados do cliente ficam no painel.`;
const NOTICE_FOOTER = `${storeDefaults.name} — aviso automático para a loja. Dados do cliente ficam no painel.`;

/** `brand`: a marca SEM contatos de Empresa (aviso interno; sem marca informada, o layout usa a padrão, também sem contatos). */
export function saleNoticeEmail(v: SaleView, brand?: EmailBrand): RenderedEmail {
  // retirada expressa (plano §4.1): o aviso é o gatilho do dono — diz quando o motorista pode chegar; nunca leva o código
  if (v.pickupWhen) return renderEmail({
    subject: `⚡ Retirada expressa nº ${v.number} — cliente pode chegar ${v.pickupWhen}`, title: `⚡ Retirada expressa nº ${v.number}`, brand,
    blocks: [
      para(`Pagamento confirmado. O motorista do cliente pode chegar ${v.pickupWhen}.`),
      para(bold("O que fazer agora:"), " separe os itens abaixo. Quando o motorista chegar, peça o número do pedido e o código, digite o código no painel (botão abaixo) e só então entregue. Sem código, a peça não sai."),
      { kind: "items", photos: true,
        rows: v.items.map((i) => ({ name: i.name, option: i.option, qty: i.quantity, unit: `${brl(i.unitPriceCents)} cada`, amount: brl(i.totalCents), imageUrl: i.photoUrl })),
        totals: [{ label: "Total do pedido", value: brl(v.totalCents), strong: true }] },
    ],
    cta: { label: "Ver pedido no painel", href: v.adminUrl },
    footer: SALE_FOOTER,
  });
  const subject = v.deadline ? `Nova venda nº ${v.number} — prepare o pacote e despache até ${ddmm(v.deadline)}` : `Nova venda nº ${v.number} — prepare o pacote`;
  const where = v.city ? `${v.city}${v.uf ? `/${v.uf}` : ""}` : "não informado";
  return renderEmail({
    subject, title: `Nova venda nº ${v.number}`, brand,
    blocks: [
      para(v.deadline ? `Pagamento confirmado. Prepare o pacote e despache até ${ddmm(v.deadline)}.` : "Pagamento confirmado. Prepare o pacote para o envio."),
      para(bold("O que fazer agora:"), " separe e embale os itens abaixo, poste o pacote e registre o envio no painel (botão abaixo). O cliente só recebe o aviso de envio quando o pedido for marcado como enviado."),
      ...(v.deadline ? [para(bold("De onde vem o prazo:"), " é o prazo de despacho do produto (ou o padrão da loja), em dias úteis a partir do pagamento.")] : []),
      { kind: "items", photos: true,
        rows: v.items.map((i) => ({ name: i.name, option: i.option, qty: i.quantity, unit: `${brl(i.unitPriceCents)} cada`, amount: brl(i.totalCents), imageUrl: i.photoUrl })),
        totals: [{ label: "Total do pedido", value: brl(v.totalCents), strong: true }] },
      { kind: "facts", rows: [{ label: "Frete", value: v.shipping ?? "a combinar" }, { label: "Destino", value: `${where} (endereço completo no painel)` }] },
      para(bold("Por que o cliente não aparece aqui?"), " Por segurança, o nome, endereço e contato do cliente ficam no pedido, no painel — este e-mail só leva o que você precisa para separar o pacote."),
    ],
    cta: { label: "Ver pedido no painel", href: v.adminUrl },
    footer: SALE_FOOTER,
  });
}

/** Venda pelo link de parceiro (Arq 51). Sem NENHUM dado do cliente (nem cidade): o destinatário pode ser de fora da loja. */
export type PartnerSaleView = { partnerName: string; number: string; subtotalCents: number; discountCents: number; partnerDiscount: boolean; shippingCents: number;
  totalCents: number; itemCount: number; adminUrl: string | null };
export function partnerSaleNoticeEmail(v: PartnerSaleView, brand?: EmailBrand): RenderedEmail {
  const discount = v.partnerDiscount ? `Desconto parceiro ${v.partnerName}` : "Desconto (outro cupom, no lugar do desconto do parceiro)";
  return renderEmail({
    subject: `Venda pelo link ${v.partnerName}: pedido nº ${v.number}`, title: `Venda pelo link ${v.partnerName}`, brand,
    blocks: [
      para(`Pagamento confirmado de um pedido que veio pelo link do parceiro ${v.partnerName}.`),
      { kind: "facts", rows: [
        { label: "Pedido", value: `nº ${v.number} (${v.itemCount} ${v.itemCount === 1 ? "item" : "itens"})` },
        { label: "Produtos", value: brl(v.subtotalCents) },
        ...(v.discountCents > 0 ? [{ label: discount, value: `−${brl(v.discountCents)}` }] : []),
        { label: "Frete", value: v.shippingCents > 0 ? brl(v.shippingCents) : "grátis ou a combinar" },
        { label: "Total pago", value: brl(v.totalCents) },
      ] },
      ...(!v.partnerDiscount ? [para(bold("Por que sem o desconto do parceiro?"), v.discountCents > 0 ? " O cliente digitou um cupom com desconto maior que o do parceiro." : " O cliente digitou um cupom de frete grátis, e o frete era maior que o desconto do parceiro.", " Vale um desconto por pedido, sempre o maior. A venda continua contando como vinda do link.")] : []),
      para(bold("Por que o cliente não aparece aqui?"), " Por segurança, este aviso não leva nome, endereço, cidade nem contato do cliente."),
    ],
    ...(v.adminUrl ? { cta: { label: "Ver pedido no painel", href: v.adminUrl } } : {}),
    footer: `${storeDefaults.name} — aviso automático de venda pelo link de parceiro.`,
  });
}

export function quoteRequestNoticeEmail(v: QuoteRequestView, brand?: EmailBrand): RenderedEmail {
  const what = v.kind === "maintenance" ? "manutenção" : "orçamento";
  const fotos = v.photos === 0 ? "sem fotos" : v.photos === 1 ? "1 foto" : `${v.photos} fotos`;
  const facts = [...(v.issueGroups.length ? [{ label: "Defeitos marcados", value: v.issueGroups.join(", ") }] : []), ...(v.kind === "maintenance" ? [{ label: "Fotos", value: fotos }] : [])];
  return renderEmail({
    subject: `Novo pedido de ${what} nº ${v.number}`, title: `Novo pedido de ${what} nº ${v.number}`, brand,
    blocks: [
      para(`Um cliente pediu ${v.kind === "maintenance" ? "uma" : "um"} ${what} pelo site.`),
      para(bold("O que fazer agora:"), " abra o pedido no painel (botão abaixo), confira o que o cliente pediu e responda."),
      ...(v.items.length ? [{ kind: "items", rows: v.items.map((i) => ({ name: i.name ?? "item descrito pelo cliente", qty: i.quantity })) } as EmailBlock] : []),
      ...(facts.length ? [{ kind: "facts", rows: facts } as EmailBlock] : []),
      para(bold("Por que o cliente não aparece aqui?"), " O nome, e-mail, telefone e a mensagem do cliente ficam no pedido, no painel."),
    ],
    cta: { label: "Ver no painel", href: v.adminUrl },
    footer: NOTICE_FOOTER,
  });
}

export type ProductDoubtView = { caseNumber: string; productName: string; sku: string; adminUrl: string };

/** Dúvida nova sobre um produto. SEM o texto da dúvida e sem dado do cliente (mesma regra do R-120): o dono lê no painel. */
export function productDoubtNoticeEmail(v: ProductDoubtView, brand?: EmailBrand): RenderedEmail {
  return renderEmail({
    subject: `Nova dúvida sobre um produto — atendimento nº ${v.caseNumber}`, title: "Nova dúvida sobre um produto", brand,
    blocks: [
      para("Um cliente perguntou sobre um produto pela página da loja. A conversa já está em Mensagens › Conversas, ligada ao produto."),
      { kind: "facts", rows: [{ label: "Produto", value: v.productName }, { label: "Código", value: v.sku }, { label: "Atendimento", value: `nº ${v.caseNumber}` }] },
      para(bold("O que fazer agora:"), " abra a conversa no painel (botão abaixo), leia a dúvida e responda por lá. O cliente recebe o aviso da resposta por e-mail."),
      para(bold("Chegaram outras?"), " Mandamos no máximo um aviso por hora. Se outras dúvidas chegarem nesse tempo, elas aparecem em Mensagens › Conversas, no painel (assunto \"Produto\"), sem novo e-mail."),
      para(bold("Por que a dúvida não aparece aqui?"), " Por segurança, o texto do cliente e os dados dele ficam só no painel."),
    ],
    cta: { label: "Responder no painel", href: v.adminUrl },
    footer: NOTICE_FOOTER,
  });
}

/**
 * VENDA NO MERCADO LIVRE (PR D da Etapa 1 do ML — MERCADO_LIVRE_INTEGRACAO.md §22; pedido do dono de 12/11/2026). Só o que o dono precisa
 * para separar o pacote: itens, quantidades, valor informado pelo ML, tipo de envio e o APELIDO do comprador no ML (R-166 — nada de
 * nome, documento, telefone, e-mail ou endereço). O botão leva à tela "Vendas do Mercado Livre" no painel (o layout só aceita links do
 * próprio site — anti-phishing); o número da venda no ML vai em texto. O dinheiro dessa venda está no Mercado Livre.
 */
export type MlSaleView = {
  /** números das vendas no ML (um carrinho = vários) */ orderNumbers: string[]; packId: string | null;
  soldAt: Date | null; buyerNickname: string | null; shipping: string | null; panelUrl: string;
  items: { title: string; quantity: number; unitPriceCents: number; totalCents: number; storeSku: string | null }[];
  /** null = desconhecido (nunca zero inventado) */ totalCents: number | null;
  /** r231 M-1: algum pedido do grupo veio com item sem preço — "confira no ML" */ incomplete?: boolean;
  /** r231 M-2: no e-mail de cancelamento, os outros pedidos do carrinho que CONTINUAM pagos */ remaining?: string[];
};
const hhmm = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const ML_FOOTER = `${storeDefaults.name} — aviso automático de venda no Mercado Livre. O dinheiro desta venda fica no Mercado Livre.`;

export function mlSaleNoticeEmail(v: MlSaleView, brand?: EmailBrand): RenderedEmail {
  const first = v.items[0]?.title ?? "item";
  const more = v.items.length > 1 ? ` e mais ${v.items.length - 1}` : "";
  return renderEmail({
    subject: `Nova venda no Mercado Livre — ${first.slice(0, 60)}${more}${v.totalCents != null ? ` (${brl(v.totalCents)})` : " (total desconhecido)"}`,
    title: "Nova venda no Mercado Livre", brand,
    blocks: [
      para(`Você vendeu no Mercado Livre${v.soldAt ? ` (${hhmm(v.soldAt)})` : ""}: ${v.packId ? `carrinho nº ${v.packId} (${v.orderNumbers.length} ${v.orderNumbers.length === 1 ? "pedido" : "pedidos"})` : `venda nº ${v.orderNumbers[0] ?? "—"}`}. O pagamento já foi aprovado pelo Mercado Livre.`),
      ...(v.incomplete ? [para(bold("Atenção:"), " um item chegou sem preço. O total abaixo está marcado como desconhecido — confira o valor no Mercado Livre.")] : []),
      para(bold("O que fazer agora:"), " separe e embale os itens abaixo e siga o envio pelo Mercado Livre (etiqueta, prazo e mensagens ficam lá)."),
      { kind: "items", rows: v.items.map((i) => ({ name: i.title, option: i.storeSku ? `produto da loja: ${i.storeSku}` : "sem produto da loja ligado", qty: i.quantity,
        unit: `${brl(i.unitPriceCents)} cada`, amount: brl(i.totalCents) })),
        totals: [{ label: "Total dos itens", value: v.totalCents != null ? brl(v.totalCents) : "desconhecido", strong: true }] },
      { kind: "facts", rows: [
        { label: "Envio", value: v.shipping ?? "não informado pelo Mercado Livre" },
        { label: "Prazo de despacho", value: "veja na venda, no Mercado Livre" },
        { label: "Comprador", value: v.buyerNickname ? `${v.buyerNickname} (apelido no Mercado Livre)` : "não informado" },
        { label: "No Mercado Livre", value: v.orderNumbers.map((n) => `venda nº ${n}`).join(", ") },
      ] },
      para(bold("Por que o comprador não aparece aqui?"), " Por segurança, nome, endereço e contato ficam só no Mercado Livre. Este e-mail leva o que você precisa para separar o pacote."),
      para(bold("Chegaram muitas?"), " Mandamos no máximo alguns e-mails por hora; as outras vendas aparecem na tela Vendas do Mercado Livre, no painel. Para desligar este aviso: Integrações › Mercado Livre."),
    ],
    cta: { label: "Ver vendas do Mercado Livre no painel", href: v.panelUrl },
    footer: ML_FOOTER,
  });
}

/** Venda do ML cancelada DEPOIS de avisada: aviso curto para não separar o pacote à toa. */
export function mlSaleCancelledNoticeEmail(v: Pick<MlSaleView, "orderNumbers" | "packId" | "panelUrl"> & { remaining?: string[] }, brand?: EmailBrand): RenderedEmail {
  const order = v.orderNumbers[0] ?? "—";
  const rest = v.remaining ?? [];
  // r231 M-2: cancelou UM pedido de um carrinho que ainda tem outros pagos ⇒ "os outros continuam valendo" (nunca "não envie" o carrinho inteiro)
  if (v.packId && rest.length > 0) return renderEmail({
    subject: `Pedido cancelado no Mercado Livre — o pedido nº ${order} do carrinho nº ${v.packId}`, title: "Pedido cancelado no Mercado Livre", brand,
    blocks: [
      para(`O pedido nº ${order} do carrinho nº ${v.packId} foi cancelado no Mercado Livre.`),
      para(bold("Os outros continuam valendo:"), ` ${rest.map((n) => `pedido nº ${n}`).join(", ")}. Só deixe de enviar o que era do pedido cancelado; confira os itens de cada pedido na tela de vendas.`),
    ],
    cta: { label: "Ver vendas do Mercado Livre no painel", href: v.panelUrl },
    footer: ML_FOOTER,
  });
  return renderEmail({
    subject: `Venda cancelada no Mercado Livre — ${v.packId ? `carrinho nº ${v.packId}` : `venda nº ${order}`}`, title: "Venda cancelada no Mercado Livre", brand,
    blocks: [
      para(`A ${v.packId ? `última venda paga do carrinho nº ${v.packId} (pedido nº ${order})` : `venda nº ${order}`}, que avisamos, foi cancelada no Mercado Livre.`),
      para(bold("O que fazer agora:"), " se ainda não despachou, não envie. Devolução, estorno e mediação continuam no Mercado Livre — a loja não mexe no dinheiro dessa venda."),
    ],
    cta: { label: "Ver vendas do Mercado Livre no painel", href: v.panelUrl },
    footer: ML_FOOTER,
  });
}

/** Pergunta pública nova (PR 2): no máximo um aviso por hora; sem o texto e sem dado do cliente. */
export function productQuestionNoticeEmail(v: { productName: string; sku: string; adminUrl: string }, brand?: EmailBrand): RenderedEmail {
  return renderEmail({
    subject: "Nova pergunta para responder na loja", title: "Nova pergunta para responder", brand,
    blocks: [
      para("Um cliente fez uma pergunta pública na página de um produto. Ela só aparece na loja depois que você responder."),
      { kind: "facts", rows: [{ label: "Produto", value: v.productName }, { label: "Código", value: v.sku }] },
      para(bold("O que fazer agora:"), " abra Perguntas no painel (botão abaixo), leia e escolha: responder e publicar, responder em particular ou recusar."),
      para(bold("Chegaram outras?"), " Mandamos no máximo um aviso por hora. As outras perguntas desse tempo aparecem na mesma fila do painel, sem novo e-mail."),
      para(bold("Por que a pergunta não aparece aqui?"), " Por segurança, o texto do cliente e os dados dele ficam só no painel."),
    ],
    cta: { label: "Ver perguntas no painel", href: v.adminUrl },
    footer: NOTICE_FOOTER,
  });
}

// ------------------------------------------------------------------ fila (uma vez por evento)
async function enqueueOwner(eventKey: string, template: OwnerTemplate, entityType: "order" | "quote", entityId: string) {
  const now = new Date();
  await db.notificationDelivery.createMany({ data: [{ eventKey, template, entityType, entityId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now }], skipDuplicates: true });
  const d = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { id: true, status: true } });
  if (d && d.status !== "sent") { const { deliver } = await import("./deliveries.service"); await deliver(d.id); }   // claim atômico: nunca duplica
  return { queued: !!d };
}

/**
 * NOVA VENDA — chamado no ponto do "pagamento aprovado" ao cliente (pedido pago e atendível). Sem e-mail do dono → sem o aviso de venda.
 * Arq 51: pedido que veio do link de um parceiro com o aviso LIGADO → também o aviso do parceiro (outra chave: um de cada, nunca dois iguais).
 */
export async function notifyOwnerSale(orderId: string) {
  const owner = await ownerNoticeEmail();
  const sale = owner ? await enqueueOwner(`owner.sale:${orderId}`, "owner_sale", "order", orderId) : { queued: false };
  const o = await db.order.findUnique({ where: { id: orderId }, select: { partner: { select: { notifyEnabled: true, notifyEmail: true } } } });
  if (o?.partner?.notifyEnabled && (o.partner.notifyEmail || owner)) await enqueueOwner(`owner.partner_sale:${orderId}`, "owner_partner_sale", "order", orderId);
  return sale;
}

/** NOVO PEDIDO de orçamento/manutenção feito pelo SITE. Opção desligada ou sem e-mail → nada. */
export async function notifyOwnerQuoteRequest(quoteId: string) {
  if (!(await ownerNoticeEmail()) || !(await ownerQuoteRequestsOn())) return { queued: false };
  return enqueueOwner(`owner.quote_request:${quoteId}`, "owner_quote_request", "quote", quoteId);
}

// ------------------------------------------------------------------ entrega (chamada pela fila)
type Rendered = { to: string; mail: RenderedEmail } | { error: "no_recipient" | "no_public_url" | "entity_missing" };

/** Monta o aviso na hora do envio (estado atual). Venda que deixou de valer (cancelada/estornada antes do envio) não sai. */
export async function renderOwnerNotice(template: OwnerTemplate, entityId: string): Promise<Rendered> {
  const owner = await ownerNoticeEmail();
  const base = publicBaseUrl();
  if (template === "owner_partner_sale") return renderPartnerSale(entityId, owner, base);
  const to = owner;
  if (!to) return { error: "no_recipient" };
  if (!base) return { error: "no_public_url" };
  const brand = await loadEmailBrand({ contacts: false });                       // aviso interno: sem o WhatsApp/e-mail de Empresa no rodapé
  const abs = (u: string | null) => (!u ? null : /^https?:\/\//i.test(u) ? u : `${base}${u.startsWith("/") ? u : `/${u}`}`);
  if (template === "owner_sale") {
    const o = await db.order.findUnique({ where: { id: entityId }, select: { id: true, number: true, status: true, paidAt: true, totalCents: true, shippingSelected: true, shippingAddress: true,
      items: { select: { nameSnapshot: true, offerLabelSnapshot: true, quantity: true, unitPriceCents: true, totalCents: true, product: { select: { leadTimeDays: true, ...PRODUCT_THUMB_SELECT } } } } } });
    if (!o || !["paid", "preparing"].includes(o.status)) return { error: "entity_missing" };
    const fallback = await getSetting<number>("shipping.default_lead_time_days", 0);
    // import tardio: `insights.service` puxa o suporte e a conta do cliente (ciclo com `ops/readiness` → layout dos e-mails, trazido pelo #68)
    const { shipDeadline } = await import("@/modules/insights/insights.service");
    const deadline = await shipDeadline(o.paidAt, o.items.map((i) => i.product.leadTimeDays), fallback);
    const ship = o.shippingSelected as { displayName?: string; serviceName?: string; provider?: string } | null;
    const addr = (o.shippingAddress ?? {}) as { city?: string; state?: string };
    const when = ship?.provider === PICKUP_EXPRESS_PROVIDER && o.paidAt ? pickupSchedule(o.paidAt, new Date(), undefined, await pickupClosedDates()) : null;
    const pickupWhen = !when ? null : when.open ? `a partir de ${when.readyFromLabel ?? "agora"}` : when.nextOpenLabel;
    return { to, mail: saleNoticeEmail({ number: String(o.number), pickupWhen, deadline, totalCents: o.totalCents, shipping: ship?.displayName ?? ship?.serviceName ?? null,
      city: addr.city ?? null, uf: addr.state ?? null, adminUrl: `${base}/admin/pedidos/${o.id}`,
      items: o.items.map((i) => ({ name: i.nameSnapshot, option: i.offerLabelSnapshot, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents, photoUrl: abs(toThumb(i.product).url) })) }, brand) };
  }
  if (template === "owner_ml_sale" || template === "owner_ml_sale_cancelled") {
    // import tardio: o espelho do ML é do módulo marketplace (montado na hora do envio, com o carrinho inteiro)
    const { loadMlSaleView } = await import("@/modules/marketplace/ml-sale-notices.service");
    const v = await loadMlSaleView(entityId, template === "owner_ml_sale" ? "sale" : "cancelled");
    if (!v) return { error: "entity_missing" };
    return { to, mail: template === "owner_ml_sale" ? mlSaleNoticeEmail(v, brand) : mlSaleCancelledNoticeEmail(v, brand) };
  }
  if (template === "owner_product_question") {
    const q = await db.productQuestion.findUnique({ where: { id: entityId }, select: { product: { select: { name: true, sku: true } } } });
    if (!q) return { error: "entity_missing" };
    return { to, mail: productQuestionNoticeEmail({ productName: q.product.name, sku: q.product.sku, adminUrl: `${base}/admin/perguntas` }, brand) };
  }
  if (template === "owner_product_doubt") {
    const c = await db.supportCase.findUnique({ where: { id: entityId }, select: { number: true, origin: true, product: { select: { name: true, sku: true } } } });
    if (!c || c.origin !== "product" || !c.product) return { error: "entity_missing" };
    return { to, mail: productDoubtNoticeEmail({ caseNumber: String(c.number), productName: c.product.name, sku: c.product.sku, adminUrl: `${base}/admin/atendimento/${c.number}` }, brand) };
  }
  const q = await db.quote.findUnique({ where: { id: entityId }, select: { id: true, number: true, kind: true,
    items: { select: { description: true, quantity: true, productId: true } }, issues: { select: { groupCode: true } }, attachments: { select: { id: true } } } });
  if (!q) return { error: "entity_missing" };
  const maintenance = q.kind === "maintenance";
  return { to, mail: quoteRequestNoticeEmail({ kind: maintenance ? "maintenance" : "products", number: String(q.number), adminUrl: `${base}/admin/orcamentos/${q.id}`,
    // manutenção: o item é fixo do servidor (sem valor para o dono) — vão os grupos de defeito e quantas fotos
    items: maintenance ? [] : q.items.map((i) => ({ name: i.productId ? i.description : null, quantity: i.quantity })),
    issueGroups: [...new Set(q.issues.map((i) => groupByCode(i.groupCode)?.label ?? i.groupCode))], photos: q.attachments.length }, brand) };
}

/**
 * Arq 51: aviso de venda do parceiro, montado na hora do envio. Só sai com o pedido pago/preparando (cancelado ou estornado antes = não sai),
 * com o aviso do parceiro ainda LIGADO e com destinatário (e-mail do parceiro; vazio = e-mail de avisos da loja). O botão do painel só vai
 * quando o destinatário é o e-mail da loja (quem é de fora não entra no painel).
 */
async function renderPartnerSale(orderId: string, owner: string | null, base: string | null): Promise<Rendered> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, status: true, subtotalCents: true, discountCents: true, shippingCents: true, totalCents: true,
    partnerName: true, partnerDiscount: true, partner: { select: { notifyEnabled: true, notifyEmail: true } }, _count: { select: { items: true } } } });
  if (!o || !o.partner || !o.partnerName || !["paid", "preparing"].includes(o.status)) return { error: "entity_missing" };
  const to = o.partner.notifyEnabled ? (o.partner.notifyEmail ?? owner) : null;
  if (!to) return { error: "no_recipient" };
  const brand = await loadEmailBrand({ contacts: false });
  const adminUrl = base && owner && to === owner ? `${base}/admin/pedidos/${o.id}` : null;
  return { to, mail: partnerSaleNoticeEmail({ partnerName: o.partnerName, number: String(o.number), subtotalCents: o.subtotalCents, discountCents: o.discountCents,
    partnerDiscount: o.partnerDiscount, shippingCents: o.shippingCents, totalCents: o.totalCents, itemCount: o._count.items, adminUrl }, brand) };
}

// ------------------------------------------------------------------ LGPD, PR-L3 (R-08 §15): avisos de privacidade ao dono
export type PrivacyOwnerNotice = "deletion_blocked" | "deletion_held" | "email_change_contested" | "email_change_reverted";
/** Monta o aviso SEM dado pessoal (nem nome, nem e-mail): só o que aconteceu e onde agir. Exportado para teste e para as capturas. */
export function privacyOwnerNoticeEmail(kind: PrivacyOwnerNotice, brand?: EmailBrand): RenderedEmail {
  if (kind === "deletion_blocked") return renderEmail({
    subject: "Exclusão de conta bloqueada (LGPD)", title: "Uma exclusão de conta não foi concluída", brand, footer: NOTICE_FOOTER,
    blocks: [
      para("Um cliente pediu, pela conta, para excluir os dados. Na data marcada (7 dias depois do pedido), ainda havia pedido, pagamento, devolução ou conversa em andamento, então a exclusão NÃO foi feita e nada foi apagado."),
      para(bold("O que fazer:"), " o cliente já recebeu um e-mail explicando. Quando o que está em andamento terminar, ele pode pedir de novo. Se ele procurar o atendimento, o técnico vê os motivos com `pnpm ops:privacy-anonymize` (prévia, sem apagar nada)."),
      para(bold("Por que o cliente não aparece aqui?"), " Por segurança, este aviso não leva nome nem e-mail."),
    ] });
  // R-08 §15.10: a exclusão vencida de uma conta com troca de e-mail ainda aberta — nada foi apagado e NENHUM e-mail foi ao cliente
  if (kind === "deletion_held") return renderEmail({
    subject: "Exclusão de conta segura por troca de e-mail (LGPD)", title: "Uma exclusão de conta foi segurada", brand, footer: NOTICE_FOOTER,
    blocks: [
      para("Na data marcada para excluir uma conta, ela tinha uma troca de e-mail ainda aberta (no prazo do link \"Não fui eu\" ou contestada). Por segurança, a exclusão NÃO foi feita e nada foi apagado: quem trocou o e-mail pode não ser o dono da conta."),
      para(bold("O que fazer:"), " nenhum e-mail foi ao cliente (o e-mail atual da conta pode ser de quem trocou). Se alguém procurar o atendimento, confirme a identidade pelo e-mail ANTIGO antes de qualquer coisa. A auditoria `privacy.deletion.blocked` e `customer.email_change*` mostram qual conta."),
      para(bold("Por que o cliente não aparece aqui?"), " Por segurança, este aviso não leva nome nem e-mail."),
    ] });
  if (kind === "email_change_reverted") return renderEmail({
    subject: "Troca de e-mail desfeita (\"Não fui eu\")", title: "Um cliente desfez uma troca de e-mail da conta", brand, footer: NOTICE_FOOTER,
    blocks: [
      para("Um cliente usou o link \"Não fui eu\" do e-mail antigo: a troca de e-mail da conta foi desfeita, todas as sessões foram encerradas, a senha foi apagada e uma exclusão pendente (se havia) foi cancelada."),
      para(bold("O que fazer:"), " normalmente nada. Se a pessoa do e-mail novo procurar o atendimento dizendo que a troca era dela, confira a identidade pelo e-mail antigo antes de mexer na conta. A auditoria `customer.email_change_reverted` mostra qual conta."),
      para(bold("Por que o cliente não aparece aqui?"), " Por segurança, este aviso não leva nome nem e-mail."),
    ] });
  return renderEmail({
    subject: "Troca de e-mail contestada (LGPD)", title: "Um cliente disse \"não fui eu\" numa troca de e-mail", brand, footer: NOTICE_FOOTER,
    blocks: [
      para("Um cliente usou o link \"Não fui eu\" depois de uma troca de e-mail da conta, mas não deu para desfazer sozinho (o e-mail antigo já estava em uso por outro cadastro, ou a conta já tinha trocado de e-mail de novo), então a troca NÃO foi desfeita automaticamente."),
      para(bold("O que já foi feito:"), " todas as sessões dessa conta foram encerradas e uma exclusão pendente (se havia) foi cancelada. Enquanto a troca estiver contestada, a conta não consegue pedir a exclusão."),
      para(bold("O que fazer:"), " quando o cliente procurar o atendimento, confirme a identidade dele pelo e-mail antigo e peça ao técnico para corrigir o e-mail da conta. A auditoria `customer.email_change_contested` mostra qual conta."),
      para(bold("Por que o cliente não aparece aqui?"), " Por segurança, este aviso não leva nome nem e-mail."),
    ] });
}
/** Envio direto (sem fila: é raro e não tem entidade de pedido); sem e-mail de avisos configurado, não faz nada. Nunca lança. */
export async function sendPrivacyOwnerNotice(kind: PrivacyOwnerNotice): Promise<boolean> {
  try {
    const to = await ownerNoticeEmail();
    if (!to) return false;
    const { getEmailSender } = await import("./notifications.service");
    await getEmailSender().send({ to, ...privacyOwnerNoticeEmail(kind, await loadEmailBrand({ contacts: false })) });
    return true;
  } catch (e) { console.warn(`[e-mail] falha ao avisar o dono (${kind}): ${(e as Error)?.name ?? "erro"}`); return false; }
}
