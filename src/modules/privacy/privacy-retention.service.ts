/**
 * LGPD, PR-L4 — guarda e limpeza automática (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §2 e §10; R-08 §4.7, D-3, D-5, D-6, D-12, G-16).
 * Roda no worker (`privacy-retention`, trava própria do `runner`) e pelo comando `pnpm ops:privacy-retention` (mesma trava).
 *  - só limpa de verdade com `PRIVACY_RETENTION=on` (padrão: ensaio — M-3 da revisão do #102);
 *  - prazo medido pela data NO PRÓPRIO DADO, + 7 dias de folga: um banco restaurado de backup (≤ 12 meses, D-11) volta a ser limpo na rodada
 *    seguinte — a limpeza por prazo não precisa de lápide; só o comprador sem conta (a anonimização inteira do PR-L2) cria lápide;
 *  - nunca o que o fisco ou o CDC exige: pedido só depois do fim do 5º ano da sua data MAIS TARDIA (pagamento, nota, estorno, entrega… — M-1) e
 *    sem NENHUMA pré-condição de dinheiro (`anonymizationBlockers`);
 *  - uma transação por item, com o item travado e a condição conferida de novo dentro dela; o arquivo sai DENTRO dela, depois da reconferência
 *    (erro ≠ "não existe" desfaz e adia o item — A-B2); erro de um item é contado e a rodada segue (A-B5); teto de itens e de tempo;
 *    relógio do app conferido com o do banco; banco restaurado sem reaplicar as lápides → recusa (A-B6); ensaio (`dryRun`) não muda nada;
 *  - registro `privacy.retention.run` só com contagens (nunca nome, e-mail, documento ou texto).
 */
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { db, Prisma } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { auditEmailRef } from "@/modules/customers/customer-auth.service";
import { REMOVED_NAME, REMOVED_TEXT, newAnonymizedEmail } from "@/lib/anonymized-email";
import { REVIEW_ANON_NAME } from "@config/product-feedback";
import { privacyRetentionMode } from "@/lib/privacy-retention-mode";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { privateRoot } from "@/integrations/storage/local/local-private-storage";
import { restoreLockConflict } from "@/modules/auth/admin-mfa.service";
import { destinationFromEnv } from "@/modules/backup/setup";
import { ACTIVE_AFTER_SALES } from "@config/after-sales";
import { anonymizationBlockers, applyAnonymization, deleteSubjectFiles, resolveSubject, type Subject } from "./privacy-anonymize.service";
import { exportTombstones } from "./privacy-tombstones.service";

type Tx = Prisma.TransactionClient;

/** Prazos decididos pelo dono (R-08 §8) e as travas da rodada. */
export const RETENTION = {
  guestMonths: 6,                // D-6: comprador sem conta e sem pedido pago
  quoteMonths: 12,               // D-6: orçamento que não fechou, depois de vencer
  conversationMonths: 24,        // D-6: conversas, cancelamentos e devoluções (texto do cliente), depois de encerrados
  panelIpMonths: 6, panelIpExtraDays: 30,   // D-5: IP do login do painel
  loginIpMonths: 6,              // D-12: IP do login de cliente
  productQuestionDays: 90,
  reviewRemovedDays: 90,         // avaliação apagada pelo cliente: o vínculo (conta, pedido, nome) sai 90 dias depois (B-4 da revisão do #175)
  reviewHiddenTextMonths: 24,    // avaliações (PR 3, desenho §6): texto OCULTO pela equipe sai 24 meses depois de ocultado (a nota fica)       // perguntas públicas (PR 2, desenho §6): texto recusado, tirado da loja, levado ao particular ou apagado
  fiscalYears: 5,                // D-3: até o fim do 5º ano depois do ano da venda (data mais tardia do pedido — M-1)
  marginDays: 7,                 // folga: nada sai no dia exato (e um relógio adiantado em até 7 dias não apaga antes)
  batch: 100,                    // itens por categoria por rodada (o resto fica para a próxima)
  bulkBatch: 5_000,              // linhas por rodada nas categorias de IP e de auditoria
  maxClockSkewMs: 5 * 60_000,    // relógio do app × do banco
  // A-B8 da revisão do #102: o worker é SEQUENCIAL — enquanto a limpeza roda, os jobs de dinheiro (reservas, cobranças, estornos) esperam
  maxRunMs: 90_000,              // teto de tempo da rodada: passou, nenhum item novo começa
  itemTxMs: 30_000,              // teto da transação de um item
} as const;

export const CATEGORIES = ["guests", "quotes", "conversations", "afterSales", "fiscalOrders", "panelIp", "loginIp", "auditTo", "productQuestions", "reviewHiddenText"] as const;
export type Category = (typeof CATEGORIES)[number];
/** `errors`: itens que deram erro (contados; a rodada segue — A-B5) */
export type CategoryCount = { done: number; deferred: number; remaining: number; errors: number };
/** as categorias que apagam arquivo (foto, anexo, documento, etiqueta): sem alcançar a pasta privada, ficam de fora da rodada */
export const FILE_CATEGORIES: readonly Category[] = ["guests", "quotes", "conversations", "afterSales", "fiscalOrders"];
/** `partial`: a pasta dos arquivos privados não foi alcançada — só as categorias sem arquivo rodaram (`skipped` diz quais ficaram de fora) */
export type RetentionResult = { status: "ok" | "partial" | "refused"; reason?: string; dryRun: boolean; counts: Record<Category, CategoryCount>; skipped?: Category[];
  /** o problema da pasta privada (também no ensaio, que só avisa) */
  folder?: string; listExported?: boolean | null };

