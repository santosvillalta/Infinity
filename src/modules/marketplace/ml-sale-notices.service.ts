/**
 * AVISO AO DONO "Nova venda no Mercado Livre" (PR D da Etapa 1 do ML — MERCADO_LIVRE_INTEGRACAO.md §22). Pedido do dono (12/11/2026):
 * "o mercado livre nao tem me avisado no momento que eu tenho uma venda, entao quero que voce me envie notificação quando eu venda algo".
 *  - Dispara quando um pedido do ML passa a PAGO no espelho (aviso/webhook ou leitura periódica) — independente do `autoRegisterSales`.
 *  - 1 e-mail por venda: o carrinho (`pack_id`) agrupa; chave única na fila de avisos (`notification_deliveries.event_key`) + claim
 *    atômico da entrega = idempotente (aviso repetido, duas leituras, dois workers).
 *  - Sem e-mail em massa: venda paga ANTES da conexão (1ª leitura) ou há mais de 48 h (achada tarde) não avisa; teto por hora.
 *  - Interruptor próprio (`notifications.owner_ml_sales`), LIGADO por padrão (o dono pediu); sem e-mail de avisos configurado = nada.
 *  - Cancelada depois de avisada ⇒ e-mail curto "venda cancelada".
 *  - Chamado DEPOIS do commit do espelho e sempre protegido: falha aqui nunca desfaz nem atrasa a leitura do ML.
 * Do comprador, só o apelido (R-166). Nenhum dinheiro é movido: a venda e o dinheiro ficam no ML.
 */
import { db } from "@/lib/db";
import { channelsConfig } from "@config/channels";
import { getSetting } from "@/modules/settings/settings.service";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { ownerNoticeEmail, type MlSaleView } from "@/modules/notifications/owner-notices";
import { publicBaseUrl } from "@/modules/notifications/email-layout";
import { ML_PROVIDER } from "./ml-connection.service";

export const ML_SALE_SETTING = "notifications.owner_ml_sales";
/** venda paga há mais que isto (achada tarde) não vira e-mail — está na tela Vendas do ML */
const MAX_AGE_MS = 48 * 3600_000;
const C = channelsConfig.mercadoLivre;

/** Ligado por padrão: só `false` gravado desliga. */
export async function mlSaleNoticesOn(): Promise<boolean> { return (await getSetting<unknown>(ML_SALE_SETTING, true)) !== false; }

/** Liga/desliga pelo painel (Integrações › Mercado Livre). Só muda um aviso interno ao dono. */
export async function setMlSaleNotices(user: SessionUser, on: boolean) {
  requirePermission(user, "integrations.write");
  const before = await mlSaleNoticesOn();
  await db.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: ML_SALE_SETTING }, update: { value: on, updatedById: user.id }, create: { key: ML_SALE_SETTING, value: on, updatedById: user.id, type: "boolean", group: "notifications", label: "Avisar por e-mail cada venda nova no Mercado Livre" } });
    await audit({ actorType: "user", actorId: user.id, action: "setting.updated", entityType: "setting", entityId: ML_SALE_SETTING, before: { value: before }, after: { value: on } }, tx);
  });
}

const groupKey = (o: { packId: string | null; externalOrderId: string }) => (o.packId ? `pack:${o.packId}` : `order:${o.externalOrderId}`);

/**
 * r231 A-1: o aviso de VENDA espera `SALE_NOTICE_DELAY_MS` antes de sair (sem `deliver` na hora): no ML cada produto do carrinho é um pedido
 * próprio e o poll/os avisos os gravam um por vez — mandar na hora levava só o 1º pedido e um total parcial. O job `retry-notifications`
 * (a cada 5 min) envia com o carrinho já completo. O cancelamento sai na hora (o dono não deve despachar).
 */
