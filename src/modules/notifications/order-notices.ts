/**
 * Avisos do PEDIDO PAGO pela fila durável (R-241 parte B-2; docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md).
 *  - r291: um problema no aviso NUNCA segura nem desfaz um pagamento. A transação do pagamento NÃO toca a fila. Logo DEPOIS do commit
 *    `noticesAfterPayment` grava cliente (pagamento aprovado), dono (venda) e parceiro (se ligado) com espera curta (trava 1 s, conexão
 *    2 s) e tenta enviar (3 s). `INSERT … ON CONFLICT DO NOTHING`: chave repetida não lança erro.
 *  - Se a gravação falhar ou o processo cair, o job `retry-notifications` completa o que faltou (`sweepMissingOrderNotices`) e depois
 *    cumpre os envios (esperas crescentes até 48 h — `config/support.ts › orderNoticeRetry`).
 *  - Montado na hora do envio, com a MESMA função do e-mail antigo (`buildOrderEmail`): o texto não muda. Pedido que deixou de estar
 *    pago (cancelado, estornado, aguardando) não envia: informação errada é pior que silêncio.
 *  - Nada pessoal é gravado na fila: só template, entidade, status e código.
 */
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { audit } from "@/modules/audit/audit.service";
import { maskEmail } from "@/modules/quotes/quote-notice";
import { buildOrderEmail, skippedForRemovedSubject } from "./notifications.service";
import { ownerNoticeEmail } from "./owner-notices";
import type { RenderedEmail } from "./email-layout";
import { supportConfig } from "@config/support";

type Tx = Prisma.TransactionClient;

export const ORDER_PAID_TEMPLATE = "order_payment_approved";
/** Os três avisos que nascem com o pagamento (mesmas chaves e modelos do aviso de venda já existente). */
export const ORDER_PAID_TEMPLATES = [ORDER_PAID_TEMPLATE, "owner_sale", "owner_partner_sale"] as const;
export const isOrderPaidTemplate = (t: string) => (ORDER_PAID_TEMPLATES as readonly string[]).includes(t);
/** Só estes estados ainda "valem" para avisar que o pagamento foi aprovado (r291 B2: enviado/entregue não recebe "Pagamento aprovado — já vamos preparar"). */
const STILL_PAID = ["paid", "preparing"];
/** Marcador da instalação (tabela `settings`, sem migration): pedido confirmado ANTES dele nunca ganha aviso pela tarefa. */
export const ORDER_NOTICE_SINCE_SETTING = "notifications.order_notice_since";

/** Espera com teto: devolve o resultado ou rejeita com "tempo esgotado" (o trabalho pendurado segue sozinho, sem erro solto). */
export function withinMs<T>(ms: number, p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  p.catch(() => undefined);
  return Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("tempo esgotado")), ms); })]).finally(() => { if (timer) clearTimeout(timer); });
}

/**
 * r298 M2/B1: o erro é TRAVA da fila (trava que não veio no prazo `55P03`, impasse `40P01`/`P2034`, conexão do pool que não veio `P2024`, transação `P2028`)?
 * É o único erro que `deliver` converte em "pulado" (a linha segue vencida e entra na próxima rodada). r305 B1: falta de conexão com o banco NÃO entra aqui:
 * em `deliver` ela sobe como antes, para a rodada não terminar como se estivesse tudo certo.
 */
export function isLockError(e: unknown): boolean {
  const x = e as { code?: unknown; meta?: { code?: unknown } } | null;
  if (x?.code === "P2034" || x?.code === "P2024" || x?.code === "P2028") return true;
  if (x?.meta?.code === "40P01" || x?.meta?.code === "55P03") return true;
  return /40P01|55P03|deadlock detected|lock timeout|connection pool|Timed out fetching a new connection/i.test(String((e as Error)?.message ?? ""));
}

