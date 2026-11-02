/**
 * LGPD, PR-L2 — anonimizar o titular (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14). Só o comando do servidor
 * (`pnpm ops:privacy-anonymize`) e a reaplicação num banco restaurado (`privacy-tombstones.service.ts`) chamam isto.
 *  - titular = o cadastro do e-mail, os pedidos dele e os com a FOTO desse e-mail (o caminho de acesso pelo e-mail antigo) e os
 *    orçamentos com o e-mail;
 *  - pré-condições do §14.3, conferidas de novo DENTRO da transação, sob a trava do e-mail e a linha do cadastro (`FOR UPDATE`);
 *    resultado desconhecido de cobrança ou estorno nunca vira "tudo certo" (CLAUDE.md);
 *  - tudo numa transação só (§14.4); os arquivos saem DEPOIS do commit (o que não sair fica pendente na lápide);
 *  - nada de dado pessoal na auditoria nem no terminal: contagens, motivos com o número do pedido/conversa e a referência HMAC do e-mail.
 */
import { createHash, randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { db, Prisma } from "@/lib/db";
import type { PrismaClient } from "@/generated/prisma/client";
import { audit } from "@/modules/audit/audit.service";
import { auditEmailRef, couponSubjectHash } from "@/modules/customers/customer-auth.service";
import { REMOVED_NAME, REMOVED_TEXT, isAnonymizedEmail, newAnonymizedEmail } from "@/lib/anonymized-email";
import { maskEmail } from "@/modules/quotes/quote-notice";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { privateRoot } from "@/integrations/storage/local/local-private-storage";
import { ACTIVE_AFTER_SALES, afterSalesConfig } from "@config/after-sales";
import { checkoutProConfig } from "@config/checkout-pro";
import { anonymizeCustomerQuestions } from "@/modules/product-feedback/questions.service";
import { anonymizeCustomerReviews } from "@/modules/product-feedback/reviews.service";

type Tx = Prisma.TransactionClient;
export type Client = Tx | PrismaClient;

/** Folga depois da validade da cobrança (D-13 com o M-2 da revisão do #89): pagamento tardio ainda pode chegar nessa janela. */
export const CHARGE_GRACE_MS = 24 * 3_600_000;
const PIX_MS = checkoutProConfig.pixExpirationMinutes * 60_000;
const WITHDRAWAL_MS = afterSalesConfig.withdrawalDays * 86_400_000;
const FINAL_PROVIDER_REFUND = ["approved", "rejected", "cancelled"];
const LIVE_SESSION_UNKNOWN = ["creating", "unknown", "env_mismatch"];
const LIVE_SESSION_TERM = ["open", "term_elapsed"];

/** Sessão de pagamento do Checkout Pro ainda pode virar cobrança? (§14.3, testável sem banco) */
export function sessionBlocks(s: { state: string; termEndsAt: Date; createdAt: Date }, now: Date) {
  if (LIVE_SESSION_UNKNOWN.includes(s.state)) return true;
  if (!LIVE_SESSION_TERM.includes(s.state)) return false;
  return Math.max(s.termEndsAt.getTime(), s.createdAt.getTime() + PIX_MS) + CHARGE_GRACE_MS > now.getTime();
}

const norm = (e: string) => e.trim().toLowerCase();
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

type OrderRow = { id: string; number: bigint; status: string; delivered_at: Date | null; placed_at: Date };
const subjectOrders = (c: Client, customerId: string | null, email: string, lock: boolean) => lock
  ? c.$queryRaw<OrderRow[]>`SELECT o.id::text, o.number, o.status::text, COALESCE(o.delivered_at, (SELECT max(s.delivered_at) FROM shipments s WHERE s.order_id = o.id)) AS delivered_at, o.placed_at
      FROM orders o WHERE o.customer_id = ${customerId}::uuid OR lower(o.customer_snapshot->>'email') = ${email} ORDER BY o.id FOR UPDATE OF o`
  : c.$queryRaw<OrderRow[]>`SELECT o.id::text, o.number, o.status::text, COALESCE(o.delivered_at, (SELECT max(s.delivered_at) FROM shipments s WHERE s.order_id = o.id)) AS delivered_at, o.placed_at
      FROM orders o WHERE o.customer_id = ${customerId}::uuid OR lower(o.customer_snapshot->>'email') = ${email}`;

/**
 * O titular do e-mail. `null` = nada com esse e-mail. Com `lock` (dentro da transação), trava na MESMA ORDEM do "Pagar" e da aprovação
 * tardia (pedido → cadastro; BAIXA-1 da conferência do delta do #99: cadastro → pedido formava ciclo com a reserva, que referencia o
 * cadastro, e o banco derrubava uma das duas com 40P01):
 *  1. os PEDIDOS do titular (em ordem de id) e os ORÇAMENTOS com o e-mail — A-M2 da revisão do #99: o "Pagar" que chegar agora espera e,
 *     depois, encontra a lápide; uma aprovação de orçamento no meio espera e, depois, já não tem acesso (o e-mail do orçamento mudou);
 *  2. o CADASTRO;
 *  3. relê os pedidos, já com o cadastro travado: um pedido criado entre 1 e 2 (checkout que tinha o cadastro em FOR SHARE) entra na lista
 *     e na trava (pedidos já travados não esperam de novo).
 */
export async function resolveSubject(c: Client, rawEmail: string, lock: boolean) {
  const email = norm(rawEmail);
  const [seen] = await c.$queryRaw<{ id: string }[]>`SELECT id::text FROM customers WHERE email = ${email}`;
  if (lock) {
    await subjectOrders(c, seen?.id ?? null, email, true);
    await c.$queryRaw`SELECT id FROM quotes WHERE lower(email) = ${email} ORDER BY id FOR UPDATE`;
  }
  const [cust] = lock ? await c.$queryRaw<{ id: string }[]>`SELECT id::text FROM customers WHERE email = ${email} FOR UPDATE` : [seen];
  const customerId = cust?.id ?? null;
  const rows = await subjectOrders(c, customerId, email, lock);
  const orders = [...rows].sort((a, b) => a.placed_at.getTime() - b.placed_at.getTime());
  // M-1 da conferência do delta 2 do #99: igualdade EXATA sobre o e-mail normalizado — o `mode: "insensitive"` do Prisma vira ILIKE sem escapar
  // o `_`/`%`, e `a_b@…` casava com o orçamento de OUTRA pessoa (`axb@…`)
  const quoteIds = (await c.$queryRaw<{ id: string }[]>`SELECT id::text FROM quotes WHERE lower(email) = ${email}`).map((q) => q.id);
  const quotes = await c.quote.findMany({ where: { id: { in: quoteIds } }, select: { id: true, number: true, status: true, convertedOrder: { select: { id: true } } } });
  if (!customerId && orders.length === 0 && quotes.length === 0) return null;
  return { email, customerId, orders, quotes };
}
export type Subject = NonNullable<Awaited<ReturnType<typeof resolveSubject>>>;

/** §14.3: os motivos de RECUSA (vazio = pode anonimizar). Na dúvida, recusa. */
export async function anonymizationBlockers(c: Client, s: Subject, now: Date,
  /** PR-L4 (MÉDIA-B da conferência do #102): pedido JÁ fora da guarda fiscal — as pré-condições de ENTREGA (arrependimento, pago e não entregue)
   *  não seguram mais (um envio extraviado prenderia o dado para sempre); as de DINHEIRO continuam todas */
  opts?: { fiscalExpired?: boolean }): Promise<string[]> {
  const out: string[] = [];
  const orderIds = s.orders.map((o) => o.id);
  const num = new Map(s.orders.map((o) => [o.id, `pedido #${o.number}`]));
  if (!opts?.fiscalExpired) for (const o of s.orders) {
    const n = num.get(o.id)!;
    if (["paid", "preparing", "shipped"].includes(o.status)) out.push(`${n}: pago e ainda não entregue`);
    if (o.status === "delivered" && (!o.delivered_at || o.delivered_at.getTime() + WITHDRAWAL_MS > now.getTime()))
      out.push(`${n}: entregue há menos de ${afterSalesConfig.withdrawalDays} dias (prazo de arrependimento)`);
    if (o.status === "awaiting_payment" && o.placed_at.getTime() + PIX_MS + CHARGE_GRACE_MS > now.getTime())
      out.push(`${n}: aguardando pagamento e ainda dentro da validade da cobrança (+ 24 h de folga)`);
  }
  if (orderIds.length) {
    const pays = await c.$queryRaw<{ order_id: string; creation_status: string; status: string; pix_expires_at: Date | null; created_at: Date; effects_due: boolean; order_status: string }[]>`
      SELECT p.order_id::text, p.creation_status, p.status::text, p.pix_expires_at, p.created_at, p.refund_effects_due_at IS NOT NULL AS effects_due, o.status::text AS order_status
      FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.order_id = ANY(${orderIds}::uuid[])`;
    for (const p of pays) {
      const n = num.get(p.order_id)!;
      if (["requesting", "unknown"].includes(p.creation_status)) out.push(`${n}: cobrança com resultado desconhecido`);
      if (p.status === "in_analysis") out.push(`${n}: cobrança em andamento (em análise)`);
      if (p.status === "pending" && p.creation_status === "created" && (p.pix_expires_at?.getTime() ?? p.created_at.getTime() + PIX_MS) + CHARGE_GRACE_MS > now.getTime())
        out.push(`${n}: cobrança em andamento (ainda na validade)`);
      if (p.effects_due) out.push(`${n}: efeitos de estorno ou contestação ainda pendentes`);
      if (["approved", "partially_refunded"].includes(p.status) && ["cancelled", "refunded"].includes(p.order_status))
        out.push(`${n}: dinheiro recebido em pedido cancelado e estorno não concluído`);
    }
    const sessions = await c.$queryRaw<{ order_id: string; state: string; term_ends_at: Date; created_at: Date }[]>`
      SELECT order_id::text, state, term_ends_at, created_at FROM checkout_sessions WHERE order_id = ANY(${orderIds}::uuid[])`;
    for (const x of sessions) if (sessionBlocks({ state: x.state, termEndsAt: x.term_ends_at, createdAt: x.created_at }, now))
      out.push(`${num.get(x.order_id)}: sessão de pagamento em andamento ou com resultado desconhecido`);
    // A-B3 da revisão do #99: a retida ÓRFÃ (sem pedido nem sessão) casa pela referência (`INFS-<número>-` do Checkout Pro, `INF-<número>-` da direta)
    const refs = s.orders.flatMap((o) => [`INFS-${o.number}-%`, `INF-${o.number}-%`]);
    const byRef = new Map(s.orders.flatMap((o) => [[`INFS-${o.number}-`, o.id], [`INF-${o.number}-`, o.id]]));
    const obs = await c.$queryRaw<{ order_id: string | null; ref: string | null; verdict: string; dispute_open: boolean }[]>`
      SELECT COALESCE(o.order_id, s.order_id)::text AS order_id, o.external_reference AS ref, o.verdict, o.dispute_open FROM checkout_charge_observations o
      LEFT JOIN checkout_sessions s ON s.id = o.session_id
      WHERE o.order_id = ANY(${orderIds}::uuid[]) OR s.order_id = ANY(${orderIds}::uuid[])
        OR (o.order_id IS NULL AND o.session_id IS NULL AND o.external_reference LIKE ANY(${refs}::text[]))`;
    for (const x of obs) {
      const orphanOf = x.ref ? [...byRef].find(([p]) => x.ref!.startsWith(p))?.[1] : undefined;
      const n = (x.order_id && num.get(x.order_id)) || (orphanOf && num.get(orphanOf)) || "pedido";
      if (x.verdict.startsWith("held_")) out.push(`${n}: cobrança retida (Checkout Pro) sem decisão`);
      if (x.dispute_open) out.push(`${n}: disputa aberta no Mercado Pago`);
    }
    const refunds = await c.$queryRaw<{ order_id: string }[]>`
      SELECT order_id::text FROM payment_refunds WHERE order_id = ANY(${orderIds}::uuid[])
        AND (status IN ('processing','manual_pending','unknown') OR (status = 'succeeded' AND effects_applied_at IS NULL))`;
    for (const x of refunds) out.push(`${num.get(x.order_id)}: estorno em andamento ou com resultado desconhecido`);
    const prov = await c.$queryRaw<{ order_id: string }[]>`
      SELECT p.order_id::text FROM provider_refund_observations r JOIN payments p ON p.id = r.payment_id
      WHERE p.order_id = ANY(${orderIds}::uuid[]) AND r.status <> ALL(${FINAL_PROVIDER_REFUND}::text[])`;
    for (const x of prov) out.push(`${num.get(x.order_id)}: estorno no painel do Mercado Pago ainda não concluído`);
    const exc = await c.$queryRaw<{ order_id: string }[]>`SELECT order_id::text FROM payment_exceptions WHERE order_id = ANY(${orderIds}::uuid[]) AND status = 'open'`;
    for (const x of exc) out.push(`${num.get(x.order_id)}: exceção de pagamento aberta`);
  }
  const whoOrders = { OR: [{ orderId: { in: orderIds } }, ...(s.customerId ? [{ customerId: s.customerId }] : [])] };
  for (const r of await c.afterSalesRequest.findMany({ where: { ...whoOrders, status: { in: [...ACTIVE_AFTER_SALES] } }, select: { order: { select: { number: true } } } }))
    out.push(`pós-venda do pedido #${r.order.number} aberto`);
  for (const r of await c.returnCase.findMany({ where: { ...whoOrders, status: { notIn: ["resolved", "cancelled"] } }, select: { order: { select: { number: true } } } }))
    out.push(`devolução do pedido #${r.order.number} aberta`);
  if (s.customerId) for (const sc of await c.supportCase.findMany({ where: { customerId: s.customerId, status: { not: "resolved" } }, select: { number: true } }))
    out.push(`conversa #${sc.number} aberta`);
  for (const q of s.quotes) if (q.status === "accepted" && !q.convertedOrder) out.push(`orçamento #${q.number} aprovado esperando virar pedido`);
  return [...new Set(out)];
}

/** Fim do 5º ano depois do ano do uso (D-3: venda em 2026 → até 31/12/2031): o prazo da marca do cupom. */
const endOfFifthYear = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() + 6, 0, 1));
/** Mesma impressão de `publicQuoteRefused` (quotes.service): a auditoria do limite do pedido de orçamento guarda isto. */
const quoteRefusalFingerprint = (email: string) => createHash("sha256").update(norm(email).slice(0, 254)).digest("hex").slice(0, 16);