const DAY = 86_400_000;
const SP_OFFSET_MS = 3 * 3_600_000;   // horário de Brasília (UTC−3, sem horário de verão desde 2019, como o resto do projeto)
/** Meses de calendário, sem estourar o dia (A-B10 da revisão do #102: 31/08 − 6 meses = 28/02, não 03/03). */
function monthsBefore(d: Date, n: number) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() - n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}

/** Os cortes de cada categoria (dado mais velho que o corte = vencido). Exportado para o teste e para a auditoria da rodada. */
export function retentionCutoffs(now: Date) {
  const base = new Date(now.getTime() - RETENTION.marginDays * DAY);
  const spYear = new Date(base.getTime() - SP_OFFSET_MS).getUTCFullYear();
  return {
    guest: monthsBefore(base, RETENTION.guestMonths),
    quote: monthsBefore(base, RETENTION.quoteMonths),
    conversation: monthsBefore(base, RETENTION.conversationMonths),
    panelIp: new Date(monthsBefore(base, RETENTION.panelIpMonths).getTime() - RETENTION.panelIpExtraDays * DAY),
    loginIp: monthsBefore(base, RETENTION.loginIpMonths),
    productQuestion: new Date(base.getTime() - RETENTION.productQuestionDays * DAY),
    reviewHiddenText: monthsBefore(base, RETENTION.reviewHiddenTextMonths),
    reviewRemoved: new Date(base.getTime() - RETENTION.reviewRemovedDays * DAY),
    // venda em 2026 (horário de Brasília) → guardada até 31/12/2031 → sai a partir de 01/01/2032 (+ folga): corte = 1º/jan do (ano − 5), 00h de Brasília
    fiscal: new Date(Date.UTC(spYear - RETENTION.fiscalYears, 0, 1) + SP_OFFSET_MS),
  };
}
type Cuts = ReturnType<typeof retentionCutoffs>;

export type RunOptions = {
  /** só para teste: a hora do app e a do banco (sem eles: o relógio do processo e o `now()` do banco) */
  now?: Date; dbNow?: Date;
  dryRun?: boolean;
  /** itens por categoria nesta rodada (o comando aceita `--lote`) */
  batch?: number;
  /** só para teste: o armazenamento (erro ≠ "não existe" adia o item), uma queda depois de cada item e um erro/mudança antes da trava */
  removeFile?: (key: string) => Promise<"deleted" | "absent">;
  afterItem?: (category: Category) => Promise<void>;
  beforeLock?: (category: Category, id: string) => Promise<void>;
  /** só para teste: o teto de tempo da rodada */
  maxRunMs?: number;
  /** só para teste: a pasta dos arquivos privados que a rodada confere (padrão: a do armazenamento) */
  privateRoot?: string;
  /** o técnico conferiu a pasta e confirma que os arquivos conhecidos já não existem (`--confirmo-ausentes`): pula só a conferência da amostra */
  confirmAbsent?: boolean;
};

type Opts = RunOptions & { batch: number; dryRun: boolean; deadline: number; remove: (key: string) => Promise<"deleted" | "absent"> };

const isConcurrencyAbort = (e: unknown) => restoreLockConflict(e) || /\b40001\b|could not serialize/i.test(`${(e as Error)?.message ?? ""}`);
const ANON_LIKE = "%@anonimizado.invalid";
/** pagamento que é DINHEIRO (recebido, estornado, contestado): pedido assim é guarda fiscal (D-3) */
const MONEY_PAYMENT = ["approved", "partially_refunded", "refunded", "chargeback", "in_analysis"];

/**
 * M-1 da revisão do #102: a data de referência da guarda fiscal é a MAIS TARDIA do pedido (lado seguro) — pedido, pagamento, envio, entrega,
 * cancelamento, cobranças, estornos, notas e documentos, devoluções e pós-venda. "Qual data vale" é pergunta para o contador (NEXT_STEPS);
 * até a resposta, a mais tardia. `GREATEST` ignora nulos.
 * MÉDIA-B da conferência do delta: só datas de EVENTO — nunca `updated_at`, que o rastreio e a conciliação reescrevem sem fim (guarda sem prazo).
 */
const fiscalRef = Prisma.sql`GREATEST(o.placed_at, o.paid_at, o.shipped_at, o.delivered_at, o.cancelled_at,
  (SELECT max(p.created_at) FROM payments p WHERE p.order_id = o.id),
  (SELECT max(t.occurred_at) FROM payment_transactions t JOIN payments p ON p.id = t.payment_id WHERE p.order_id = o.id),
  (SELECT max(GREATEST(r.created_at, r.completed_at, r.effects_applied_at)) FROM payment_refunds r WHERE r.order_id = o.id),
  (SELECT max(GREATEST(d.created_at, d.issued_at)) FROM order_documents d WHERE d.order_id = o.id),
  (SELECT max(GREATEST(rc.created_at, rc.received_at, rc.resolved_at, rc.cancelled_at)) FROM return_cases rc WHERE rc.order_id = o.id),
  (SELECT max(GREATEST(s.created_at, s.posted_at, s.delivered_at)) FROM shipments s WHERE s.order_id = o.id),
  (SELECT max(e.occurred_at) FROM shipment_tracking_events e JOIN shipments s ON s.id = e.shipment_id WHERE s.order_id = o.id),
  (SELECT max(GREATEST(a.created_at, a.resolved_at)) FROM after_sales_requests a WHERE a.order_id = o.id))`;