/** Falta de conexão com o banco (r302 B1): P1001 não alcança, P1002 tempo, P1008 limite, P1017 fechou, 57P03 subindo; o driver também devolve SEM código ("timeout exceeded when trying to connect"). */
export function isConnectionError(e: unknown): boolean {
  const x = e as { code?: unknown } | null;
  if (typeof x?.code === "string" && /^(P1001|P1002|P1008|P1017|57P03)$/.test(x.code)) return true;
  return /timeout exceeded when trying to connect|connection error|Connection terminated|not currently accepting connections|Can't reach database server/i.test(String((e as Error)?.message ?? ""));
}

/**
 * Para a VARREDURA e o ENCERRAMENTO POR IDADE (que também gravam): trava ou falta de conexão param a rodada na primeira vez (as outras tarefas andam; o que faltou sai
 * na rodada seguinte). Qualquer outro erro é daquele pedido: registra, pula e segue. NÃO usar em `deliver` (ver `isLockError`).
 */
export function isLockOrPoolError(e: unknown): boolean { return isLockError(e) || isConnectionError(e); }

export const orderPaidKeys = (orderId: string) => ({ customer: `order.payment_approved:${orderId}`, owner: `owner.sale:${orderId}`, partner: `owner.partner_sale:${orderId}` });

/**
 * Grava os avisos do pedido pago (idempotente). Chame só quando o pedido está pago e PODE ser atendido (há estoque), sempre DEPOIS do
 * commit do pagamento (r291). `factAt` = quando o fato aconteceu (pagamento ou resolução da exceção): o teto de 48 h conta daí.
 * Sem e-mail do dono configurado → sem aviso de venda ao dono (como hoje); parceiro só com o aviso ligado e algum destinatário.
 */
export async function enqueueOrderPaidNotices(tx: Tx, orderId: string, now = new Date(), factAt: Date = now) {
  const keys = orderPaidKeys(orderId);
  const owner = await ownerNoticeEmail(tx);
  const o = await tx.order.findUnique({ where: { id: orderId }, select: { partner: { select: { notifyEnabled: true, notifyEmail: true } } } });
  const data = [{ eventKey: keys.customer, template: ORDER_PAID_TEMPLATE },
    ...(owner ? [{ eventKey: keys.owner, template: "owner_sale" }] : []),
    ...(o?.partner?.notifyEnabled && (o.partner.notifyEmail || owner) ? [{ eventKey: keys.partner, template: "owner_partner_sale" }] : [])]
    .map((d) => ({ ...d, entityType: "order", entityId: orderId, channel: "email", nextAttemptAt: now, createdAt: factAt, updatedAt: now }));
  await tx.notificationDelivery.createMany({ data, skipDuplicates: true });
}

/**
 * r291 — chamada DEPOIS do commit do pagamento (e da resolução de "pago sem estoque"): grava os avisos e tenta enviar, tudo com teto de
 * tempo. Nunca lança e nunca espera mais que ~5 s: falha, trava ou conexão esgotada só deixam o aviso para a tarefa (`sweepMissingOrderNotices`).
 */
