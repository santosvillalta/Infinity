/**
 * Avisos por e-mail para o DONO (docs/03-funcionalidades/AVISO_DE_VENDA.md): NOVA VENDA (no mesmo ponto em que o pedido vira
 * pago e sai o "pagamento aprovado" ao cliente) e NOVO PEDIDO de orçamento/manutenção (opção, ligada por padrão).
 *  - Uma vez por evento: fila de avisos da Etapa 26 (`notification_deliveries`, `event_key` único + claim atômico + retry).
 *  - Chamado DEPOIS do commit e sempre em try/catch por quem chama: falha aqui nunca mexe em pedido, pagamento ou estoque.
 *  - Montado na hora do envio, lendo o estado atual. Do cliente, só cidade/UF; nunca nome, endereço, contato, documento ou
 *    texto livre (orçamento).
 */
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { getSetting } from "@/modules/settings/settings.service";
import { PRODUCT_THUMB_SELECT, toThumb } from "@/modules/orders/order-thumbs";
import { shipDeadline } from "@/modules/insights/insights.service";
import { groupByCode } from "@config/maintenance";
import { escapeHtml, publicBaseUrl, renderEmail, type RenderedEmail } from "./templates";

export const OWNER_SETTINGS = { email: "notifications.owner_email", quoteRequests: "notifications.owner_quote_requests" } as const;
export const OWNER_TEMPLATES = ["owner_sale", "owner_quote_request"] as const;
export type OwnerTemplate = (typeof OWNER_TEMPLATES)[number];
export const isOwnerTemplate = (t: string): t is OwnerTemplate => (OWNER_TEMPLATES as readonly string[]).includes(t);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** E-mail do dono para avisos (vazio, marcador "[CONFIGURAR…]" ou inválido = não envia). */
export async function ownerNoticeEmail(): Promise<string | null> {
  const v = String(await getSetting<string>(OWNER_SETTINGS.email, "") ?? "").trim();
  return v && !v.startsWith("[CONFIGURAR") && EMAIL.test(v) ? v.toLowerCase() : null;
}
/** Avisar também novos pedidos de orçamento e manutenção? Ligado por padrão (sem configuração = ligado). */
export async function ownerQuoteRequestsOn(): Promise<boolean> {
  return (await getSetting<unknown>(OWNER_SETTINGS.quoteRequests, true)) !== false;
}

// ------------------------------------------------------------------ montagem (pura; exportada para teste)
export type SaleView = {
  number: string; deadline: Date | null; totalCents: number; shipping: string | null; city: string | null; uf: string | null; adminUrl: string;
  items: { name: string; option: string | null; quantity: number; unitPriceCents: number; totalCents: number; photoUrl: string | null }[];
};
export type QuoteRequestView = { kind: "products" | "maintenance"; number: string; adminUrl: string;
  /** `name: null` = item descrito pelo cliente (o texto livre não vai no e-mail) */
  items: { name: string | null; quantity: number }[]; issueGroups: string[]; photos: number };

const brl = (c: number) => formatBRL(c).replace(/\s/g, " ");
const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

export function saleNoticeEmail(v: SaleView): RenderedEmail {
  const subject = v.deadline ? `Nova venda nº ${v.number} — prepare o pacote e despache até ${ddmm(v.deadline)}` : `Nova venda nº ${v.number} — prepare o pacote`;
  const lines = v.items.map((i) => `${i.quantity} × ${i.name}${i.option ? ` (${i.option})` : ""} — ${brl(i.unitPriceCents)} cada — ${brl(i.totalCents)}`);
  const where = v.city ? `${v.city}${v.uf ? `/${v.uf}` : ""}` : "não informado";
  const rows = v.items.map((i) => `<tr>`
    + `<td style="padding:8px 8px 8px 0;vertical-align:top;width:64px">${i.photoUrl
      ? `<img src="${escapeHtml(i.photoUrl)}" alt="" width="64" height="64" style="display:block;width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid #e3e3df">`
      : `<div style="width:64px;height:64px;border-radius:8px;border:1px dashed #c8c8c2;color:#8a8f98;font-size:11px;line-height:64px;text-align:center">sem foto</div>`}</td>`
    + `<td style="padding:8px 0;vertical-align:top"><b>${escapeHtml(i.name)}</b>${i.option ? `<br><span style="color:#5b616b">${escapeHtml(i.option)}</span>` : ""}`
    + `<br><span style="color:#5b616b">${i.quantity} × ${escapeHtml(brl(i.unitPriceCents))}</span></td>`
    + `<td style="padding:8px 0 8px 8px;vertical-align:top;text-align:right;white-space:nowrap">${escapeHtml(brl(i.totalCents))}</td></tr>`).join("");
  const html = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 12px">${rows}</table>`
    + `<p style="margin:0 0 6px"><b>Total do pedido: ${escapeHtml(brl(v.totalCents))}</b></p>`
    + `<p style="margin:0 0 6px">Frete: ${escapeHtml(v.shipping ?? "a combinar")}</p>`
    + `<p style="margin:0 0 12px">Destino: ${escapeHtml(where)} <span style="color:#5b616b">(endereço completo no painel)</span></p>`;
  return renderEmail({
    subject, title: `Nova venda nº ${v.number}`,
    paragraphs: [v.deadline ? `Pagamento confirmado. Prepare o pacote e despache até ${ddmm(v.deadline)}.` : "Pagamento confirmado. Prepare o pacote para o envio."],
    extra: { html, text: [...lines, "", `Total do pedido: ${brl(v.totalCents)}`, `Frete: ${v.shipping ?? "a combinar"}`, `Destino: ${where} (endereço completo no painel)`] },
    cta: { label: "Ver pedido no painel", href: v.adminUrl },
    footer: "Infinity Technology — aviso automático de venda para a loja. Dados do cliente ficam no painel.",
  });
}