export const SALE_NOTICE_DELAY_MS = 3 * 60_000;
async function enqueue(eventKey: string, template: "owner_ml_sale" | "owner_ml_sale_cancelled", marketplaceOrderId: string, now: Date) {
  const sale = template === "owner_ml_sale";
  const due = sale ? new Date(now.getTime() + SALE_NOTICE_DELAY_MS) : now;
  await db.notificationDelivery.createMany({ data: [{ eventKey, template, entityType: "marketplace_order", entityId: marketplaceOrderId, channel: "email", nextAttemptAt: due, createdAt: now, updatedAt: now }], skipDuplicates: true });
  if (sale) return;                                                                      // quem envia é o retry-notifications, depois do prazo
  const d = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { id: true, status: true } });
  if (d && d.status !== "sent") { const { deliver } = await import("@/modules/notifications/deliveries.service"); await deliver(d.id); }   // claim atômico
}

/**
 * Depois de gravar um pedido no espelho. `prevStatus` = situação ANTES desta leitura (null = pedido novo). Nunca lança.
 */
export async function afterMirrorOrderSaved(o: { id: string; externalOrderId: string; packId: string | null; status: string; paidAt: Date | null; orderedAt: Date },
  prevStatus: string | null, now = new Date()): Promise<"queued" | "cancel_queued" | "skipped"> {
  try {
    const becamePaid = o.status === "paid" && prevStatus !== "paid";
    const becameCancelled = o.status === "cancelled" && prevStatus !== "cancelled";
    if (!becamePaid && !becameCancelled) return "skipped";
    if (!(await mlSaleNoticesOn()) || !(await ownerNoticeEmail())) return "skipped";
    const key = groupKey(o);
    if (becameCancelled) {
      // r231 B-1: só se o aviso da venda realmente SAIU — senão o dono receberia o cancelamento de uma venda que nunca viu.
      // r288 M1: "saiu" também é a venda reservada que JÁ TEVE tentativa de envio (`pending` com `attempts > 0`): com a reserva de 1 h do
      // R-241 B-1, "e-mail saiu e a gravação de enviado caiu" deixa a venda assim por até 1 h. Na dúvida, avisa. Fica de fora a venda
      // que nunca foi tentada (cancelou antes: a venda também não sai — ela confere o pedido na hora) e a que falhou (`failed`).
      const sold = await db.notificationDelivery.findUnique({ where: { eventKey: `owner.ml_sale:${key}` }, select: { status: true, attempts: true } });
      if (!sold || !(sold.status === "sent" || (sold.status === "pending" && sold.attempts > 0))) return "skipped";
      // r231 M-2: a chave é por PEDIDO (um pedido cancelado de um carrinho não pode virar "o carrinho foi cancelado")
      await enqueue(`owner.ml_sale_cancelled:order:${o.externalOrderId}`, "owner_ml_sale_cancelled", o.id, now);
      return "cancel_queued";
    }
    // sem e-mail em massa: nada de venda anterior à conexão (1ª leitura) nem de venda velha achada tarde
    const integ = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { accountInfo: true } });
    const connectedRaw = (integ?.accountInfo as { connectedAt?: unknown } | null)?.connectedAt;
    const connectedAt = typeof connectedRaw === "string" && Number.isFinite(new Date(connectedRaw).getTime()) ? new Date(connectedRaw) : null;
    const soldAt = o.paidAt ?? o.orderedAt;
    if (!connectedAt || soldAt < connectedAt || now.getTime() - soldAt.getTime() > MAX_AGE_MS) return "skipped";
    if (await db.notificationDelivery.findUnique({ where: { eventKey: `owner.ml_sale:${key}` }, select: { id: true } })) return "skipped";   // carrinho já avisado
    const lastHour = await db.notificationDelivery.count({ where: { template: "owner_ml_sale", createdAt: { gte: new Date(now.getTime() - 3600_000) } } });
    if (lastHour >= C.saleNoticeMaxPerHour) {
      await audit({ actorType: "system", action: "ml.sale_notice.capped", entityType: "marketplace_order", entityId: o.id, after: { perHour: C.saleNoticeMaxPerHour } });
      return "skipped";
    }
    await enqueue(`owner.ml_sale:${key}`, "owner_ml_sale", o.id, now);
    return "queued";
  } catch (e) {
    console.warn(`[ml] aviso de venda não enfileirado: ${(e as Error)?.name ?? "erro"}`);
    return "skipped";
  }
}