export type CouponMark = { id: string; couponId: string; subjectHash: string; uses: number; expiresAt: Date };
export type Applied = { orderIds: string[]; quoteIds: string[]; fileKeys: string[]; marks: CouponMark[];
  counts: { pedidos: number; orcamentos: number; conversas: number; posVendas: number; arquivos: number; auditoriasTrocadas: number; estatisticasApagadas: number; respostasSemNome: number } };

/**
 * §14.4: a anonimização em si, DENTRO da transação de quem chama (sem pré-condições: o comando confere antes; a reaplicação num banco
 * restaurado não confere — o titular já foi atendido). `marks`: "compute" (no servidor, com a chave) ou as da lista de fora.
 */
export async function applyAnonymization(tx: Tx, i: { subject: Subject; anonEmail: string; now: Date; tombstone: { id: string; subjectRef: string | null; createdAt?: Date; exportedAt?: Date | null; reappliedAt?: Date | null };
  marks: "compute" | CouponMark[];
  /** B-M1 da revisão do #99: o que a LISTA de fora já sabia (reaplicação) — a lápide nunca fica mais pobre que ela */
  fromList?: { orderIds: string[]; quoteIds: string[]; fileKeys: string[] } }): Promise<Applied> {
  const { subject: s, anonEmail, now } = i;
  await tx.$executeRaw`SELECT set_config('infinity.privacy_anonymize', 'on', true)`;   // a exceção estreita do trigger (§14.7), só nesta transação
  const orderIds = s.orders.map((o) => o.id);
  const quotesNoOrder = s.quotes.filter((q) => !q.convertedOrder).map((q) => q.id);
  const quoteIds = s.quotes.map((q) => q.id);
  const cases = await tx.supportCase.findMany({ where: { OR: [...(s.customerId ? [{ customerId: s.customerId }] : []), { quoteId: { in: quoteIds } }, { orderId: { in: orderIds } }] }, select: { id: true, customerId: true } });
  const ownCases = cases.filter((x) => x.customerId === s.customerId).map((x) => x.id);

  // arquivos: fotos dos orçamentos sem pedido, do pós-venda e os anexos das mensagens DO CLIENTE (saem depois do commit)
  const qFiles = await tx.quoteAttachment.findMany({ where: { quoteId: { in: quotesNoOrder } }, select: { id: true, storageKey: true } });
  const aFiles = s.customerId ? await tx.afterSalesAttachment.findMany({ where: { customerId: s.customerId }, select: { id: true, storageKey: true } }) : [];
  const sFiles = await tx.supportAttachment.findMany({ where: { caseId: { in: ownCases }, message: { authorType: "customer" } }, select: { id: true, storageKey: true } });
  await tx.quoteAttachment.deleteMany({ where: { id: { in: ids(qFiles) } } });
  await tx.afterSalesAttachment.deleteMany({ where: { id: { in: ids(aFiles) } } });
  await tx.supportAttachment.deleteMany({ where: { id: { in: ids(sFiles) } } });
  const union = (a: string[], b: string[] = []) => [...new Set([...a, ...b])];
  const fileKeys = union([...qFiles, ...aFiles, ...sFiles].map((f) => f.storageKey), i.fromList?.fileKeys);

  // a lápide ANTES das marcas (chave estrangeira). A-M1 da revisão do #99: TODOS os arquivos nascem PENDENTES, dentro da transação — só
  // saem da lista depois de confirmados apagados (uma queda entre o commit e o apagar deixa a pendência à vista)
  await tx.privacyTombstone.create({ data: { id: i.tombstone.id, customerId: s.customerId, anonEmail, subjectRef: i.tombstone.subjectRef,
    quoteIds: union(quoteIds, i.fromList?.quoteIds), orderIds: union(orderIds, i.fromList?.orderIds), fileKeys, filesPending: fileKeys,
    createdAt: i.tombstone.createdAt ?? now, exportedAt: i.tombstone.exportedAt ?? null, reappliedAt: i.tombstone.reappliedAt ?? null } });

  // marca do cupom (G-19, D-10): os usos do cadastro presos ao HMAC do e-mail, com prazo
  let marks: CouponMark[] = [];
  if (i.marks === "compute") {
    if (s.customerId) {
      const used = await tx.couponRedemption.groupBy({ by: ["couponId"], where: { customerId: s.customerId }, _count: { _all: true }, _max: { redeemedAt: true } });
      const subjectHash = couponSubjectHash(s.email);
      marks = used.map((u) => ({ id: randomUUID(), couponId: u.couponId, subjectHash, uses: u._count._all, expiresAt: endOfFifthYear(u._max.redeemedAt ?? now) }));
    }
  } else marks = i.marks;   // B-M1: TODAS as da lista — a marca guarda o id do cupom, que pode não existir num backup antigo
  if (marks.length) await tx.couponSubjectMark.createMany({ data: marks.map((m) => ({ ...m, tombstoneId: i.tombstone.id })) });

  // o nome, ANTES de o cadastro ser apagado: sai da resposta pública da loja às avaliações (B-5 da revisão do #175)
  const reviewName = s.customerId ? (await tx.customer.findUnique({ where: { id: s.customerId }, select: { name: true } }))?.name ?? null : null;
  // o cadastro
  if (s.customerId) {
    await tx.customer.update({ where: { id: s.customerId }, data: { email: anonEmail, name: REMOVED_NAME, phone: null, document: null, documentType: null, companyName: null,
      passwordHash: null, pendingSignupHash: null, pendingSignupUntil: null, emailVerifiedAt: null, supportInboxSeenAt: null, deletedAt: now } });
    await tx.address.deleteMany({ where: { customerId: s.customerId } });
    await tx.cart.deleteMany({ where: { customerId: s.customerId } });
    await tx.customerSession.deleteMany({ where: { customerId: s.customerId } });
    // PR-L3 (§15.5): a troca de e-mail guarda o antigo e o novo nos 7 dias do "não fui eu" — sai junto; a exclusão pedida pela conta e ainda
    // pendente fica CONCLUÍDA nesta mesma transação (o dono rodou o comando no meio da carência, ou o próprio job: nunca roda duas vezes).
    // Banco restaurado de antes da migration do L3 (reaplicação) não tem as tabelas: pula, sem falhar.
    const [l3] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public.customer_email_changes') IS NOT NULL AS ok`;
    if (l3?.ok) {
      await tx.customerEmailChange.deleteMany({ where: { customerId: s.customerId } });
      await tx.accountDeletionRequest.updateMany({ where: { customerId: s.customerId, status: "pending" }, data: { status: "done", finishedAt: now, tombstoneId: i.tombstone.id } });
    }
  }
  // M-1: igualdade EXATA (sem curinga) — nunca apaga código ou sessão de consulta de outro e-mail
  await tx.$executeRaw`DELETE FROM customer_access_codes WHERE lower(email) = ${s.email}`;
  await tx.$executeRaw`DELETE FROM quote_viewer_sessions WHERE lower(email) = ${s.email}`;

  // pedidos: só o e-mail da foto (nome, documento e endereço ficam pela guarda fiscal, D-3)
  if (orderIds.length) await tx.$executeRaw`UPDATE orders SET customer_snapshot = jsonb_set(customer_snapshot, '{email}', to_jsonb(${anonEmail}::text)), updated_at = ${now}
    WHERE id = ANY(${orderIds}::uuid[])`;
  // retirada expressa: o nome do motorista é dado de terceiro sem guarda fiscal — some junto (plano §3.5); data e quem confirmou a retirada ficam (prova de entrega)
  if (orderIds.length) await tx.pickupHandoff.updateMany({ where: { orderId: { in: orderIds } }, data: { pickupPersonNote: null } });
  // orçamentos: e-mail de todos; os sem pedido perdem também nome, telefone, documento, empresa, CEP e mensagem
  await tx.quote.updateMany({ where: { id: { in: quoteIds } }, data: { email: anonEmail } });
  await tx.quote.updateMany({ where: { id: { in: quotesNoOrder } }, data: { name: REMOVED_NAME, phone: "", document: null, company: null, zip: null, message: null } });

  // texto livre do titular → o marcador (pós-venda e mensagens DO CLIENTE nas conversas dele); notas e mensagens da equipe ficam
  const posVendas = s.customerId ? (await tx.afterSalesRequest.updateMany({ where: { customerId: s.customerId, details: { not: null } }, data: { details: REMOVED_TEXT } })).count : 0;
  if (ownCases.length) await tx.$executeRaw`UPDATE support_messages SET body = ${REMOVED_TEXT} WHERE case_id = ANY(${ownCases}::uuid[]) AND author_type = 'customer' AND body <> ${REMOVED_TEXT}`;
  // perguntas públicas (PR 2, D-8): pendente/recusada → texto removido; publicada fica na loja sem vínculo com a pessoa (nunca mostrou o nome)
  if (s.customerId) await anonymizeCustomerQuestions(tx, s.customerId, now);
  // avaliações (PR 3, D-8): ficam na loja e na média, sem vínculo com a pessoa nem com o pedido, como "Cliente da Infinity"
  const respostasSemNome = s.customerId ? (await anonymizeCustomerReviews(tx, s.customerId, now, reviewName)).respostasSemNome : 0;

  // auditoria: só o destinatário dos e-mails (G-16) e as impressões do e-mail — nunca o que o código lê como prova (refund.*, order.placed…)
  let auditoriasTrocadas = 0;
  if (orderIds.length) auditoriasTrocadas += await tx.$executeRaw`UPDATE audit_logs SET after = jsonb_set(after, '{to}', to_jsonb(${anonEmail}::text))
    WHERE action LIKE 'email.sent.%' AND entity_type = 'order' AND entity_id = ANY(${orderIds}::text[]) AND after->>'to' IS NOT NULL`;
  const masked = maskEmail(s.email);
  // A-B5 da revisão do #99: só nas conversas DO titular (a máscara de outra pessoa pode coincidir)
  if (masked && ownCases.length) auditoriasTrocadas += await tx.$executeRaw`UPDATE audit_logs SET after = jsonb_set(after, '{to}', to_jsonb(${maskEmail(anonEmail)}::text))
    WHERE action IN ('support.case.started_by_staff', 'support.staff_message') AND entity_type = 'support_case' AND entity_id = ANY(${ownCases}::text[]) AND after->>'to' = ${masked}`;
  auditoriasTrocadas += await tx.$executeRaw`UPDATE audit_logs SET after = jsonb_set(after, '{emailSha256}', '"removido"'::jsonb)
    WHERE action = 'quote.request.rate_limited' AND after->>'emailSha256' = ${quoteRefusalFingerprint(s.email)}`;

  // estatística ligada aos pedidos (D-14)
  const estatisticasApagadas = orderIds.length ? (await tx.analyticsEvent.deleteMany({ where: { orderId: { in: orderIds } } })).count : 0;

  return { orderIds, quoteIds, fileKeys, marks,
    counts: { pedidos: orderIds.length, orcamentos: quoteIds.length, conversas: ownCases.length, posVendas, arquivos: fileKeys.length, auditoriasTrocadas, estatisticasApagadas, respostasSemNome } };
}

