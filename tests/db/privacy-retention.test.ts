/**
 * PR-L4 da LGPD — guarda e limpeza automática (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §2 e §6), escrito ANTES do código:
 *  - cada categoria sai DEPOIS do prazo + folga e fica ANTES (comprador sem conta, orçamento, conversa, pós-venda, pedido fiscal, IPs);
 *  - nunca toca pedido com dinheiro em dúvida, comprador com pedido pago dentro da guarda fiscal ou com atividade recente;
 *  - comprador sem conta usa a MESMA anonimização do PR-L2 (lápide, auditoria `privacy.anonymized` com `via: "guarda"`);
 *  - arquivo antes da linha (erro do armazenamento adia o item inteiro); queda no meio; lote; ensaio; relógio; trava do job.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";

type Counts = Record<string, { done: number; deferred: number; remaining: number }>;
type RunOut = { status: "ok" | "refused"; reason?: string; dryRun: boolean; counts: Counts };
type RunOpts = { now?: Date; dbNow?: Date; dryRun?: boolean; batch?: number; removeFile?: (key: string) => Promise<"deleted" | "absent">; afterItem?: (category: string) => Promise<void>; maxRunMs?: number; confirmAbsent?: boolean };
const svc = async () => (await import("@/modules/privacy/privacy-retention.service").catch(() => ({}))) as { runRetention?: (o: RunOpts) => Promise<RunOut> };
const runner = async () => (await import("@/jobs/runner").catch(() => ({}))) as { JOBS?: { name: string; lockKey: number; everySeconds: number }[] };

const NOW = new Date("2027-09-01T12:00:00Z");
const DAY = 86_400_000;
const before = (days: number, from = NOW) => new Date(from.getTime() - days * DAY);
const MARKER = "[removido a pedido do titular]";
const ANON_RE = /^removido-[0-9a-f]{24}@anonimizado\.invalid$/;
const mailer = new RecordingSender();
const OLD_TO_ORDER = randomUUID();

async function run(o: RunOpts = {}) {
  const { runRetention } = await svc();
  expect(typeof runRetention, "runRetention existe").toBe("function");
  const now = o.now ?? NOW;
  return runRetention!({ dbNow: now, ...o, now });
}

/** comprador SEM conta (R-87), com um pedido aguardando pagamento, tudo datado `ago` dias antes de NOW */
async function guest(email: string, ago: number) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
  const o = await placeOrder(t, null, { name: "Comprador Sem Conta", email, phone: "11933334444", document: "52998224725",
    address: { zip: "04567-000", street: "Rua da Compra", number: "77", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  const row = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { customerId: true } });
  await db.order.update({ where: { id: o.orderId }, data: { placedAt: before(ago), status: "cancelled" } });
  await db.$executeRaw`UPDATE customers SET created_at = ${before(ago)}, updated_at = ${before(ago)} WHERE id = ${row.customerId}::uuid`;
  return { ...o, customerId: row.customerId };
}
const putFile = async (key: string) => { await getPrivateFileStorage().put(key, Buffer.from("foto de teste")); return key; };
const fileExists = async (key: string) => (await getPrivateFileStorage().get(key)) !== null;

async function quote(email: string, status: "expired" | "accepted" | "rejected", validDaysAgo: number) {
  const q = await db.quote.create({ data: { name: "Quem Pediu Orçamento", email, phone: "11922223333", company: "Empresa X", document: "39053344705", zip: "04567000",
    message: "texto livre de quem pediu", status, validUntil: before(validDaysAgo), adminNotes: "nota da equipe" } });
  await db.$executeRaw`UPDATE quotes SET created_at = ${before(validDaysAgo + 30)}, updated_at = ${before(validDaysAgo)} WHERE id = ${q.id}::uuid`;
  const key = await putFile(`quotes/${q.id}/${randomUUID()}.jpg`);
  await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: key, contentType: "image/jpeg", sizeBytes: 13 } });
  return { id: q.id, key };
}