export function quoteRequestNoticeEmail(v: QuoteRequestView): RenderedEmail {
  const what = v.kind === "maintenance" ? "manutenção" : "orçamento";
  const lines = [
    ...v.items.map((i) => `${i.quantity} × ${i.name ?? "item descrito pelo cliente"}`),
    ...(v.issueGroups.length ? [`Defeitos marcados: ${v.issueGroups.join(", ")}`] : []),
    ...(v.kind === "maintenance" ? [v.photos === 0 ? "sem fotos" : v.photos === 1 ? "1 foto" : `${v.photos} fotos`] : []),
  ];
  return renderEmail({
    subject: `Novo pedido de ${what} nº ${v.number}`, title: `Novo pedido de ${what} nº ${v.number}`,
    paragraphs: ["Um cliente pediu pelo site. Contato e detalhes estão no painel.", ...lines],
    cta: { label: "Ver no painel", href: v.adminUrl },
    footer: "Infinity Technology — aviso automático para a loja. Dados do cliente ficam no painel.",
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

/** NOVA VENDA — chamado no ponto do "pagamento aprovado" ao cliente (pedido pago e atendível). Sem e-mail do dono → nada. */
export async function notifyOwnerSale(orderId: string) {
  if (!(await ownerNoticeEmail())) return { queued: false };
  return enqueueOwner(`owner.sale:${orderId}`, "owner_sale", "order", orderId);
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
  const to = await ownerNoticeEmail();
  if (!to) return { error: "no_recipient" };
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" };
  const abs = (u: string | null) => (!u ? null : /^https?:\/\//i.test(u) ? u : `${base}${u.startsWith("/") ? u : `/${u}`}`);
  if (template === "owner_sale") {
    const o = await db.order.findUnique({ where: { id: entityId }, select: { id: true, number: true, status: true, paidAt: true, totalCents: true, shippingSelected: true, shippingAddress: true,
      items: { select: { nameSnapshot: true, offerLabelSnapshot: true, quantity: true, unitPriceCents: true, totalCents: true, product: { select: { leadTimeDays: true, ...PRODUCT_THUMB_SELECT } } } } } });
    if (!o || !["paid", "preparing"].includes(o.status)) return { error: "entity_missing" };
    const fallback = await getSetting<number>("shipping.default_lead_time_days", 0);
    const deadline = await shipDeadline(o.paidAt, o.items.map((i) => i.product.leadTimeDays), fallback);
    const ship = o.shippingSelected as { displayName?: string; serviceName?: string; provider?: string } | null;
    const addr = (o.shippingAddress ?? {}) as { city?: string; state?: string };
    return { to, mail: saleNoticeEmail({ number: String(o.number), deadline, totalCents: o.totalCents, shipping: ship?.displayName ?? ship?.serviceName ?? null,
      city: addr.city ?? null, uf: addr.state ?? null, adminUrl: `${base}/admin/pedidos/${o.id}`,
      items: o.items.map((i) => ({ name: i.nameSnapshot, option: i.offerLabelSnapshot, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents, photoUrl: abs(toThumb(i.product).url) })) }) };
  }
  const q = await db.quote.findUnique({ where: { id: entityId }, select: { id: true, number: true, kind: true,
    items: { select: { description: true, quantity: true, productId: true } }, issues: { select: { groupCode: true } }, attachments: { select: { id: true } } } });
  if (!q) return { error: "entity_missing" };
  const maintenance = q.kind === "maintenance";
  return { to, mail: quoteRequestNoticeEmail({ kind: maintenance ? "maintenance" : "products", number: String(q.number), adminUrl: `${base}/admin/orcamentos/${q.id}`,
    // manutenção: o item é fixo do servidor (sem valor para o dono) — vão os grupos de defeito e quantas fotos
    items: maintenance ? [] : q.items.map((i) => ({ name: i.productId ? i.description : null, quantity: i.quantity })),
    issueGroups: [...new Set(q.issues.map((i) => groupByCode(i.groupCode)?.label ?? i.groupCode))], photos: q.attachments.length }) };
}
