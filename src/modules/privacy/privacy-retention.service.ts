/**
 * LGPD, PR-L4 — guarda e limpeza automática (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §2; R-08 §4.7, D-3, D-5, D-6, D-12, G-16).
 * Roda no worker (`privacy-retention`, a cada 6 h, trava própria do `runner`) e pelo comando `pnpm ops:privacy-retention` (mesma trava).
 *  - prazo medido pela data NO PRÓPRIO DADO, + 7 dias de folga: um banco restaurado de backup (≤ 12 meses, D-11) volta a ser limpo na rodada
 *    seguinte — a limpeza por prazo não precisa de lápide; só o comprador sem conta (a anonimização inteira do PR-L2) cria lápide;
 *  - nunca o que o fisco ou o CDC exige: pedido só depois do fim do 5º ano da venda e sem NENHUMA pré-condição de dinheiro (`anonymizationBlockers`);
 *  - uma transação por item, com o item travado e a condição conferida de novo dentro dela; arquivo ANTES da linha (erro ≠ "não existe" adia o
 *    item inteiro); teto por rodada; relógio do app conferido com o do banco; ensaio (`dryRun`) não muda nada;
 *  - registro `privacy.retention.run` só com contagens (nunca nome, e-mail, documento ou texto).
 */
import { randomUUID } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { auditEmailRef } from "@/modules/customers/customer-auth.service";
import { REMOVED_NAME, REMOVED_TEXT, newAnonymizedEmail } from "@/lib/anonymized-email";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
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
  fiscalYears: 5,                // D-3: até o fim do 5º ano depois do ano da venda
  marginDays: 7,                 // folga: nada sai no dia exato (e um relógio adiantado em até 7 dias não apaga antes)
  batch: 100,                    // itens por categoria por rodada (o resto fica para a próxima)
  bulkBatch: 5_000,              // linhas por rodada nas categorias de IP e de auditoria
  maxClockSkewMs: 5 * 60_000,    // relógio do app × do banco
  maxRunMs: 8 * 60_000,          // tempo da rodada (a trava do worker dura até 10 min)
} as const;

export const CATEGORIES = ["guests", "quotes", "conversations", "afterSales", "fiscalOrders", "panelIp", "loginIp", "auditTo"] as const;
export type Category = (typeof CATEGORIES)[number];
export type CategoryCount = { done: number; deferred: number; remaining: number };
export type RetentionResult = { status: "ok" | "refused"; reason?: string; dryRun: boolean; counts: Record<Category, CategoryCount>; listExported?: boolean | null };

const DAY = 86_400_000;
const SP_OFFSET_MS = 3 * 3_600_000;   // horário de Brasília (UTC−3, sem horário de verão desde 2019, como o resto do projeto)
const monthsBefore = (d: Date, n: number) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() - n); return x; };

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
  /** só para teste: o armazenamento (erro ≠ "não existe" adia o item) e uma queda depois de cada item */
  removeFile?: (key: string) => Promise<"deleted" | "absent">;
  afterItem?: (category: Category) => Promise<void>;
  /** só para teste: o teto de tempo da rodada */
  maxRunMs?: number;
};

type Opts = RunOptions & { batch: number; dryRun: boolean; deadline: number };

const isConcurrencyAbort =(e: unknown) => restoreLockConflict(e) || /\b40001\b|could not serialize/i.test(`${(e as Error)?.message ?? ""}`);
const ANON_LIKE = "%@anonimizado.invalid";
/** pagamento que é DINHEIRO (recebido, estornado, contestado): pedido assim é guarda fiscal (D-3) */
const MONEY_PAYMENT = ["approved", "partially_refunded", "refunded", "chargeback", "in_analysis"];

/** Apaga os arquivos do item ANTES da linha: só "apagado" ou "não existe" contam; qualquer erro → o item fica inteiro para a próxima rodada. */
async function removeFiles(keys: string[], remove: NonNullable<RunOptions["removeFile"]>) {
  try { for (const k of keys) await remove(k); return true; } catch { return false; }
}