async function resolvedCase(customerId: string, resolvedDaysAgo: number) {
  const c = await db.supportCase.create({ data: { customerId, category: "other", subject: "Dúvida", status: "resolved", resolvedAt: before(resolvedDaysAgo), lastMessageAt: before(resolvedDaysAgo) } });
  const mc = await db.supportMessage.create({ data: { caseId: c.id, authorType: "customer", body: "mensagem do cliente com dado pessoal" } });
  await db.supportMessage.create({ data: { caseId: c.id, authorType: "staff", body: "resposta da equipe" } });
  const key = await putFile(`support/${c.id}/${randomUUID()}.jpg`);
  await db.supportAttachment.create({ data: { caseId: c.id, messageId: mc.id, storageKey: key, contentType: "image/jpeg", sizeBytes: 13, fileName: "foto.jpg" } });
  return { id: c.id, key };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests(mailer);
  process.env.PRIVACY_RETENTION = "on";   // M-3 da revisão do #102: sem a chave ligada a limpeza de verdade é recusada (o padrão é ensaio)
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = (await import("node:os")).tmpdir();
});
afterAll(async () => { setEmailSenderForTests(null); });

describe("o job está no worker, com trava própria", () => {
  it("privacy-retention no JOBS, lockKey único, no máximo a cada 6 h", async () => {
    const { JOBS } = await runner();
    const j = JOBS?.find((x) => x.name === "privacy-retention");
    expect(j, "job privacy-retention registrado").toBeTruthy();
    expect(new Set(JOBS!.map((x) => x.lockKey)).size).toBe(JOBS!.length);
    expect(j!.everySeconds).toBeLessThanOrEqual(21_600);
  });
});