/** A pasta dos arquivos privados existe neste processo? (configuração inválida também conta como "não") */
function privateFolderReachable(root?: string) {
  try { return statSync(root ?? privateRoot()).isDirectory(); } catch { return false; }
}

/**
 * Apaga os arquivos (fora da transação). Devolve os que NÃO se confirmou apagados (nova tentativa: `pnpm ops:privacy-tombstones --exportar`).
 * A-M1 da revisão do #99: só "apagado" ou "não existe" contam; qualquer erro do armazenamento deixa o arquivo pendente.
 */
export async function deleteSubjectFiles(keys: string[], o: { root?: string } = {}) {
  // baixa da aprovação do #102 (PR-L4): sem a pasta privada NESTE processo (worker sem o volume, volume perdido), "não existe" viraria
  // "apagado" — fica tudo pendente na lápide (a prontidão avisa; `ops:privacy-tombstones --exportar` tenta de novo)
  if (keys.length && !privateFolderReachable(o.root)) return [...keys];
  const storage = getPrivateFileStorage();
  const left: string[] = [];
  for (const k of keys) { try { await storage.remove(k); } catch { left.push(k); } }
  return left;
}

export type AnonymizeOutcome =
  | { status: "not_found" }
  | { status: "already"; at: Date }
  | { status: "refused"; reasons: string[]; customerId: string | null }
  | { status: "done"; tombstoneId: string; customerId: string | null; counts: Applied["counts"]; filesPending: number }
  /** PR-L3: o `guard` de quem chamou disse não, já sob as travas (a exclusão pedida pela conta foi cancelada no meio) — nada mudou */
  | { status: "aborted" };