/** Monta os dados do e-mail NA HORA DO ENVIO (estado atual do espelho; o carrinho inteiro). `null` = não envia. */
export async function loadMlSaleView(marketplaceOrderId: string, mode: "sale" | "cancelled"): Promise<MlSaleView | null> {
  const base = publicBaseUrl();
  if (!base) return null;
  const o = await db.marketplaceOrder.findUnique({ where: { id: marketplaceOrderId }, select: { channelId: true, packId: true, status: true } });
  if (!o) return null;
  // venda que deixou de valer antes do envio não sai como "nova venda"; cancelamento só sai se a venda estiver cancelada
  if (mode === "sale" && o.status !== "paid") return null;
  if (mode === "cancelled" && o.status !== "cancelled") return null;
  // r231 A-1: no e-mail de VENDA entram só os pedidos PAGOS do carrinho (o carrinho completo, no momento do envio); no de cancelamento, só o pedido cancelado
  const orders = await db.marketplaceOrder.findMany({ where: mode === "cancelled" ? { id: marketplaceOrderId } : o.packId ? { channelId: o.channelId, packId: o.packId, status: "paid" } : { id: marketplaceOrderId },
    orderBy: { externalOrderId: "asc" },
    select: { externalOrderId: true, paidAt: true, orderedAt: true, buyerRef: true, itemsGrossCents: true, items: { select: { title: true, quantity: true, unitPriceCents: true,
      variant: { select: { product: { select: { sku: true } }, listing: { select: { logisticType: true } } } } } } } });
  const items = orders.flatMap((x) => x.items.map((i) => ({ title: i.title, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.unitPriceCents * i.quantity,
    storeSku: i.variant?.product?.sku ?? null, logistic: i.variant?.listing.logisticType ?? null })));
  const logistics = [...new Set(items.map((i) => i.logistic).filter((x): x is string => !!x))];
  const label = (t: string) => (t === "fulfillment" ? "Full (o Mercado Livre envia do armazém dele)" : t === "self_service" ? "Flex (você entrega)" : "Mercado Envios");
  const nick = (orders[0]?.buyerRef as { nickname?: unknown } | null)?.nickname;
  return { orderNumbers: orders.map((x) => x.externalOrderId), packId: o.packId, soldAt: orders[0]?.paidAt ?? orders[0]?.orderedAt ?? null,
    buyerNickname: typeof nick === "string" ? nick : null, shipping: logistics.length ? [...new Set(logistics.map(label))].join(" + ") : null,
    panelUrl: `${base}/admin/integracoes/mercado-livre/vendas`, items: items.map(({ logistic: _l, ...i }) => { void _l; return i; }),
    // r231 M-1: total DESCONHECIDO (null) se algum pedido do grupo tem o total desconhecido (item sem preço) — nunca uma soma parcial (§5.8)
    incomplete: orders.some((x) => x.itemsGrossCents == null),
    totalCents: items.length && !orders.some((x) => x.itemsGrossCents == null) ? orders.reduce((s, x) => s + (x.itemsGrossCents ?? 0), 0) : null,
    remaining: mode === "cancelled" ? await remainingPaid(o.channelId, o.packId, marketplaceOrderId) : [] };
}

/** r231 M-2: os OUTROS pedidos pagos do mesmo carrinho (o e-mail de cancelamento diz que eles continuam valendo) */
async function remainingPaid(channelId: string, packId: string | null, exceptId: string): Promise<string[]> {
  if (!packId) return [];
  const rows = await db.marketplaceOrder.findMany({ where: { channelId, packId, status: "paid", NOT: { id: exceptId } }, orderBy: { externalOrderId: "asc" }, select: { externalOrderId: true } });
  return rows.map((r) => r.externalOrderId);
}