describe("comprador sem conta (D-6: 6 meses, a mesma anonimização do PR-L2)", () => {
  let old: Awaited<ReturnType<typeof guest>>; let young: Awaited<ReturnType<typeof guest>>; let recentQuote: Awaited<ReturnType<typeof guest>>;
  let paid: { customerId: string }; let unknown: Awaited<ReturnType<typeof guest>>;
  beforeAll(async () => {
    old = await guest("velho-sem-conta@exemplo.com", 200);
    young = await guest("novo-sem-conta@exemplo.com", 170);
    recentQuote = await guest("com-orcamento-recente@exemplo.com", 200);
    await db.quote.create({ data: { name: "X", email: "com-orcamento-recente@exemplo.com", phone: "11900000000", status: "new_", createdAt: before(10) } });
    // pedido PAGO e entregue dentro da guarda fiscal: fica
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const p = await placeOrder(t, null, { name: "Pagou", email: "pagou-sem-conta@exemplo.com", phone: "11933334444",
      address: { zip: "04567-000", street: "Rua", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
    const pay = await db.payment.create({ data: { orderId: p.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 100, externalId: `ext-${p.orderId}` } });
    const { applyPaymentStatus } = await import("@/modules/payments/payments.service");
    await applyPaymentStatus(pay.id, "approved", { source: "manual" });
    // ENTREGUE há 190 dias (fora do arrependimento): as pré-condições do L2 NÃO barram — só a guarda fiscal (D-3) segura este comprador
    // (prova de mutação: com o pedido só "pago", o L2 já barrava e escondia a trava fiscal)
    const { changeOrderStatus, registerShipment } = await import("@/modules/orders/orders.service");
    await changeOrderStatus(admin, p.orderId, "preparing");
    await registerShipment(admin, p.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `TESTE${p.orderNumber}BR`, markShipped: true });
    await changeOrderStatus(admin, p.orderId, "delivered");
    paid = await db.order.findUniqueOrThrow({ where: { id: p.orderId }, select: { customerId: true } });
    await db.$executeRaw`UPDATE orders SET placed_at = ${before(200)}, delivered_at = ${before(190)} WHERE id = ${p.orderId}::uuid`;
    await db.$executeRaw`UPDATE shipments SET delivered_at = ${before(190)} WHERE order_id = ${p.orderId}::uuid`;
    await db.$executeRaw`UPDATE customers SET created_at = ${before(200)}, updated_at = ${before(200)} WHERE id = ${paid.customerId}::uuid`;
    // cobrança com resultado DESCONHECIDO: nunca vira "tudo certo" (CLAUDE.md) — adiado
    unknown = await guest("cobranca-desconhecida@exemplo.com", 200);
    await db.payment.create({ data: { orderId: unknown.orderId, gateway: "teste", method: "pix", status: "pending", creationStatus: "unknown", amountCents: 100, externalId: `ext-${unknown.orderId}` } });
  });

  it("depois de 6 meses + folga, sem atividade e sem pedido pago: anonimizado com a lápide do L2", async () => {
    const r = await run();
    expect(r.status).toBe("ok");
    const c = await db.customer.findUniqueOrThrow({ where: { id: old.customerId } });
    expect(c.email).toMatch(ANON_RE);
    expect(c.name).toBe("Cliente removido");
    expect(c.phone).toBeNull(); expect(c.document).toBeNull(); expect(c.deletedAt).not.toBeNull();
    const snap = (await db.order.findUniqueOrThrow({ where: { id: old.orderId }, select: { customerSnapshot: true } })).customerSnapshot as { email: string };
    expect(snap.email).toMatch(ANON_RE);
    expect(await db.privacyTombstone.count({ where: { customerId: old.customerId } })).toBe(1);
    const a = await db.auditLog.findFirst({ where: { action: "privacy.anonymized", entityId: old.customerId } });
    expect((a?.after as { via?: string })?.via).toBe("guarda");
    expect(JSON.stringify(a?.after)).not.toContain("velho-sem-conta");
  });
  it("antes do prazo, com orçamento recente, com pedido pago na guarda fiscal ou com cobrança desconhecida: fica", async () => {
    for (const id of [young.customerId, recentQuote.customerId, paid.customerId!, unknown.customerId]) {
      const c = await db.customer.findUniqueOrThrow({ where: { id } });
      expect(c.deletedAt, id).toBeNull();
      expect(c.email).not.toMatch(ANON_RE);
    }
  });
  it("a cobrança desconhecida conta como ADIADA na auditoria da rodada (sem e-mail)", async () => {
    const run1 = await db.auditLog.findFirst({ where: { action: "privacy.retention.run" }, orderBy: { createdAt: "desc" } });
    const after = run1?.after as { counts?: Counts; dryRun?: boolean } | null;
    expect(after?.dryRun).toBe(false);
    expect(after?.counts?.guests?.deferred).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(after)).not.toMatch(/@exemplo\.com/);
  });
  it("rodar de novo não faz nada novo (idempotente)", async () => {
    const r = await run();
    expect(r.counts.guests!.done).toBe(0);
    expect(await db.privacyTombstone.count()).toBe(1);
  });
});

describe("orçamento que não fechou (D-6: 12 meses depois de vencer)", () => {
  let gone: { id: string; key: string }; let stays: { id: string; key: string }; let accepted: { id: string; key: string }; let inMargin: { id: string; key: string };
  beforeAll(async () => {
    gone = await quote("orcamento-vencido@exemplo.com", "expired", 380);
    stays = await quote("orcamento-recente@exemplo.com", "expired", 350);
    inMargin = await quote("orcamento-na-folga@exemplo.com", "expired", 368);   // 12 meses + 3 dias: dentro da folga de 7 dias, ainda fica
    accepted = await quote("orcamento-aprovado@exemplo.com", "accepted", 400);
    await run();
  });
  it("vencido há mais de 12 meses + folga: anonimizado, foto apagada (arquivo e linha)", async () => {
    const q = await db.quote.findUniqueOrThrow({ where: { id: gone.id } });
    expect(q.email).toMatch(ANON_RE);
    expect(q.name).toBe("Cliente removido");
    expect(q.phone).toBe(""); expect(q.document).toBeNull(); expect(q.company).toBeNull(); expect(q.zip).toBeNull(); expect(q.message).toBeNull();
    expect(await db.quoteAttachment.count({ where: { quoteId: gone.id } })).toBe(0);
    expect(await fileExists(gone.key)).toBe(false);
  });
  it("vencido há menos de 12 meses, dentro da folga de 7 dias, ou aprovado: fica, com a foto", async () => {
    for (const x of [stays, inMargin, accepted]) {
      const q = await db.quote.findUniqueOrThrow({ where: { id: x.id } });
      expect(q.email).not.toMatch(ANON_RE);
      expect(await fileExists(x.key)).toBe(true);
    }
  });
});

describe("conversa e pós-venda encerrados (D-6: 2 anos)", () => {
  let oldCase: { id: string; key: string }; let newCase: { id: string; key: string }; let asOld: string; let asNew: string;
  beforeAll(async () => {
    const cu = await customer("conversa-l4@exemplo.com");
    oldCase = await resolvedCase(cu, 2 * 365 + 20);
    newCase = await resolvedCase(cu, 2 * 365 - 20);
    const o = await orderFor(cu, "conversa-l4@exemplo.com", "delivered");
    const mk = async (ago: number) => {
      const r = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: cu, type: "return", status: "completed", reason: "damaged", details: "texto do cliente", internalNote: "nota da equipe" } });
      await db.$executeRaw`UPDATE after_sales_requests SET updated_at = ${before(ago)}, resolved_at = ${before(ago)} WHERE id = ${r.id}::uuid`;
      return r.id;
    };
    asOld = await mk(2 * 365 + 20); asNew = await mk(2 * 365 - 20);
    await run();
  });
  it("conversa: texto DO CLIENTE vira o marcador, anexo apagado; a equipe fica", async () => {
    const msgs = await db.supportMessage.findMany({ where: { caseId: oldCase.id } });
    expect(msgs.find((m) => m.authorType === "customer")?.body).toBe(MARKER);
    expect(msgs.find((m) => m.authorType === "staff")?.body).toBe("resposta da equipe");
    expect(await db.supportAttachment.count({ where: { caseId: oldCase.id } })).toBe(0);
    expect(await fileExists(oldCase.key)).toBe(false);
  });
  it("conversa mais nova que 2 anos: intacta", async () => {
    const m = await db.supportMessage.findFirst({ where: { caseId: newCase.id, authorType: "customer" } });
    expect(m?.body).toBe("mensagem do cliente com dado pessoal");
    expect(await fileExists(newCase.key)).toBe(true);
  });
  it("pós-venda: `details` vira o marcador depois de 2 anos; a nota da equipe e o motivo ficam", async () => {
    const a = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: asOld } });
    expect(a.details).toBe(MARKER); expect(a.internalNote).toBe("nota da equipe"); expect(a.reason).toBe("damaged");
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: asNew } })).details).toBe("texto do cliente");
  });
});