const alreadyDone = (c: Client, email: string) =>
  c.privacyTombstone.findFirst({ where: { subjectRef: auditEmailRef("privacy_anonymize", email) }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });

/** Prévia, sem travar nem mudar nada: o que existe e os motivos de recusa (o comando mostra isto antes da palavra). */
export async function previewAnonymization(rawEmail: string, now = new Date()) {
  const email = norm(rawEmail);
  const s = await resolveSubject(db, email, false);
  if (!s) {
    const t = await alreadyDone(db, email);
    return t ? { status: "already" as const, at: t.createdAt } : { status: "not_found" as const };
  }
  return { status: "found" as const, customerId: s.customerId, reasons: await anonymizationBlockers(db, s, now),
    counts: { pedidos: s.orders.length, orcamentos: s.quotes.length },
    // A-M3 da revisão do #99: os NÚMEROS (não são dado pessoal) para o operador cruzar com o pedido do titular
    numeros: { pedidos: s.orders.map((o) => String(o.number)), orcamentos: s.quotes.map((q) => String(q.number)) } };
}

/** Recusa auditada (fora da transação, que não gravou nada): operador, motivos e a referência do e-mail — nunca o e-mail. */
export async function recordRefusal(i: { operador: string; pedido: string; email: string; customerId: string | null; reasons: string[] }) {
  await audit({ actorType: "system", action: "privacy.anonymize.refused", entityType: "customer", entityId: i.customerId,
    after: { by: i.operador, pedido: i.pedido, emailRef: auditEmailRef("privacy_anonymize", i.email), motivos: i.reasons.slice(0, 30) } });
}