/** A data de referência fiscal de um pedido (a que a limpeza usa) — para conferir e para o teste. */
export async function fiscalReferenceOf(orderId: string): Promise<Date | null> {
  const [r] = await db.$queryRaw<{ ref: Date | null }[]>`SELECT ${fiscalRef} AS ref FROM orders o WHERE o.id = ${orderId}::uuid`;
  return r?.ref ?? null;
}

/**
 * ALTA-1 da conferência do delta do #102: a limpeza de verdade só apaga arquivo se ALCANÇA os arquivos privados — senão "não existe" (ENOENT)
 * contaria como "apagado" e a foto ficaria no disco e no backup. Pasta inexistente, ou nenhum dos arquivos que o banco conhece (amostra) nela →
 * problema. Item 2 da conferência de cd142b2: a amostra pega os mais antigos e os mais NOVOS de cada tabela, e as etiquetas de devolução.
 */
async function privateFolderProblem(root: string, confirmAbsent = false): Promise<string | null> {
  try { if (!statSync(root).isDirectory()) return "a pasta dos arquivos privados não é uma pasta"; }
  catch { return "a pasta dos arquivos privados (PRIVATE_UPLOAD_DIR) não existe neste processo — monte o volume no worker"; }
  const keys = await db.$queryRaw<{ k: string }[]>`(SELECT storage_key AS k FROM quote_attachments LIMIT 8) UNION ALL (SELECT storage_key FROM quote_attachments ORDER BY created_at DESC LIMIT 7)
    UNION ALL (SELECT storage_key FROM support_attachments LIMIT 8) UNION ALL (SELECT storage_key FROM support_attachments ORDER BY created_at DESC LIMIT 7)
    UNION ALL (SELECT storage_key FROM after_sales_attachments LIMIT 5) UNION ALL (SELECT storage_key FROM after_sales_attachments ORDER BY created_at DESC LIMIT 5)
    UNION ALL (SELECT storage_key FROM order_documents LIMIT 5) UNION ALL (SELECT storage_key FROM order_documents ORDER BY created_at DESC LIMIT 5)
    UNION ALL (SELECT label_storage_key FROM return_shipments WHERE label_storage_key IS NOT NULL ORDER BY created_at DESC LIMIT 5)`;
  if (!confirmAbsent && keys.length && !keys.some(({ k }) => existsSync(path.join(root, ...k.split("/")))))
    return `nenhum dos ${keys.length} arquivo(s) que o banco conhece está na pasta dos arquivos privados — é a pasta certa (o volume montado)? Se ela é a certa e os arquivos já sumiram, rode o comando com --confirmo-ausentes`;
  return null;
}
/** pedido que ainda é guarda fiscal: tem dinheiro (status ou pagamento) e a data mais tardia não passou do corte */
const moneyInFiscalWindow = (c: Cuts) => Prisma.sql`${fiscalRef} >= ${c.fiscal}
  AND (o.status::text NOT IN ('awaiting_payment', 'cancelled') OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status::text = ANY(${MONEY_PAYMENT}::text[])))`;

/** O item deixou de poder ser limpo DEPOIS da reconferência (o arquivo não saiu): desfaz a transação e adia. */
class DeferItem extends Error { constructor() { super("adiado"); this.name = "DeferItem"; } }
/** Apaga os arquivos DENTRO da transação do item, depois da reconferência sob a trava (A-B2): só "apagado" ou "não existe" contam. */
async function removeFilesOrDefer(keys: string[], remove: Opts["remove"]) {
  try { for (const k of keys) await remove(k); } catch { throw new DeferItem(); }
}

/**
 * Um item: hook de teste, transação travada (`work` reconfere e faz tudo; devolve false = deixou de valer), contagem. Erro do armazenamento
 * ou concorrência → adiado; outro erro → contado (A-B5) e a rodada segue. `afterItem` fica FORA (é a "queda" simulada: propaga).
 */
async function item(o: Opts, cat: Category, id: string, out: CategoryCount, work: (tx: Tx) => Promise<boolean>, afterCommit?: () => Promise<void>) {
  let ok = false;
  try {
    await o.beforeLock?.(cat, id);
    ok = await db.$transaction(work, { timeout: RETENTION.itemTxMs, maxWait: 10_000 });
  } catch (e) {
    if (e instanceof DeferItem || isConcurrencyAbort(e)) out.deferred++;
    else out.errors++;
    return;
  }
  if (!ok) return;
  out.done++;
  // só DEPOIS do commit confirmado (autorrevisão da revisão do #102: um commit que falha não pode levar arquivos junto)
  await afterCommit?.();
  await o.afterItem?.(cat);
}
const stop = (o: Opts, out: CategoryCount) => out.done >= o.batch || Date.now() > o.deadline;

// ---------------------------------------------------------------- 1. comprador sem conta (D-6) — a anonimização inteira do PR-L2
const guestCandidates = (c: Cuts, limit: number) => db.$queryRaw<{ id: string; email: string }[]>`
  SELECT cu.id::text, cu.email FROM customers cu
  WHERE cu.is_guest AND cu.deleted_at IS NULL AND cu.created_at < ${c.guest} AND cu.updated_at < ${c.guest} AND lower(cu.email) NOT LIKE ${ANON_LIKE}
    -- nenhuma atividade recente (pedido, orçamento do mesmo e-mail — igualdade EXATA, V-55 —, conversa, pós-venda)
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE (o.customer_id = cu.id OR lower(o.customer_snapshot->>'email') = lower(cu.email)) AND o.placed_at >= ${c.guest})
    AND NOT EXISTS (SELECT 1 FROM quotes q WHERE lower(q.email) = lower(cu.email) AND greatest(q.created_at, q.updated_at) >= ${c.guest})
    AND NOT EXISTS (SELECT 1 FROM support_cases s WHERE s.customer_id = cu.id AND s.last_message_at >= ${c.guest})
    AND NOT EXISTS (SELECT 1 FROM after_sales_requests a WHERE a.customer_id = cu.id AND a.updated_at >= ${c.guest})
    -- sem pedido com dinheiro dentro da guarda fiscal (D-3, pela data mais tardia — M-1): esse comprador fica até o pedido sair da guarda
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE (o.customer_id = cu.id OR lower(o.customer_snapshot->>'email') = lower(cu.email)) AND ${moneyInFiscalWindow(c)})
  ORDER BY cu.id LIMIT ${limit}`;