describe("IPs e o e-mail antigo na auditoria (D-5, D-12, G-16)", () => {
  beforeAll(async () => {
    const mk = (action: string, ago: number, extra: object = {}) => db.auditLog.create({ data: { actorType: "system", action, entityType: "user", ip: "203.0.113.9", createdAt: before(ago), ...extra } });
    await mk("auth.login.success", 230); await mk("auth.login.failed", 190); await mk("refund.requested", 400);
    await db.auditLog.create({ data: { actorType: "system", action: "email.sent.order_placed", entityType: "order", entityId: OLD_TO_ORDER, after: { to: "destinatario-antigo@exemplo.com", sender: "console" } } });
    await db.auditLog.create({ data: { actorType: "system", action: "email.sent.quote_notice", entityType: "quote", entityId: randomUUID(), after: { kind: "sent", sentAt: "x" } } });
    const cu = await customer("login-ip@exemplo.com");
    await db.$executeRaw`INSERT INTO customer_login_events (id, customer_id, ip, method, created_at) VALUES (${randomUUID()}::uuid, ${cu}::uuid, '198.51.100.7', 'password', ${before(200)}), (${randomUUID()}::uuid, ${cu}::uuid, '198.51.100.8', 'password', ${before(170)})`;
    await run();
  });
  it("IP do login do painel some depois de 6 meses + 30 dias (+ folga); o recente e o resto da auditoria ficam", async () => {
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "auth.login.success" } })).ip).toBeNull();
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "auth.login.failed" } })).ip).toBe("203.0.113.9");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "refund.requested" } })).ip).toBe("203.0.113.9");
  });
  it("IP do login de cliente apagado depois de 6 meses (+ folga)", async () => {
    const left = await db.$queryRaw<{ ip: string }[]>`SELECT ip FROM customer_login_events ORDER BY ip`;
    expect(left.map((x) => x.ip)).toEqual(["198.51.100.8"]);
  });
  it("o destinatário completo antigo de `email.sent.*` vira a máscara; o aviso do orçamento não é tocado", async () => {
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "email.sent.order_placed", entityId: OLD_TO_ORDER } });
    expect((a.after as { to: string }).to).toBe("d***@exemplo.com");
    const q = await db.auditLog.findFirstOrThrow({ where: { action: "email.sent.quote_notice" } });
    expect(q.after).toEqual({ kind: "sent", sentAt: "x" });
  });
});