// ---------------------------------------------------------------- 1. comprador sem conta (D-6) — a anonimização inteira do PR-L2
const guestCandidates = (c: Cuts, limit: number) => db.$queryRaw<{ id: string; email: string }[]>`
  SELECT cu.id::text, cu.email FROM customers cu
  WHERE cu.is_guest AND cu.deleted_at IS NULL AND cu.created_at < ${c.guest} AND cu.updated_at < ${c.guest} AND lower(cu.email) NOT LIKE ${ANON_LIKE}
    -- nenhuma atividade recente (pedido, orçamento do mesmo e-mail — igualdade EXATA, V-55 —, conversa, pós-venda)
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE (o.customer_id = cu.id OR lower(o.customer_snapshot->>'email') = lower(cu.email)) AND o.placed_at >= ${c.guest})
    AND NOT EXISTS (SELECT 1 FROM quotes q WHERE lower(q.email) = lower(cu.email) AND greatest(q.created_at, q.updated_at) >= ${c.guest})
    AND NOT EXISTS (SELECT 1 FROM support_cases s WHERE s.customer_id = cu.id AND s.last_message_at >= ${c.guest})
    AND NOT EXISTS (SELECT 1 FROM after_sales_requests a WHERE a.customer_id = cu.id AND a.updated_at >= ${c.guest})
    -- sem pedido com dinheiro dentro da guarda fiscal (D-3): esse comprador fica até o pedido sair da guarda
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE (o.customer_id = cu.id OR lower(o.customer_snapshot->>'email') = lower(cu.email)) AND o.placed_at >= ${c.fiscal}
      AND (o.status::text NOT IN ('awaiting_payment', 'cancelled') OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status::text = ANY(${MONEY_PAYMENT}::text[]))))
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
    + (SELECT count(*) FROM orders o WHERE o.id = ANY(${ids}::uuid[]) AND o.placed_at >= ${c.fiscal}
        AND (o.status::text NOT IN ('awaiting_payment', 'cancelled') OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status::text = ANY(${MONEY_PAYMENT}::text[]))))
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
  let exported = false;
  for (const g of scan) {
    if (out.done >= o.batch || Date.now() > o.deadline) break;
    const email = g.email.trim().toLowerCase();
    if (o.dryRun) {   // ensaio: só lê, SEM travar nada (nenhum "Pagar" ou checkout espera por um ensaio)
      const s = await resolveSubject(db, email, false);
      if (!s || s.customerId !== g.id || !(await guestStillDue(db as unknown as Tx, g.id, s, c))) continue;
      if ((await anonymizationBlockers(db, s, now)).length) out.deferred++; else out.done++;
      continue;
    }
    try {
      const r = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`privacy_anonymize|${email}`}, 0))`;   // a MESMA trava do comando do L2
        const s = await resolveSubject(tx, email, true);
        if (!s || s.customerId !== g.id || !(await guestStillDue(tx, g.id, s, c))) return "skip" as const;
        if ((await anonymizationBlockers(tx, s, now)).length) return "deferred" as const;   // cobrança/estorno em dúvida, pós-venda aberto…: nunca
        const anonEmail = newAnonymizedEmail(); const tombstoneId = randomUUID(); const subjectRef = auditEmailRef("privacy_anonymize", email);
        const applied = await applyAnonymization(tx, { subject: s, anonEmail, now, tombstone: { id: tombstoneId, subjectRef }, marks: "compute" });
        for (const ord of s.orders) await scrubOrderSnapshot(tx, ord.id, anonEmail);   // pedidos sem dinheiro (ou já fora da guarda fiscal)
        await audit({ actorType: "system", action: "privacy.anonymized", entityType: "customer", entityId: s.customerId,
          after: { by: "guarda automática", via: "guarda", motivo: "D-6: comprador sem conta, 6 meses sem atividade e sem pedido pago", emailRef: subjectRef, lapide: tombstoneId, contagens: applied.counts } }, tx);
        return { tombstoneId, fileKeys: applied.fileKeys };
      }, { timeout: 120_000, maxWait: 60_000 });
      if (r === "skip") continue;
      if (r === "deferred") { out.deferred++; continue; }
      out.done++;
      // como no L2 (A-M1): a lápide nasceu com tudo pendente; só sai o que se confirmou apagado
      let left = r.fileKeys;
      try { left = await deleteSubjectFiles(r.fileKeys); } catch { /* fica pendente; a prontidão avisa */ }
      await db.privacyTombstone.update({ where: { id: r.tombstoneId }, data: { filesPending: left } }).catch(() => undefined);
      exported = true;
      await o.afterItem?.("guests");
    } catch (e) {
      if (isConcurrencyAbort(e)) { out.deferred++; continue; }   // o banco derrubou por concorrência: nada mudou, fica para a próxima
      throw e;
    }
  }
  out.remaining = Math.max(0, scan.length - out.done - out.deferred);
  return exported;
}

// ---------------------------------------------------------------- 2. orçamento que não fechou (D-6)
const quoteDue = (c: Cuts) => Prisma.sql`q.status::text NOT IN ('accepted', 'converted') AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.quote_id = q.id)
  AND greatest(coalesce(q.valid_until, q.created_at), q.updated_at, q.created_at) < ${c.quote} AND lower(q.email) NOT LIKE ${ANON_LIKE}`;