/** Dentro da transação, com o titular travado: ainda é comprador sem conta, sem atividade e sem dinheiro na guarda? (mesmas regras do SQL) */
async function guestStillDue(tx: Tx, customerId: string, s: Subject, c: Cuts) {
  const [cu] = await tx.$queryRaw<{ is_guest: boolean; deleted: boolean; created_at: Date; updated_at: Date }[]>`
    SELECT is_guest, deleted_at IS NOT NULL AS deleted, created_at, updated_at FROM customers WHERE id = ${customerId}::uuid`;
  if (!cu || !cu.is_guest || cu.deleted || cu.created_at >= c.guest || cu.updated_at >= c.guest) return false;
  if (s.orders.some((o) => o.placed_at >= c.guest)) return false;
  const ids = s.orders.map((o) => o.id);
  if (s.quotes.length) {
    const [q] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM quotes WHERE id = ANY(${s.quotes.map((x) => x.id)}::uuid[]) AND greatest(created_at, updated_at) >= ${c.guest}`;
    if (q!.n) return false;
  }
  const [x] = await tx.$queryRaw<{ n: number }[]>`SELECT
    (SELECT count(*) FROM support_cases WHERE customer_id = ${customerId}::uuid AND last_message_at >= ${c.guest})
    + (SELECT count(*) FROM after_sales_requests WHERE customer_id = ${customerId}::uuid AND updated_at >= ${c.guest})
    + (SELECT count(*) FROM orders o WHERE o.id = ANY(${ids}::uuid[]) AND ${moneyInFiscalWindow(c)})
    AS n`;
  return Number(x!.n) === 0;
}

/** A foto do cliente e o endereço do pedido, sem dado da pessoa (cidade e UF ficam: estatística). Usado no comprador sem conta e no pedido fiscal. */
async function scrubOrderSnapshot(tx: Tx, orderId: string, anonEmail: string) {
  await tx.$executeRaw`UPDATE orders SET
      customer_snapshot = jsonb_build_object('name', ${REMOVED_NAME}::text, 'email',
        CASE WHEN lower(customer_snapshot->>'email') LIKE ${ANON_LIKE} THEN customer_snapshot->>'email' ELSE ${anonEmail}::text END, 'phone', NULL, 'document', NULL),
      shipping_address = jsonb_build_object('recipient', ${REMOVED_NAME}::text, 'zip', NULL, 'street', '[removido]', 'number', '', 'complement', NULL, 'district', '',
        'city', shipping_address->>'city', 'state', shipping_address->>'state'),
      notes_customer = NULL, notes_internal = NULL, updated_at = now()
    WHERE id = ${orderId}::uuid`;
}

async function guests(c: Cuts, o: Opts, now: Date, out: CategoryCount) {
  const scan = await guestCandidates(c, o.batch * 5);
  for (const g of scan) {
    if (stop(o, out)) break;
    const email = g.email.trim().toLowerCase();
    if (o.dryRun) {   // ensaio: só lê, SEM travar nada (nenhum "Pagar" ou checkout espera por um ensaio)
      const s = await resolveSubject(db, email, false);
      if (!s || s.customerId !== g.id || !(await guestStillDue(db as unknown as Tx, g.id, s, c))) continue;
      if ((await anonymizationBlockers(db, s, now, { fiscalExpired: true })).length) out.deferred++; else out.done++;
      continue;
    }
    let made: { tombstoneId: string; fileKeys: string[] } | null = null;
    await item(o, "guests", g.id, out, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`privacy_anonymize|${email}`}, 0))`;   // a MESMA trava do comando do L2
      const s = await resolveSubject(tx, email, true);
      if (!s || s.customerId !== g.id || !(await guestStillDue(tx, g.id, s, c))) return false;
      // cobrança/estorno em dúvida, pós-venda aberto…: nunca. `fiscalExpired`: todo pedido com dinheiro dele já saiu da guarda (guestStillDue) — um envio
      // extraviado não prende o comprador para sempre; as pré-condições de dinheiro continuam todas
      if ((await anonymizationBlockers(tx, s, now, { fiscalExpired: true })).length) throw new DeferItem();
      const anonEmail = newAnonymizedEmail(); const tombstoneId = randomUUID(); const subjectRef = auditEmailRef("privacy_anonymize", email);
      const applied = await applyAnonymization(tx, { subject: s, anonEmail, now, tombstone: { id: tombstoneId, subjectRef }, marks: "compute" });
      for (const ord of s.orders) await scrubOrderSnapshot(tx, ord.id, anonEmail);   // pedidos sem dinheiro (ou já fora da guarda fiscal)
      await audit({ actorType: "system", action: "privacy.anonymized", entityType: "customer", entityId: s.customerId,
        after: { by: "guarda automática", via: "guarda", motivo: "D-6: comprador sem conta, 6 meses sem atividade e sem pedido pago", emailRef: subjectRef, lapide: tombstoneId, contagens: applied.counts } }, tx);
      made = { tombstoneId, fileKeys: applied.fileKeys };
      return true;
    }, async () => {   // só com o commit confirmado. Como no L2 (A-M1): a lápide nasceu com tudo pendente; só sai o que se confirmou apagado
      const m = made as { tombstoneId: string; fileKeys: string[] } | null;
      if (!m) return;
      let left = m.fileKeys;
      try { left = await deleteSubjectFiles(m.fileKeys); } catch { /* fica pendente; a prontidão avisa */ }
      await db.privacyTombstone.update({ where: { id: m.tombstoneId }, data: { filesPending: left } }).catch(() => undefined);
    });
  }
  out.remaining = Math.max(0, scan.length - out.done - out.deferred - out.errors);
}