describe("pedido fora da guarda fiscal (D-3: fim do 5º ano depois do ano da venda)", () => {
  let o: { orderId: string }; let blocked: { orderId: string }; let docKey: string;
  beforeAll(async () => {
    const cu = await customer("fiscal-l4@exemplo.com");
    o = await orderFor(cu, "fiscal-l4@exemplo.com", "delivered");
    blocked = await orderFor(cu, "fiscal-l4@exemplo.com", "delivered");
    for (const id of [o.orderId, blocked.orderId]) {
      await db.$executeRaw`UPDATE orders SET placed_at = '2026-06-01T12:00:00Z', paid_at = '2026-06-01T12:00:00Z', shipped_at = '2026-06-02T12:00:00Z', delivered_at = '2026-06-10T12:00:00Z', notes_internal = 'nota interna', notes_customer = 'nota do cliente' WHERE id = ${id}::uuid`;
      // BAIXA-3 da conferência do #102: TODAS as datas de evento fixas (pagamento, transações, envio, rastreio) — o teste não depende do ano real
      await db.$executeRaw`UPDATE payments SET created_at = '2026-06-01T12:00:00Z' WHERE order_id = ${id}::uuid`;
      await db.$executeRaw`UPDATE payment_transactions SET occurred_at = '2026-06-01T12:00:00Z' WHERE payment_id IN (SELECT id FROM payments WHERE order_id = ${id}::uuid)`;
      await db.$executeRaw`UPDATE shipments SET created_at = '2026-06-02T12:00:00Z', posted_at = '2026-06-02T12:00:00Z', delivered_at = '2026-06-10T12:00:00Z' WHERE order_id = ${id}::uuid`;
      await db.$executeRaw`UPDATE shipment_tracking_events SET occurred_at = '2026-06-05T12:00:00Z' WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ${id}::uuid)`;
    }
    docKey = await putFile(`documents/${o.orderId}/${randomUUID()}.pdf`);
    await db.orderDocument.create({ data: { orderId: o.orderId, kind: "nfe_danfe", title: "Nota", storageKey: docKey, contentType: "application/pdf", sizeBytes: 13, source: "test_fixture",
      createdAt: new Date("2026-06-03T12:00:00Z") } });   // item 1 da conferência de cd142b2: a data do documento entra na referência fiscal — fixa
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: blocked.orderId } });
    await db.paymentRefund.create({ data: { orderId: blocked.orderId, paymentId: pay.id, amountCents: 100, status: "unknown", mode: "gateway", reason: "adjustment", idempotencyKey: randomUUID() } });
  });
  it("a referência fiscal é a data mais tardia MONTADA (a entrega) — nenhuma data real entra (o teste não depende do ano)", async () => {
    const { fiscalReferenceOf } = (await import("@/modules/privacy/privacy-retention.service")) as { fiscalReferenceOf: (id: string) => Promise<Date | null> };
    expect((await fiscalReferenceOf(o.orderId))?.toISOString()).toBe("2026-06-10T12:00:00.000Z");
  });
  it("em 31/12/2031 ainda fica", async () => {
    await run({ now: new Date("2031-12-31T12:00:00Z") });
    const s = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).customerSnapshot as { name: string };
    expect(s.name).toBe("Cliente Teste");
  });
  it("em 09/01/2032: foto do cliente, endereço e notas anonimizados; documento apagado; com estorno desconhecido, fica", async () => {
    await run({ now: new Date("2032-01-09T12:00:00Z") });
    const row = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    const s = row.customerSnapshot as { name: string; email: string; phone: string | null; document: string | null };
    expect(s.name).toBe("Cliente removido"); expect(s.email).toMatch(ANON_RE); expect(s.phone).toBeNull(); expect(s.document).toBeNull();
    const ad = row.shippingAddress as { recipient: string; street: string; number: string; zip: string | null; city: string; state: string };
    expect(ad.recipient).toBe("Cliente removido"); expect(ad.street).toBe("[removido]"); expect(ad.zip).toBeNull();
    expect(ad.city).toBe("São Paulo"); expect(ad.state).toBe("SP");
    expect(row.notesInternal).toBeNull(); expect(row.notesCustomer).toBeNull();
    expect(await db.orderDocument.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(await fileExists(docKey)).toBe(false);
    const b = (await db.order.findUniqueOrThrow({ where: { id: blocked.orderId } })).customerSnapshot as { name: string };
    expect(b.name).toBe("Cliente Teste");
  });
});