async function quotes(c: Cuts, o: Opts, remove: NonNullable<RunOptions["removeFile"]>, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM quotes q WHERE ${quoteDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT q.id::text FROM quotes q WHERE ${quoteDue(c)} ORDER BY q.id LIMIT ${o.batch * 5}`;
  for (const q of scan) {
    if (out.done >= o.batch || Date.now() > o.deadline) break;
    if (o.dryRun) { out.done++; continue; }
    const keys = (await db.quoteAttachment.findMany({ where: { quoteId: q.id }, select: { storageKey: true } })).map((a) => a.storageKey);
    if (!(await removeFiles(keys, remove))) { out.deferred++; continue; }
    const ok = await db.$transaction(async (tx) => {
      const [still] = await tx.$queryRaw<{ id: string }[]>`SELECT q.id::text FROM quotes q WHERE q.id = ${q.id}::uuid AND ${quoteDue(c)} FOR UPDATE OF q`;
      if (!still) return false;
      // os mesmos campos que o L2 limpa num orçamento sem pedido + o e-mail (nenhuma consulta pelo e-mail antigo o encontra)
      await tx.quote.update({ where: { id: q.id }, data: { email: newAnonymizedEmail(), name: REMOVED_NAME, phone: "", document: null, company: null, zip: null, message: null } });
      await tx.quoteAttachment.deleteMany({ where: { quoteId: q.id } });
      await tx.customerAccessCode.deleteMany({ where: { quoteId: q.id } });
      return true;
    });
    if (ok) { out.done++; await o.afterItem?.("quotes"); }
  }
  out.remaining = Math.max(0, total - out.done - out.deferred);
}

// ---------------------------------------------------------------- 3. conversa encerrada (D-6) — só o texto e os anexos DO CLIENTE
const caseDue = (c: Cuts) => Prisma.sql`sc.status = 'resolved' AND coalesce(sc.resolved_at, sc.last_message_at) < ${c.conversation}
  AND (EXISTS (SELECT 1 FROM support_messages m WHERE m.case_id = sc.id AND m.author_type = 'customer' AND m.body <> ${REMOVED_TEXT})
    OR EXISTS (SELECT 1 FROM support_attachments a JOIN support_messages m ON m.id = a.message_id WHERE a.case_id = sc.id AND m.author_type = 'customer'))`;

async function conversations(c: Cuts, o: Opts, remove: NonNullable<RunOptions["removeFile"]>, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM support_cases sc WHERE ${caseDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT sc.id::text FROM support_cases sc WHERE ${caseDue(c)} ORDER BY sc.id LIMIT ${o.batch * 5}`;
  for (const k of scan) {
    if (out.done >= o.batch || Date.now() > o.deadline) break;
    if (o.dryRun) { out.done++; continue; }
    const files = await db.supportAttachment.findMany({ where: { caseId: k.id, message: { authorType: "customer" } }, select: { id: true, storageKey: true } });
    if (!(await removeFiles(files.map((f) => f.storageKey), remove))) { out.deferred++; continue; }
    const ok = await db.$transaction(async (tx) => {
      const [still] = await tx.$queryRaw<{ id: string }[]>`SELECT sc.id::text FROM support_cases sc WHERE sc.id = ${k.id}::uuid AND ${caseDue(c)} FOR UPDATE OF sc`;
      if (!still) return false;
      await tx.$executeRaw`SELECT set_config('infinity.privacy_anonymize', 'on', true)`;   // a exceção estreita do trigger do L2, só nesta transação
      await tx.$executeRaw`UPDATE support_messages SET body = ${REMOVED_TEXT} WHERE case_id = ${k.id}::uuid AND author_type = 'customer' AND body <> ${REMOVED_TEXT}`;
      await tx.supportAttachment.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
      return true;
    });
    if (ok) { out.done++; await o.afterItem?.("conversations"); }
  }
  out.remaining = Math.max(0, total - out.done - out.deferred);
}

// ---------------------------------------------------------------- 4. pós-venda encerrado (D-6) — o texto e as fotos do cliente
const afterSalesDue = (c: Cuts) => Prisma.sql`a.status <> ALL(${[...ACTIVE_AFTER_SALES]}::text[]) AND a.updated_at < ${c.conversation}
  AND ((a.details IS NOT NULL AND a.details <> ${REMOVED_TEXT}) OR EXISTS (SELECT 1 FROM after_sales_attachments f WHERE f.after_sales_request_id = a.id))`;

async function afterSales(c: Cuts, o: Opts, remove: NonNullable<RunOptions["removeFile"]>, out: CategoryCount) {
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM after_sales_requests a WHERE ${afterSalesDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT a.id::text FROM after_sales_requests a WHERE ${afterSalesDue(c)} ORDER BY a.id LIMIT ${o.batch * 5}`;
  for (const r of scan) {
    if (out.done >= o.batch || Date.now() > o.deadline) break;
    if (o.dryRun) { out.done++; continue; }
    const files = await db.afterSalesAttachment.findMany({ where: { afterSalesRequestId: r.id }, select: { id: true, storageKey: true } });
    if (!(await removeFiles(files.map((f) => f.storageKey), remove))) { out.deferred++; continue; }
    const ok = await db.$transaction(async (tx) => {
      const [still] = await tx.$queryRaw<{ id: string }[]>`SELECT a.id::text FROM after_sales_requests a WHERE a.id = ${r.id}::uuid AND ${afterSalesDue(c)} FOR UPDATE OF a`;
      if (!still) return false;
      await tx.$executeRaw`UPDATE after_sales_requests SET details = ${REMOVED_TEXT} WHERE id = ${r.id}::uuid AND details IS NOT NULL`;
      await tx.afterSalesAttachment.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
      return true;
    });
    if (ok) { out.done++; await o.afterItem?.("afterSales"); }
  }
  out.remaining = Math.max(0, total - out.done - out.deferred);
}

// ---------------------------------------------------------------- 5. pedido fora da guarda fiscal (D-3) — nunca com dinheiro em dúvida
const fiscalDue = (c: Cuts) => Prisma.sql`o.placed_at < ${c.fiscal}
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

async function fiscalOrders(c: Cuts, o: Opts, remove: NonNullable<RunOptions["removeFile"]>, now: Date, out: CategoryCount) {

  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM orders o WHERE ${fiscalDue(c)}`;
  const scan = await db.$queryRaw<{ id: string }[]>`SELECT o.id::text FROM orders o WHERE ${fiscalDue(c)} ORDER BY o.id LIMIT ${o.batch * 5}`;
  for (const x of scan) {
    if (out.done >= o.batch || Date.now() > o.deadline) break;
    const [row] = await fiscalRow(db, x.id, c, false);
    if (!row || (await anonymizationBlockers(db, orderOnly(row), now)).length) { out.deferred++; continue; }
    if (o.dryRun) { out.done++; continue; }
    const docs = await db.orderDocument.findMany({ where: { orderId: x.id }, select: { id: true, storageKey: true } });
    const labels = await db.$queryRaw<{ id: string; key: string }[]>`SELECT rs.id::text, rs.label_storage_key AS key FROM return_shipments rs JOIN return_cases rc ON rc.id = rs.return_case_id
      WHERE rc.order_id = ${x.id}::uuid AND rs.label_storage_key IS NOT NULL`;
    if (!(await removeFiles([...docs.map((d) => d.storageKey), ...labels.map((l) => l.key)], remove))) { out.deferred++; continue; }
    const ok = await db.$transaction(async (tx) => {
      const [locked] = await fiscalRow(tx, x.id, c, true);
      if (!locked || (await anonymizationBlockers(tx, orderOnly(locked), now)).length) return false;   // conferido de novo, sob a trava
      await scrubOrderSnapshot(tx, x.id, newAnonymizedEmail());
      await tx.orderDocument.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } });
      if (labels.length) await tx.$executeRaw`UPDATE return_shipments SET label_storage_key = NULL, label_content_type = NULL WHERE id = ANY(${labels.map((l) => l.id)}::uuid[])`;
      return true;
    });
    if (ok) { out.done++; await o.afterItem?.("fiscalOrders"); } else out.deferred++;
  }
  out.remaining = Math.max(0, total - out.done - out.deferred);
}

// ---------------------------------------------------------------- 6 a 8: linhas em massa (IPs e o e-mail antigo na auditoria)
async function bulk(o: RunOptions & { bulk: number }, out: CategoryCount, count: () => Promise<number>, apply: (limit: number) => Promise<number>) {
  const total = await count();
  out.done = o.dryRun ? Math.min(total, o.bulk) : await apply(o.bulk);
  out.remaining = Math.max(0, total - out.done);
}
const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
/** destinatário completo (não mascarado, não anonimizado) em `after.to` de `email.sent.*` (G-16) */
const fullTo = Prisma.sql`action LIKE 'email.sent.%' AND after->>'to' ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND after->>'to' !~ '^[^@[:space:]][*][*][*]@'
  AND lower(after->>'to') NOT LIKE ${ANON_LIKE}`;

/** Uma rodada. Sem `now`/`dbNow`, os relógios reais (o do banco é a referência). */
export async function runRetention(opts: RunOptions = {}): Promise<RetentionResult> {
  const appNow = opts.now ?? new Date();
  const dbNow = opts.dbNow ?? (await db.$queryRaw<{ now: Date }[]>`SELECT now() AS now`)[0]!.now;
  const empty = () => Object.fromEntries(CATEGORIES.map((k) => [k, { done: 0, deferred: 0, remaining: 0 }])) as Record<Category, CategoryCount>;
  const dryRun = !!opts.dryRun;
  if (Math.abs(appNow.getTime() - dbNow.getTime()) > RETENTION.maxClockSkewMs) {
    const reason = `relógio do app e do banco desencontrados em ${Math.round(Math.abs(appNow.getTime() - dbNow.getTime()) / 60_000)} min — nada foi limpo; acerte o relógio (NTP)`;
    await audit({ actorType: "system", action: "privacy.retention.refused", entityType: "privacy", entityId: null, after: { reason: "relogio", dryRun } }).catch(() => undefined);
    return { status: "refused", reason, dryRun, counts: empty() };
  }
  const now = dbNow;
  const c = retentionCutoffs(now);
  // teto de TEMPO: a trava do worker vive numa transação de até 10 min (`runWithLock`) — passou de 8 min, nenhum item novo começa
  const o: Opts = { ...opts, dryRun, batch: Math.max(1, Math.min(opts.batch ?? RETENTION.batch, 10_000)), deadline: Date.now() + (opts.maxRunMs ?? RETENTION.maxRunMs) };
  const remove = opts.removeFile ?? ((k: string) => getPrivateFileStorage().remove(k));
  const counts = empty();

  const anonymizedGuests = await guests(c, o, now, counts.guests);
  await quotes(c, o, remove, counts.quotes);
  await conversations(c, o, remove, counts.conversations);
  await afterSales(c, o, remove, counts.afterSales);
  await fiscalOrders(c, o, remove, now, counts.fiscalOrders);
  const b = { ...o, bulk: RETENTION.bulkBatch };
  await bulk(b, counts.panelIp,
    async () => (await n(db.$queryRaw`SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'auth.%' AND ip IS NOT NULL AND created_at < ${c.panelIp}`))
      + (await n(db.$queryRaw`SELECT count(*)::int AS n FROM admin_sessions WHERE ip IS NOT NULL AND created_at < ${c.panelIp}`)),
    async (lim) => (await db.$executeRaw`UPDATE audit_logs SET ip = NULL WHERE id IN (SELECT id FROM audit_logs WHERE action LIKE 'auth.%' AND ip IS NOT NULL AND created_at < ${c.panelIp} LIMIT ${lim})`)
      + (await db.$executeRaw`UPDATE admin_sessions SET ip = NULL WHERE id IN (SELECT id FROM admin_sessions WHERE ip IS NOT NULL AND created_at < ${c.panelIp} LIMIT ${lim})`));
  await bulk(b, counts.loginIp,
    () => n(db.$queryRaw`SELECT count(*)::int AS n FROM customer_login_events WHERE created_at < ${c.loginIp}`),
    (lim) => db.$executeRaw`DELETE FROM customer_login_events WHERE id IN (SELECT id FROM customer_login_events WHERE created_at < ${c.loginIp} LIMIT ${lim})`);
  await bulk(b, counts.auditTo,
    () => n(db.$queryRaw`SELECT count(*)::int AS n FROM audit_logs WHERE ${fullTo}`),
    (lim) => db.$executeRaw`UPDATE audit_logs SET after = jsonb_set(after, '{to}', to_jsonb(regexp_replace(after->>'to', '^([^@[:space:]])[^@[:space:]]*@', '\\1***@')))
      WHERE id IN (SELECT id FROM audit_logs WHERE ${fullTo} LIMIT ${lim})`);

  // a lista de fora (L2 §14.6) leva as lápides novas — sem destino, a prontidão (PRIVACY_TOMBSTONES) bloqueia até `ops:privacy-tombstones --exportar`
  let listExported: boolean | null = null;
  if (anonymizedGuests) {
    try { await exportTombstones({ destination: destinationFromEnv() }); listExported = true; } catch { listExported = false; }
  }
  await audit({ actorType: "system", action: "privacy.retention.run", entityType: "privacy", entityId: null,
    after: { dryRun, counts, listExported, cortes: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.toISOString().slice(0, 10)])) } });
  return { status: "ok", dryRun, counts, listExported };
}