// ---------------------------------------------------------------- 2. orçamento que não fechou (D-6)
const quoteDue = (c: Cuts) => Prisma.sql`q.status::text NOT IN ('accepted', 'converted') AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.quote_id = q.id)
  AND greatest(coalesce(q.valid_until, q.created_at), q.updated_at, q.created_at) < ${c.quote} AND lower(q.email) NOT LIKE ${ANON_LIKE}`;

async function quotes(c: Cuts, o: Opts, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM quotes q WHERE ${quoteDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT q.id::text FROM quotes q WHERE ${quoteDue(c)} ORDER BY q.id LIMIT ${o.batch * 5}`;
  for (const q of scan) {
    if (stop(o, out)) break;
    if (o.dryRun) { out.done++; continue; }
    await item(o, "quotes", q.id, out, async (tx) => {
      const [still] = await tx.$queryRaw<{ id: string }[]>`SELECT q.id::text FROM quotes q WHERE q.id = ${q.id}::uuid AND ${quoteDue(c)} FOR UPDATE OF q`;
      if (!still) return false;
      await removeFilesOrDefer((await tx.quoteAttachment.findMany({ where: { quoteId: q.id }, select: { storageKey: true } })).map((a) => a.storageKey), o.remove);
      // os mesmos campos que o L2 limpa num orçamento sem pedido + o e-mail (nenhuma consulta pelo e-mail antigo o encontra)
      await tx.quote.update({ where: { id: q.id }, data: { email: newAnonymizedEmail(), name: REMOVED_NAME, phone: "", document: null, company: null, zip: null, message: null } });
      await tx.quoteAttachment.deleteMany({ where: { quoteId: q.id } });
      await tx.customerAccessCode.deleteMany({ where: { quoteId: q.id } });
      return true;
    });
  }
  out.remaining = Math.max(0, total - out.done - out.deferred - out.errors);
}

// ---------------------------------------------------------------- 3. conversa encerrada (D-6) — só o texto e os anexos DO CLIENTE
const caseDue = (c: Cuts) => Prisma.sql`sc.status = 'resolved' AND coalesce(sc.resolved_at, sc.last_message_at) < ${c.conversation}
  AND (EXISTS (SELECT 1 FROM support_messages m WHERE m.case_id = sc.id AND m.author_type = 'customer' AND m.body <> ${REMOVED_TEXT})
    OR EXISTS (SELECT 1 FROM support_attachments a JOIN support_messages m ON m.id = a.message_id WHERE a.case_id = sc.id AND m.author_type = 'customer'))`;

async function conversations(c: Cuts, o: Opts, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM support_cases sc WHERE ${caseDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT sc.id::text FROM support_cases sc WHERE ${caseDue(c)} ORDER BY sc.id LIMIT ${o.batch * 5}`;
  for (const k of scan) {
    if (stop(o, out)) break;
    if (o.dryRun) { out.done++; continue; }
    await item(o, "conversations", k.id, out, async (tx) => {
      const [still] = await tx.$queryRaw<{ id: string }[]>`SELECT sc.id::text FROM support_cases sc WHERE sc.id = ${k.id}::uuid AND ${caseDue(c)} FOR UPDATE OF sc`;
      if (!still) return false;
      const files = await tx.supportAttachment.findMany({ where: { caseId: k.id, message: { authorType: "customer" } }, select: { id: true, storageKey: true } });
      await removeFilesOrDefer(files.map((f) => f.storageKey), o.remove);
      await tx.$executeRaw`SELECT set_config('infinity.privacy_anonymize', 'on', true)`;   // a exceção estreita do trigger do L2, só nesta transação
      await tx.$executeRaw`UPDATE support_messages SET body = ${REMOVED_TEXT} WHERE case_id = ${k.id}::uuid AND author_type = 'customer' AND body <> ${REMOVED_TEXT}`;
      await tx.supportAttachment.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
      return true;
    });
  }
  out.remaining = Math.max(0, total - out.done - out.deferred - out.errors);
}

// ---------------------------------------------------------------- 4. pós-venda encerrado (D-6) — o texto e as fotos do cliente
const afterSalesDue = (c: Cuts) => Prisma.sql`a.status <> ALL(${[...ACTIVE_AFTER_SALES]}::text[]) AND a.updated_at < ${c.conversation}
  AND ((a.details IS NOT NULL AND a.details <> ${REMOVED_TEXT}) OR EXISTS (SELECT 1 FROM after_sales_attachments f WHERE f.after_sales_request_id = a.id))`;

async function afterSales(c: Cuts, o: Opts, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM after_sales_requests a WHERE ${afterSalesDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT a.id::text FROM after_sales_requests a WHERE ${afterSalesDue(c)} ORDER BY a.id LIMIT ${o.batch * 5}`;
  for (const r of scan) {
    if (stop(o, out)) break;
    if (o.dryRun) { out.done++; continue; }
    await item(o, "afterSales", r.id, out, async (tx) => {
      const [still] = await tx.$queryRaw<{ id: string }[]>`SELECT a.id::text FROM after_sales_requests a WHERE a.id = ${r.id}::uuid AND ${afterSalesDue(c)} FOR UPDATE OF a`;
      if (!still) return false;
      const files = await tx.afterSalesAttachment.findMany({ where: { afterSalesRequestId: r.id }, select: { id: true, storageKey: true } });
      await removeFilesOrDefer(files.map((f) => f.storageKey), o.remove);
      await tx.$executeRaw`UPDATE after_sales_requests SET details = ${REMOVED_TEXT} WHERE id = ${r.id}::uuid AND details IS NOT NULL`;
      await tx.afterSalesAttachment.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
      return true;
    });
  }
  out.remaining = Math.max(0, total - out.done - out.deferred - out.errors);
}

// ---------------------------------------------------------------- 5. pedido fora da guarda fiscal (D-3) — nunca com dinheiro em dúvida
const fiscalDue = (c: Cuts) => Prisma.sql`${fiscalRef} < ${c.fiscal}
  AND (o.customer_snapshot->>'name' IS DISTINCT FROM ${REMOVED_NAME} OR o.shipping_address->>'street' IS DISTINCT FROM '[removido]'
    OR EXISTS (SELECT 1 FROM order_documents d WHERE d.order_id = o.id)
    OR EXISTS (SELECT 1 FROM return_shipments rs JOIN return_cases rc ON rc.id = rs.return_case_id WHERE rc.order_id = o.id AND rs.label_storage_key IS NOT NULL))`;
type FiscalRow = { id: string; number: bigint; status: string; delivered_at: Date | null; placed_at: Date };
/** O pedido, no formato do titular do L2. Com `lock`, travado e com o corte conferido de novo (dentro da transação). */
const fiscalRow = (cl: Prisma.TransactionClient | typeof db, id: string, c: Cuts, lock: boolean) => lock
  ? cl.$queryRaw<FiscalRow[]>`SELECT o.id::text, o.number, o.status::text, COALESCE(o.delivered_at, (SELECT max(s.delivered_at) FROM shipments s WHERE s.order_id = o.id)) AS delivered_at, o.placed_at
      FROM orders o WHERE o.id = ${id}::uuid AND ${fiscalDue(c)} FOR UPDATE OF o`
  : cl.$queryRaw<FiscalRow[]>`SELECT o.id::text, o.number, o.status::text, COALESCE(o.delivered_at, (SELECT max(s.delivered_at) FROM shipments s WHERE s.order_id = o.id)) AS delivered_at, o.placed_at
      FROM orders o WHERE o.id = ${id}::uuid`;
/** o pedido sozinho, no formato do titular do L2: as MESMAS pré-condições de dinheiro (§14.3) valem para ele */
// `customerId` nulo: o L2 tipa o titular como sempre com cadastro (a leitura do `[cust]` não diz que pode faltar), mas trata nulo em tudo
const orderOnly = (r: FiscalRow) => ({ email: "", customerId: null, orders: [r], quotes: [] }) as unknown as Subject;

async function fiscalOrders(c: Cuts, o: Opts, now: Date, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM orders o WHERE ${fiscalDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT o.id::text FROM orders o WHERE ${fiscalDue(c)} ORDER BY o.id LIMIT ${o.batch * 5}`;
  for (const x of scan) {
    if (stop(o, out)) break;
    const [row] = await fiscalRow(db, x.id, c, false);
    if (!row || (await anonymizationBlockers(db, orderOnly(row), now, { fiscalExpired: true })).length) { out.deferred++; continue; }
    if (o.dryRun) { out.done++; continue; }
    await item(o, "fiscalOrders", x.id, out, async (tx) => {
      const [locked] = await fiscalRow(tx, x.id, c, true);
      if (!locked || (await anonymizationBlockers(tx, orderOnly(locked), now, { fiscalExpired: true })).length) throw new DeferItem();   // conferido de novo, sob a trava
      const docs = await tx.orderDocument.findMany({ where: { orderId: x.id }, select: { id: true, storageKey: true } });
      const labels = await tx.$queryRaw<{ id: string; key: string }[]>`SELECT rs.id::text, rs.label_storage_key AS key FROM return_shipments rs JOIN return_cases rc ON rc.id = rs.return_case_id
        WHERE rc.order_id = ${x.id}::uuid AND rs.label_storage_key IS NOT NULL`;
      await removeFilesOrDefer([...docs.map((d) => d.storageKey), ...labels.map((l) => l.key)], o.remove);
      await scrubOrderSnapshot(tx, x.id, newAnonymizedEmail());
      await tx.orderDocument.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } });
      if (labels.length) await tx.$executeRaw`UPDATE return_shipments SET label_storage_key = NULL, label_content_type = NULL WHERE id = ANY(${labels.map((l) => l.id)}::uuid[])`;
      return true;
    });
  }
  out.remaining = Math.max(0, total - out.done - out.deferred - out.errors);
}