describe("rodada segura: ensaio, lote, queda, armazenamento, relógio", () => {
  beforeAll(async () => { await truncateAll(); await setupStore(); });
  it("ensaio (--ensaio): conta, mas não muda nenhuma linha nem arquivo", async () => {
    const q = await quote("ensaio@exemplo.com", "expired", 400);
    const r = await run({ dryRun: true });
    expect(r.dryRun).toBe(true);
    expect(r.counts.quotes!.done).toBe(1);
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("ensaio@exemplo.com");
    expect(await fileExists(q.key)).toBe(true);
    const a = await db.auditLog.findFirst({ where: { action: "privacy.retention.run" }, orderBy: { createdAt: "desc" } });
    expect((a?.after as { dryRun?: boolean })?.dryRun).toBe(true);
  });
  it("ensaio do comprador sem conta: conta, sem travar nem mudar nada (autorrevisão: antes o ensaio travava as linhas)", async () => {
    const g = await guest("ensaio-sem-conta@exemplo.com", 200);
    const r = await run({ dryRun: true });
    expect(r.counts.guests!.done).toBe(1);
    const c = await db.customer.findUniqueOrThrow({ where: { id: g.customerId } });
    expect(c.email).toBe("ensaio-sem-conta@exemplo.com"); expect(c.deletedAt).toBeNull();
    expect(await db.privacyTombstone.count()).toBe(0);
  });
  it("teto de tempo (a trava do worker dura até 10 min): estourado, nenhum item novo começa; o resto fica contado", async () => {
    const r = await run({ maxRunMs: 0 });
    expect(r.counts.quotes!.done).toBe(0);
    expect(r.counts.quotes!.remaining).toBeGreaterThan(0);
  });
  it("lote: 5 orçamentos vencidos com lote 2 → 2 feitos, restam 3 (mais o do ensaio)", async () => {
    for (let i = 0; i < 4; i++) await quote(`lote-${i}@exemplo.com`, "expired", 400);
    const r = await run({ batch: 2 });
    expect(r.counts.quotes!.done).toBe(2);
    expect(r.counts.quotes!.remaining).toBe(3);
  });
  it("armazenamento com erro (≠ não existe): o item fica INTEIRO para a próxima rodada", async () => {
    const r = await run({ removeFile: async () => { throw Object.assign(new Error("EBUSY"), { code: "EBUSY" }); } });
    expect(r.counts.quotes!.done).toBe(0);
    expect(r.counts.quotes!.deferred).toBeGreaterThan(0);
    expect(await db.quote.count({ where: { email: { endsWith: "@anonimizado.invalid" } } })).toBe(2);
  });
  it("queda depois do 1º item: ele fica feito; a rodada seguinte termina o resto", async () => {
    let n = 0;
    await expect(run({ afterItem: async (c) => { if (c === "quotes" && ++n === 1) throw new Error("queda simulada"); } })).rejects.toThrow("queda simulada");
    expect(await db.quote.count({ where: { email: { endsWith: "@anonimizado.invalid" } } })).toBe(3);
    await run();
    expect(await db.quote.count({ where: { email: { endsWith: "@anonimizado.invalid" } } })).toBe(5);
  });
  it("arquivo já apagado e queda antes do commit: a próxima rodada acha 'não existe' e termina", async () => {
    // a loja tem OUTROS arquivos na pasta (um orçamento recente, com foto): é a pasta certa — o guarda da ALTA-1 deixa a rodada seguir
    await quote("outro-com-foto@exemplo.com", "expired", 30);
    const q = await quote("arquivo-sumido@exemplo.com", "expired", 400);
    await getPrivateFileStorage().remove(q.key);
    await run();
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toMatch(ANON_RE);
  });
  it("ALTA-1: se NENHUM arquivo conhecido está na pasta, o que tem arquivo fica de fora (rodada PARCIAL, item 2 da conferência de cd142b2) — salvo `confirmAbsent` (o técnico conferiu a pasta: `--confirmo-ausentes`)", async () => {
    await truncateAll(); await setupStore();
    const q = await quote("so-um-sumido@exemplo.com", "expired", 400);
    await getPrivateFileStorage().remove(q.key);
    expect((await run()).status).toBe("partial");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("so-um-sumido@exemplo.com");
    expect((await run({ confirmAbsent: true } as RunOpts)).status).toBe("ok");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toMatch(ANON_RE);
    await db.auditLog.deleteMany({ where: { action: "privacy.retention.refused" } });
  }, 30_000);
  it("relógio do app e do banco desencontrados (> 5 min): recusa sem mudar nada", async () => {
    const q = await quote("relogio@exemplo.com", "expired", 400);
    const { runRetention } = await svc();
    const r = await runRetention!({ now: NOW, dbNow: new Date(NOW.getTime() + 10 * 60_000) });
    expect(r.status).toBe("refused");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("relogio@exemplo.com");
    expect(await db.auditLog.count({ where: { action: "privacy.retention.refused" } })).toBe(1);
  });
  it("sem `now` injetado, o relógio do banco vale (o job de verdade não muda nada recente)", async () => {
    const q = await db.quote.create({ data: { name: "Hoje", email: "hoje@exemplo.com", phone: "1", status: "expired", validUntil: new Date() } });
    const { runRetention } = await svc();
    const r = await runRetention!({});
    expect(r.status).toBe("ok");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("hoje@exemplo.com");
  });
});