export async function noticesAfterPayment(orderId: string, now = new Date()) {
  const cfg = supportConfig.orderNoticeRetry.afterCommit;
  const saved = await withinMs(cfg.enqueueMs, db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = ${Math.max(1, Math.floor(Number(cfg.lockTimeoutMs)))}`);   // número da config, nunca entrada externa
    await enqueueOrderPaidNotices(tx, orderId, now);
  }, { maxWait: cfg.enqueueMs, timeout: cfg.enqueueMs + 2_000 })).then(() => true, () => false);
  if (!saved) { console.warn("[aviso] pagamento confirmado; o aviso será gravado pela tarefa"); return; }          // sem dado pessoal
  await withinMs(cfg.deliverMs, deliverOrderPaidNotices(orderId)).catch(() => undefined);
}

/**
 * Marcador da instalação: lê ou grava (1ª vez = agora). Valor ilegível = agora (nunca varre o passado por engano) E o marcador é
 * REGRAVADO com esse horário: sem isso, cada rodada leria "agora" de novo e o corte da varredura andaria junto com o relógio — a rede de
 * segurança ficaria desligada para sempre (r294 O2). Log sem o valor nem dado pessoal.
 */
export async function installMarker(now: Date): Promise<Date> {
  const s = await db.setting.findUnique({ where: { key: ORDER_NOTICE_SINCE_SETTING }, select: { value: true } });
  if (s) {
    const d = typeof s.value === "string" ? new Date(s.value) : null;
    if (d && Number.isFinite(d.getTime())) return d;
    console.warn("[aviso] marcador da instalação ilegível; reiniciado com o horário atual");
    await db.setting.updateMany({ where: { key: ORDER_NOTICE_SINCE_SETTING }, data: { value: now.toISOString() } });
    return now;
  }
  await db.setting.createMany({ data: [{ key: ORDER_NOTICE_SINCE_SETTING, value: now.toISOString(), type: "string", group: "notifications", label: "Início dos avisos de pagamento pela fila (marcador interno)" }], skipDuplicates: true });
  return now;
}

/**
 * r291 — rede de segurança (roda no job `retry-notifications`): acha pedido `paid`/`preparing` confirmado nas últimas 48 h a quem falta ALGUM
 * dos avisos (cliente, dono, parceiro — cada um por si) e grava o que falta, com as mesmas chaves. Fora: pedido já avisado pela versão
 * antiga (`email.sent.payment_approved`), "pago sem estoque" com exceção aberta, pedido confirmado antes da instalação. Para exceção resolvida
 * com estoque dias depois, o prazo (e o teto de envio) conta de `resolved_at`. Nunca lança.
 */
export async function sweepMissingOrderNotices(now = new Date()): Promise<number> {
  try {
    const since = await installMarker(now);
    const cutoff = new Date(Math.max(now.getTime() - supportConfig.orderNoticeRetry.maxAgeMs, since.getTime()));
    const owner = !!(await ownerNoticeEmail());
    // r294 B2: busca e gravações com o mesmo limite de espera por trava da gravação depois do pagamento (o `timeout` da transação não corta espera dentro do banco)
    const lock = `SET LOCAL lock_timeout = ${Math.max(1, Math.floor(Number(supportConfig.orderNoticeRetry.afterCommit.lockTimeoutMs)))}`;   // número da config, nunca entrada externa
    const found = await db.$transaction(async (tx) => { await tx.$executeRawUnsafe(lock); return tx.$queryRaw<{ id: string; ref: Date }[]>`
      SELECT o.id::text AS id, GREATEST(o.paid_at, e.resolved_at) AS ref
        FROM orders o
        LEFT JOIN LATERAL (SELECT pe.status, pe.resolution, pe.resolved_at FROM payment_exceptions pe
                            WHERE pe.order_id = o.id AND pe.kind = 'paid_without_stock' ORDER BY pe.opened_at DESC LIMIT 1) e ON true
        LEFT JOIN partners p ON p.id = o.partner_id
        LEFT JOIN notification_deliveries dc ON dc.event_key = 'order.payment_approved:' || o.id::text
        LEFT JOIN notification_deliveries dw ON dw.event_key = 'owner.sale:' || o.id::text
        LEFT JOIN notification_deliveries dp ON dp.event_key = 'owner.partner_sale:' || o.id::text
        LEFT JOIN LATERAL (SELECT 1 AS x FROM audit_logs a WHERE a.entity_type = 'order' AND a.entity_id = o.id::text AND a.action = 'email.sent.payment_approved' LIMIT 1) au ON true
       WHERE o.status IN ('paid', 'preparing') AND o.paid_at IS NOT NULL
         AND (e.status IS NULL OR (e.status = 'resolved' AND e.resolution = 'stock_allocated'))
         AND GREATEST(o.paid_at, e.resolved_at) >= ${cutoff}
         AND ( (dc.id IS NULL AND au.x IS NULL)
            OR (${owner}::boolean AND dw.id IS NULL)
            OR (p.notify_enabled AND (COALESCE(p.notify_email, '') <> '' OR ${owner}::boolean) AND dp.id IS NULL) )
       ORDER BY ref ASC LIMIT ${supportConfig.orderNoticeRetry.sweepBatch}`; }, { timeout: 10_000, maxWait: 2_000 });
    let done = 0;
    for (const x of found) {
      try {
        await db.$transaction(async (tx) => { await tx.$executeRawUnsafe(lock); await enqueueOrderPaidNotices(tx, x.id, now, x.ref); }, { timeout: 10_000, maxWait: 2_000 });
        done++;
      } catch (e) {
        if (isLockOrPoolError(e)) break;                                    // fila travada ou sem conexão: para na primeira (as outras tarefas andam); o que faltou é completado na rodada seguinte
        console.warn(`[aviso] varredura: um pedido foi pulado (${(e as Error)?.name ?? "erro"})`);   // r298 M2: erro deste pedido — pula e segue, para um pedido defeituoso não deixar os outros sem aviso (sem dado de cliente)
      }
    }
    return done;
  } catch (e) { console.warn(`[aviso] varredura de avisos de pagamento falhou: ${(e as Error)?.name ?? "erro"}`); return 0; }
}

/**
 * r291 B1 — estorno ou cancelamento EM ANDAMENTO (mesmas barreiras do envio da mercadoria): o aviso fica reservado e volta depois; se o
 * estorno concluir o pedido vira "estornado" e o aviso fecha. Pedido que já não está pago/preparando NÃO segura (o aviso fecha como "deixou
 * de valer"). Em dúvida (trava ou erro na conferência) segura e tenta de novo, dentro das 48 h.
 */
export async function orderNoticeHold(orderId: string): Promise<boolean> {
  try {
    const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!o || !STILL_PAID.includes(o.status)) return false;
    const { orderFulfillmentBlocks, shippingHold } = await import("@/modules/orders/orders.service");
    return await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout = 2000");
      const b = await orderFulfillmentBlocks(tx, orderId);
      if (b.refund || b.checkoutCharge) return true;
      return !!(await shippingHold(tx, orderId));
    }, { timeout: 8_000, maxWait: 2_000 });
  } catch { return true; }
}

/** Tenta enviar agora os avisos do pedido (pós-commit). Cada um por si: a falha de um não segura o outro. Nunca lança. */
export async function deliverOrderPaidNotices(orderId: string) {
  const { deliver } = await import("./deliveries.service");
  const keys = Object.values(orderPaidKeys(orderId));
  const due = await db.notificationDelivery.findMany({ where: { eventKey: { in: keys }, status: { not: "sent" } }, select: { id: true } }).catch(() => []);
  await Promise.allSettled(due.map((d) => deliver(d.id)));
}

export type OrderPaidRendered = { to: string; mail: RenderedEmail } | { alreadySent: true } | { error: "no_recipient" | "entity_missing" };

/** Monta o e-mail ao cliente na hora do envio (estado atual). */
export async function renderOrderPaidNotice(orderId: string): Promise<OrderPaidRendered> {
  // transição: o código antigo já avisou este pedido → não avisa de novo
  if (await db.auditLog.findFirst({ where: { entityType: "order", entityId: orderId, action: "email.sent.payment_approved" }, select: { id: true } })) return { alreadySent: true };
  const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!o || !STILL_PAID.includes(o.status)) return { error: "entity_missing" };            // cancelado/estornado/aguardando: o aviso deixou de valer
  const built = await buildOrderEmail(orderId, "payment_approved");
  if ("error" in built) {
    if (built.error === "removed_subject") { await skippedForRemovedSubject("order", orderId, "email.sent.payment_approved"); return { error: "no_recipient" }; }
    return { error: built.error === "no_recipient" ? "no_recipient" : "entity_missing" };
  }
  return { to: built.to, mail: built.content };
}

/** Depois de enviado: o mesmo registro de auditoria do envio antigo (nada lê o destinatário em claro). */
export async function recordOrderPaidSent(orderId: string, to: string, senderId: string, externalId: string | null) {
  await audit({ actorType: "system", action: "email.sent.payment_approved", entityType: "order", entityId: orderId, after: { to: maskEmail(to), sender: senderId, externalId, simulated: senderId === "console" && !env.RESEND_API_KEY } });
}