/**
 * Executa (§14.2, passos 4 e 5): trava do e-mail + `FOR UPDATE` do cadastro, reconfere TUDO, anonimiza, grava a lápide e a auditoria
 * na mesma transação; depois do commit, apaga os arquivos. `beforeCommit` só para teste (corrida com o checkout).
 */
export async function executeAnonymization(i: { email: string; operador: string; pedido: string; identidade: string; now?: Date;
  /** de onde veio: o comando do terminal (padrão) ou a exclusão pedida pela conta (PR-L3, job) — vai para a auditoria */
  via?: "terminal" | "conta";
  /** PR-L3: conferido DENTRO da transação, já com o titular travado, antes das pré-condições; `false` → nada muda (`aborted`) */
  guard?: (tx: Tx) => Promise<boolean>;
  /** só para teste: corrida com o checkout (`beforeCommit`) e com o "Pagar" (`beforeApply`); queda ou falha no apagar (`deleteFiles`) */
  beforeCommit?: () => Promise<void>; beforeApply?: () => Promise<void>; deleteFiles?: (keys: string[]) => Promise<string[]> }): Promise<AnonymizeOutcome> {
  const email = norm(i.email); const now = i.now ?? new Date();
  if (isAnonymizedEmail(email)) return { status: "not_found" };
  const tombstoneId = randomUUID(); const anonEmail = newAnonymizedEmail(); const subjectRef = auditEmailRef("privacy_anonymize", email);
  const r = await db.$transaction(async (tx): Promise<AnonymizeOutcome | { status: "done"; applied: Applied; customerId: string | null }> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`privacy_anonymize|${email}`}, 0))`;
    const s = await resolveSubject(tx, email, true);
    if (!s) { const t = await alreadyDone(tx, email); return t ? { status: "already", at: t.createdAt } : { status: "not_found" }; }
    if (i.guard && !(await i.guard(tx))) return { status: "aborted" };
    const reasons = await anonymizationBlockers(tx, s, now);
    if (reasons.length) return { status: "refused", reasons, customerId: s.customerId };
    await i.beforeApply?.();
    const applied = await applyAnonymization(tx, { subject: s, anonEmail, now, tombstone: { id: tombstoneId, subjectRef }, marks: "compute" });
    await audit({ actorType: "system", action: "privacy.anonymized", entityType: "customer", entityId: s.customerId,
      after: { by: i.operador, pedido: i.pedido, identidade: i.identidade, via: i.via ?? "terminal", emailRef: subjectRef, lapide: tombstoneId, contagens: applied.counts } }, tx);
    await i.beforeCommit?.();
    return { status: "done", applied, customerId: s.customerId };
  }, { timeout: 120_000, maxWait: 60_000 });
  if (r.status === "refused") await recordRefusal({ operador: i.operador, pedido: i.pedido, email, customerId: r.customerId, reasons: r.reasons }).catch(() => undefined);
  if (r.status !== "done" || !("applied" in r)) return r as AnonymizeOutcome;
  // A-M1: a lápide já nasceu com tudo pendente; aqui só sai o que se confirmou apagado (queda ou erro no apagar → continua pendente)
  let left = r.applied.fileKeys;
  try { left = await (i.deleteFiles ?? deleteSubjectFiles)(r.applied.fileKeys); } catch { /* fica tudo pendente */ }
  await db.privacyTombstone.update({ where: { id: tombstoneId }, data: { filesPending: left } }).catch(() => undefined);
  return { status: "done", tombstoneId, customerId: r.customerId, counts: r.applied.counts, filesPending: left.length };
}