describe("trava: o comando e o worker nunca rodam juntos", () => {
  it("com a trava do job segura, o comando pula a rodada", async () => {
    const { JOBS } = await runner();
    const job = JOBS!.find((x) => x.name === "privacy-retention")!;
    const cliMod = (await import("../../scripts/ops/privacy-retention-cli").catch(() => ({}))) as { runPrivacyRetention?: (argv: string[], deps?: { out?: (s: string) => void; err?: (s: string) => void }) => Promise<number> };
    expect(typeof cliMod.runPrivacyRetention).toBe("function");
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let held!: () => void; const locked = new Promise<void>((r) => { held = r; });
    const holder = db.$transaction(async (tx) => { await tx.$executeRaw`SELECT pg_advisory_xact_lock(${job.lockKey})`; held(); await gate; }, { timeout: 30_000 });
    await locked;
    const out: string[] = [];
    const code = await cliMod.runPrivacyRetention!(["--ensaio"], { out: (s) => out.push(s), err: (s) => out.push(s) });
    release(); await holder;
    expect(code).toBe(1);
    expect(out.join("\n")).toMatch(/outra rodada/i);
  });
  it("opções numa lista fechada", async () => {
    const cliMod = (await import("../../scripts/ops/privacy-retention-cli").catch(() => ({}))) as { runPrivacyRetention?: (argv: string[], deps?: { out?: (s: string) => void; err?: (s: string) => void }) => Promise<number> };
    const sink = { out: () => undefined, err: () => undefined };
    expect(await cliMod.runPrivacyRetention!(["--apagar-tudo"], sink)).toBe(2);
    expect(await cliMod.runPrivacyRetention!(["--lote", "0"], sink)).toBe(2);
    expect(await cliMod.runPrivacyRetention!(["--lote", "abc"], sink)).toBe(2);
    expect(await cliMod.runPrivacyRetention!(["--ensaio", "--ensaio"], sink)).toBe(2);
    expect(await cliMod.runPrivacyRetention!(["--ensaio", "--confirmo-ausentes"], sink)).toBe(2);   // só vale na limpeza de verdade
  });
});