// ---------------------------------------------------------------- 6 a 8: linhas em massa (IPs e o e-mail antigo na auditoria)
async function bulk(o: Opts & { bulk: number }, out: CategoryCount, count: () => Promise<number>, apply: (limit: number) => Promise<number>) {
  const total = await count();
  if (o.dryRun) out.done = Math.min(total, o.bulk);
  else try { out.done = await apply(o.bulk); } catch { out.errors++; }
  out.remaining = Math.max(0, total - out.done);
}
const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
/** destinatário completo (não mascarado, não anonimizado) em `after.to` de `email.sent.*` (G-16) */
const fullTo = Prisma.sql`action LIKE 'email.sent.%' AND after->>'to' ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND after->>'to' !~ '^[^@[:space:]][*][*][*]@'
  AND lower(after->>'to') NOT LIKE ${ANON_LIKE}`;

const empty = () => Object.fromEntries(CATEGORIES.map((k) => [k, { done: 0, deferred: 0, remaining: 0, errors: 0 }])) as Record<Category, CategoryCount>;
async function refuse(reason: string, code: string, dryRun: boolean): Promise<RetentionResult> {
  await audit({ actorType: "system", action: "privacy.retention.refused", entityType: "privacy", entityId: null, after: { reason: code, dryRun } }).catch(() => undefined);
  return { status: "refused", reason, dryRun, counts: empty() };
}

/** Uma rodada. Sem `now`/`dbNow`, os relógios reais (o do banco é a referência). De verdade (sem `dryRun`) só com `PRIVACY_RETENTION=on`. */
export async function runRetention(opts: RunOptions = {}): Promise<RetentionResult> {
  const dryRun = !!opts.dryRun;
  // M-3 da revisão do #102: apagar é irreversível — só com a chave ligada de propósito (o job também só pede isto com `on`)
  if (!dryRun && privacyRetentionMode() !== "on")
    return refuse("a limpeza de verdade está DESLIGADA (PRIVACY_RETENTION não é `on`) — rode o ensaio e, conferido, ligue a chave", "chave", dryRun);
  const appNow = opts.now ?? new Date();
  const dbNow = opts.dbNow ?? (await db.$queryRaw<{ now: Date }[]>`SELECT now() AS now`)[0]!.now;
  if (Math.abs(appNow.getTime() - dbNow.getTime()) > RETENTION.maxClockSkewMs)
    return refuse(`relógio do app e do banco desencontrados em ${Math.round(Math.abs(appNow.getTime() - dbNow.getTime()) / 60_000)} min — nada foi limpo; acerte o relógio (NTP)`, "relogio", dryRun);
  // A-B6: banco restaurado com as lápides ainda não reaplicadas — limpar agora brigaria com o `ops:privacy-reapply` (e ele é o caminho certo)
  if (await db.privacyRestoreMark.count({ where: { appliedAt: null } }))
    return refuse("banco restaurado sem reaplicar as lápides — rode `ops:privacy-reapply` antes; nada foi limpo", "restauracao", dryRun);
  // ALTA-1 da conferência do delta do #102: sem alcançar os arquivos privados, apagar a linha deixaria a foto no disco e no backup. Item 2 da
  // conferência de cd142b2: a recusa não para mais a rodada INTEIRA nem fica calada — só as categorias com arquivo ficam de fora (IP e e-mail na
  // auditoria seguem), a recusa vai para a auditoria e a Prontidão (`PRIVACY_RETENTION_RUN`) avisa. O ensaio também confere (avisa antes do `on`).
  let folder: string | null;
  try { folder = await privateFolderProblem(opts.privateRoot ?? privateRoot(), !!opts.confirmAbsent); } catch (e) { folder = `a pasta dos arquivos privados é inválida (${(e as Error).message.slice(0, 120)})`; }
  const skipped: Category[] = folder && !dryRun ? [...FILE_CATEGORIES] : [];
  if (folder && !dryRun)
    await audit({ actorType: "system", action: "privacy.retention.refused", entityType: "privacy", entityId: null, after: { reason: "pasta", dryRun, skipped } }).catch(() => undefined);
  const runs = (k: Category) => !skipped.includes(k);
  const now = dbNow;
  const c = retentionCutoffs(now);
  const o: Opts = { ...opts, dryRun, batch: Math.max(1, Math.min(opts.batch ?? RETENTION.batch, 10_000)), deadline: Date.now() + (opts.maxRunMs ?? RETENTION.maxRunMs),
    remove: opts.removeFile ?? ((k: string) => getPrivateFileStorage().remove(k)) };
  const counts = empty();
  let listExported: boolean | null = null;
  try {
    if (runs("guests")) await guests(c, o, now, counts.guests);
    if (runs("quotes")) await quotes(c, o, counts.quotes);
    if (runs("conversations")) await conversations(c, o, counts.conversations);
    if (runs("afterSales")) await afterSales(c, o, counts.afterSales);
    if (runs("fiscalOrders")) await fiscalOrders(c, o, now, counts.fiscalOrders);
    // A-B7 da revisão do #102: `--lote` também limita as categorias em massa
    const b = { ...o, bulk: Math.min(RETENTION.bulkBatch, opts.batch ?? RETENTION.bulkBatch) };
    await bulk(b, counts.panelIp,
      async () => (await n(db.$queryRaw`SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'auth.%' AND ip IS NOT NULL AND created_at < ${c.panelIp}`))
        + (await n(db.$queryRaw`SELECT count(*)::int AS n FROM admin_sessions WHERE ip IS NOT NULL AND created_at < ${c.panelIp}`)),
      async (lim) => (await db.$executeRaw`UPDATE audit_logs SET ip = NULL WHERE id IN (SELECT id FROM audit_logs WHERE action LIKE 'auth.%' AND ip IS NOT NULL AND created_at < ${c.panelIp} LIMIT ${lim})`)
        + (await db.$executeRaw`UPDATE admin_sessions SET ip = NULL WHERE id IN (SELECT id FROM admin_sessions WHERE ip IS NOT NULL AND created_at < ${c.panelIp} LIMIT ${lim})`));
    await bulk(b, counts.loginIp,
      () => n(db.$queryRaw`SELECT count(*)::int AS n FROM customer_login_events WHERE created_at < ${c.loginIp}`),
      (lim) => db.$executeRaw`DELETE FROM customer_login_events WHERE id IN (SELECT id FROM customer_login_events WHERE created_at < ${c.loginIp} LIMIT ${lim})`);
    // perguntas públicas (sem arquivo): o texto de quem perguntou sai 90 dias depois da decisão (data do EVENTO `decided_at`, nunca updated_at — V-57).
    // A pergunta PUBLICADA não entra: fica na loja enquanto o produto existir (o cliente apaga quando quiser).
    // M-2 da revisão do #171: a PENDENTE que nunca recebeu decisão também tem prazo — 90 dias pelo created_at (data do evento); ela é
    // encerrada como "apagada" (nunca foi à loja) com o texto removido, e sai da fila do painel.
    await bulk(b, counts.productQuestions,
      async () => (await n(db.$queryRaw`SELECT count(*)::int AS n FROM product_questions WHERE status IN ('rejected','unpublished','private','removed') AND body <> ${REMOVED_TEXT} AND decided_at < ${c.productQuestion}`))
        + (await n(db.$queryRaw`SELECT count(*)::int AS n FROM product_questions WHERE status = 'pending' AND created_at < ${c.productQuestion}`)),
      async (lim) => (await db.$executeRaw`UPDATE product_questions SET body = ${REMOVED_TEXT}, updated_at = now() WHERE id IN (SELECT id FROM product_questions
        WHERE status IN ('rejected','unpublished','private','removed') AND body <> ${REMOVED_TEXT} AND decided_at < ${c.productQuestion} LIMIT ${lim})`)
        + (await db.$executeRaw`UPDATE product_questions SET status = 'removed', body = ${REMOVED_TEXT}, decided_at = now(), version = version + 1, updated_at = now()
          WHERE id IN (SELECT id FROM product_questions WHERE status = 'pending' AND created_at < ${c.productQuestion} LIMIT ${lim})`));
    // avaliações: texto OCULTO há mais de 24 meses (data do EVENTO `text_hidden_at`, nunca updated_at); nota e nome ficam
    // B-4 da revisão do #175: avaliação APAGADA pelo cliente (texto já apagado) perde conta, pedido e nome 90 dias depois de apagada
    //   (`updated_at`: depois de apagada a linha não muda mais; o prazo de 90 dias só serve a reenvio/clique duplo)
    await bulk(b, counts.reviewHiddenText,
      async () => (await n(db.$queryRaw`SELECT count(*)::int AS n FROM product_reviews WHERE text_hidden_reason IS NOT NULL AND body IS NOT NULL AND body <> ${REMOVED_TEXT} AND text_hidden_at < ${c.reviewHiddenText}`))
        + (await n(db.$queryRaw`SELECT count(*)::int AS n FROM product_reviews WHERE status = 'removed' AND customer_id IS NOT NULL AND updated_at < ${c.reviewRemoved}`)),
      async (lim) => (await db.$executeRaw`UPDATE product_reviews SET body = ${REMOVED_TEXT}, updated_at = now() WHERE id IN (SELECT id FROM product_reviews
        WHERE text_hidden_reason IS NOT NULL AND body IS NOT NULL AND body <> ${REMOVED_TEXT} AND text_hidden_at < ${c.reviewHiddenText} LIMIT ${lim})`)
        + (await db.$executeRaw`UPDATE product_reviews SET customer_id = NULL, order_id = NULL, display_name = ${REVIEW_ANON_NAME}, updated_at = now() WHERE id IN (SELECT id FROM product_reviews
          WHERE status = 'removed' AND customer_id IS NOT NULL AND updated_at < ${c.reviewRemoved} LIMIT ${lim})`));
    await bulk(b, counts.auditTo,
      () => n(db.$queryRaw`SELECT count(*)::int AS n FROM audit_logs WHERE ${fullTo}`),
      (lim) => db.$executeRaw`UPDATE audit_logs SET after = jsonb_set(after, '{to}', to_jsonb(regexp_replace(after->>'to', '^([^@[:space:]])[^@[:space:]]*@', '\\1***@')))
        WHERE id IN (SELECT id FROM audit_logs WHERE ${fullTo} LIMIT ${lim})`);
  } finally {
    // A-B4: a lista de fora (L2 §14.6) leva toda lápide ainda não exportada — também depois de uma queda no meio; sem destino, a prontidão
    // (PRIVACY_TOMBSTONES) bloqueia até `ops:privacy-tombstones --exportar`
    if (!dryRun && (await db.privacyTombstone.count({ where: { exportedAt: null } }).catch(() => 0)))
      try { await exportTombstones({ destination: destinationFromEnv() }); listExported = true; } catch { listExported = false; }
  }
  await audit({ actorType: "system", action: "privacy.retention.run", entityType: "privacy", entityId: null,
    after: { dryRun, counts, listExported, pasta: !!folder, skipped, cortes: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.toISOString().slice(0, 10)])) } });
  if (skipped.length) return { status: "partial", reason: `${folder} — fotos, anexos e documentos ficaram de fora; IP e e-mail na auditoria foram limpos`, dryRun, counts, skipped, folder: folder!, listExported };
  return { status: "ok", dryRun, counts, ...(folder ? { folder } : {}), listExported };
}
