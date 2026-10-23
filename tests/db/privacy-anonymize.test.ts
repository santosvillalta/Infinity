/**
 * PR-L2 da LGPD — anonimizar o titular (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14), escrito ANTES do código:
 *  - o comando: lista fechada, operador e referência do pedido sem "@", palavra ANONIMIZAR, recusa sem a chave do servidor;
 *  - as pré-condições do §14.3 (recusa sem mudar nada; o que NÃO bloqueia, D-10/D-13);
 *  - o que muda e o que fica (§14.4), sem sobrar o e-mail real em lugar nenhum do banco;
 *  - TODOS os caminhos pelo e-mail antigo fechados (§14.5): cookie de 90 dias, código do pedido, conversa, orçamentos, e-mails;
 *  - o domínio anonimizado recusado em toda entrada e no banco (G-20); a marca do cupom (G-19);
 *  - corrida com o checkout e execução dupla (§14.9).
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser } from "./helpers/stage26";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { addOwnedOrder, canAccessOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Q from "@/modules/quotes/quotes.service";
import { addQuoteGrant } from "@/modules/quotes/quote-access";
import * as S from "@/modules/support/support.service";
import { sendOrderEmail, sendPaymentReminderEmail, setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { validateCoupon } from "@/modules/coupons/coupons.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { privateRoot } from "@/integrations/storage/local/local-private-storage";

type Deps = { out?: (s: string) => void; err?: (s: string) => void; now?: Date; secretConfigured?: () => boolean; beforeCommit?: () => Promise<void> };
type Run = (argv: string[], io?: { interactive?: boolean }, deps?: Deps) => Promise<number>;
const cli = async () => (await import("../../scripts/ops/privacy-anonymize-cli").catch(() => ({}))) as { runPrivacyAnonymize?: Run; parsePrivacyAnonymizeArgs?: (a: string[]) => unknown };
const anonLib = async () => (await import("@/lib/anonymized-email").catch(() => ({}))) as { isAnonymizedEmail?: (e: string) => boolean; ANONYMIZED_EMAIL_RE?: RegExp; REMOVED_TEXT?: string };

const EMAIL = "titular-l2@exemplo.com";
const OTHER = "outra-pessoa-l2@exemplo.com";
const OPERADOR = "Eduardo (dono)";
const PEDIDO = "registro 2026-10-22 n. 1";
const ANON_RE = /^removido-[0-9a-f]{24}@anonimizado\.invalid$/;
const MARKER = "[removido a pedido do titular]";
const backupDir = mkdtempSync(path.join(tmpdir(), "privacy-anonymize-destino-"));
const mailer = new RecordingSender();
let ids: Record<string, string> = {};
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

const run = async (argv: string[], deps: Deps = {}) => {
  const { runPrivacyAnonymize } = await cli();
  expect(typeof runPrivacyAnonymize).toBe("function");
  const out: string[] = []; const err: string[] = [];
  const code = await runPrivacyAnonymize!(argv, { interactive: false }, { out: (s) => out.push(s), err: (s) => err.push(s), ...deps });
  return { code, out: out.join("\n"), err: err.join("\n") };
};
const IDENT = "resposta-do-email-cadastrado";
const args = (email: string) => ["--email", email, "--operador", OPERADOR, "--pedido", PEDIDO, "--identidade", IDENT];

/** pedido entregue há `ago` dias, pago pelo fluxo (o helper do stage25 + a data de entrega) */
async function deliveredOrder(customerId: string, email: string, ago = 10) {
  const o = await orderFor(customerId, email, "delivered");
  await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: daysAgo(ago) } });
  await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: daysAgo(ago) } });
  return o;
}
/** pedido SEM conta (R-87), entregue há 10 dias */
async function guestDeliveredOrder(email: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
  const o = await placeOrder(t, null, { name: "Nome da Compra Sem Conta", email, phone: "11933334444", document: "52998224725",
    address: { zip: "04567-000", street: "Rua da Compra Sem Conta", number: "77", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  const row = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { customerId: true } });
  const done = await deliveredOrderFromAwaiting(o.orderId, o.orderNumber);
  return { ...o, customerId: row.customerId, ...done };
}
async function deliveredOrderFromAwaiting(orderId: string, orderNumber: string) {
  const { applyPaymentStatus } = await import("@/modules/payments/payments.service");
  const { changeOrderStatus, registerShipment } = await import("@/modules/orders/orders.service");
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${orderId}` } });
  await applyPaymentStatus(p.id, "approved", { source: "manual" });
  await changeOrderStatus(admin, orderId, "preparing");
  await registerShipment(admin, orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `TESTE${orderNumber}BR`, markShipped: true });
  await changeOrderStatus(admin, orderId, "delivered");
  await db.order.update({ where: { id: orderId }, data: { deliveredAt: daysAgo(10) } });
  return { paymentId: p.id };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
  setEmailSenderForTests(mailer);
  const a = await db.customer.create({ data: { email: EMAIL, name: "Titular da Conta L2", phone: "11911112222", document: "39053344705", documentType: "cpf",
    isGuest: false, passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$hashDaTitular$naoFica", emailVerifiedAt: new Date() } });
  await db.address.create({ data: { customerId: a.id, recipient: "Titular da Conta L2", zip: "01001000", street: "Rua Salva da Titular L2", number: "10", district: "Sé", city: "São Paulo", state: "SP" } });
  const session = await db.customerSession.create({ data: { customerId: a.id, tokenHash: Auth.sessionTokenHash("token-de-sessao-da-titular-l2-com-32-caracteres-ou-mais"), expiresAt: new Date(Date.now() + 86_400_000) } });
  // pedido com a conta, entregue há 10 dias, com cupom de uso único por cliente
  await db.coupon.create({ data: { code: "PRIMEIRA-L2", type: "percent", value: 10, maxUsesPerCustomer: 1 } });
  const o1 = await deliveredOrder(a.id, EMAIL);
  const coupon = await db.coupon.findUniqueOrThrow({ where: { code: "PRIMEIRA-L2" } });
  await db.couponRedemption.create({ data: { couponId: coupon.id, orderId: o1.orderId, customerId: a.id } });
  // pedido SEM conta com o mesmo e-mail (cai no mesmo cadastro pelo e-mail)
  const o2 = await guestDeliveredOrder(EMAIL);
  // pós-venda ENCERRADO com texto e foto (arquivo de verdade no armazenamento privado)
  const afterSalesKey = `after-sales/${randomUUID()}.jpg`;
  await getPrivateFileStorage().put(afterSalesKey, Buffer.from("foto-da-titular"));
  const r1 = await db.afterSalesRequest.create({ data: { orderId: o1.orderId, customerId: a.id, type: "return", reason: "other", status: "rejected",
    details: "TEXTO-POS-VENDA-DA-TITULAR-L2", internalNote: "NOTA-DA-EQUIPE-L2" } });
  await db.afterSalesAttachment.create({ data: { afterSalesRequestId: r1.id, customerId: a.id, storageKey: afterSalesKey, contentType: "image/jpeg", sizeBytes: 15 } });
  // conversa ENCERRADA: mensagem da titular (com anexo) e da equipe
  const supportKey = `support/${randomUUID()}.jpg`;
  await getPrivateFileStorage().put(supportKey, Buffer.from("anexo-da-titular"));
  const c1 = await db.supportCase.create({ data: { customerId: a.id, category: "other", subject: "Dúvida da titular", origin: "account", status: "resolved", resolvedAt: new Date(), orderId: o1.orderId } });
  const m1 = await db.supportMessage.create({ data: { caseId: c1.id, authorType: "customer", body: "MENSAGEM-DA-TITULAR-L2 meu telefone 11911112222", visibility: "public" } });
  await db.supportMessage.create({ data: { caseId: c1.id, authorType: "staff", body: "RESPOSTA-DA-EQUIPE-L2", visibility: "public" } });
  await db.supportAttachment.create({ data: { caseId: c1.id, messageId: m1.id, storageKey: supportKey, contentType: "image/jpeg", sizeBytes: 16, fileName: "foto.jpg" } });
  // orçamento SEM pedido, enviado, com foto
  const quoteKey = `quotes/${randomUUID()}.jpg`;
  await getPrivateFileStorage().put(quoteKey, Buffer.from("foto-do-local"));
  const q = await db.quote.create({ data: { name: "Quem Pediu L2", email: EMAIL, phone: "11900000000", company: "Empresa da Titular L2", document: "39053344705", zip: "01001000",
    message: "MENSAGEM-DO-ORCAMENTO-L2", adminNotes: "NOTA-DO-ORCAMENTO-L2", status: "sent", sentAt: new Date(), customerId: a.id } });
  await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: quoteKey, contentType: "image/jpeg", sizeBytes: 13 } });
  // código e sessão de consulta pelo e-mail
  await db.customerAccessCode.create({ data: { email: EMAIL, purpose: "quote_list", codeHash: "0".repeat(64), expiresAt: new Date(Date.now() + 600_000) } });
  await db.quoteViewerSession.create({ data: { email: EMAIL, tokenHash: "1".repeat(64), expiresAt: new Date(Date.now() + 600_000) } });
  // auditoria com o e-mail completo (G-16) e prova que NÃO pode mudar
  await db.auditLog.create({ data: { actorType: "system", action: "email.sent.order_placed", entityType: "order", entityId: o1.orderId, after: { to: EMAIL, sender: "teste", externalId: "x1" } } });
  await db.auditLog.create({ data: { actorType: "system", action: "email.sent.payment_reminder", entityType: "order", entityId: o2.orderId, after: { to: EMAIL, sender: "teste", externalId: "x2", endsAt: new Date().toISOString() } } });
  await db.auditLog.create({ data: { actorType: "system", action: "refund.requested", entityType: "order", entityId: o1.orderId, after: { amountCents: 100, prova: "intocada" } } });
  // estatística do pedido (D-14) e de outra pessoa
  await db.analyticsEvent.create({ data: { eventId: randomUUID(), type: "purchase_completed", origin: "server", orderId: o1.orderId } });
  // outro cliente: nada dele muda
  const b = await db.customer.create({ data: { email: OTHER, name: "Outro Cliente L2", phone: "11977776666", isGuest: true } });
  const ob = await guestDeliveredOrder(OTHER);
  await db.analyticsEvent.create({ data: { eventId: randomUUID(), type: "purchase_completed", origin: "server", orderId: ob.orderId } });
  await db.quote.create({ data: { name: "Outro Cliente L2", email: OTHER, phone: "11977776666", message: "ORCAMENTO-DO-OUTRO-L2" } });
  ids = { a: a.id, b: b.id, session: session.id, o1: o1.orderId, o1n: o1.orderNumber, o2: o2.orderId, o2n: o2.orderNumber, ob: ob.orderId, q: q.id, qn: String(q.number),
    c1: c1.id, afterSalesKey, supportKey, quoteKey, coupon: coupon.id };
}, 120_000);
afterAll(async () => {
  setEmailSenderForTests(null); delete process.env.PRIVACY_ANONYMIZE_CONFIRM; delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("PR-L2 — o comando (lista fechada, operador, palavra)", () => {
  it("opção desconhecida, repetida, --x=y, solta, operador ou pedido com @, e-mail inválido ou anonimizado → recusa, nada muda", async () => {
    const { parsePrivacyAnonymizeArgs } = await cli();
    expect(typeof parsePrivacyAnonymizeArgs).toBe("function");
    for (const argv of [["--emial", EMAIL, "--operador", OPERADOR, "--pedido", PEDIDO], [`--email=${EMAIL}`, "--operador", OPERADOR, "--pedido", PEDIDO],
      ["--email", EMAIL, "--email", OTHER, "--operador", OPERADOR, "--pedido", PEDIDO], ["--email", EMAIL, "--operador", OPERADOR, "--pedido", PEDIDO, "solto"],
      ["--email", EMAIL, "--operador", OPERADOR], ["--email", EMAIL, "--operador", "fulano@exemplo.com", "--pedido", PEDIDO], ["--email", EMAIL, "--operador", "TODO", "--pedido", PEDIDO],
      ["--email", EMAIL, "--operador", OPERADOR, "--pedido", "pedido de titular-l2@exemplo.com"], ["--email", "nao-e-email", "--operador", OPERADOR, "--pedido", PEDIDO],
      ["--email", "removido-0123456789abcdef01234567@anonimizado.invalid", "--operador", OPERADOR, "--pedido", PEDIDO]]) {
      expect(parsePrivacyAnonymizeArgs!(argv), argv.join(" ")).toHaveProperty("error");
      const r = await run(argv);
      expect(r.code, argv.join(" ")).toBe(2);
    }
    expect((await db.customer.findUniqueOrThrow({ where: { id: ids.a } })).email).toBe(EMAIL);
  });

  it("sem a palavra ANONIMIZAR (sem terminal, ensaio sem a variável) → cancelado, nada muda; sem a chave do servidor → recusa", async () => {
    process.env.PRIVACY_ANONYMIZE_CONFIRM = "SIM";
    try {
      const r = await run(args(EMAIL));
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/cancelad/i);
    } finally { process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR"; }
    const r2 = await run(args(EMAIL), { secretConfigured: () => false });
    expect(r2.code).toBe(2);
    expect((await db.customer.findUniqueOrThrow({ where: { id: ids.a } })).email).toBe(EMAIL);
    expect(await db.auditLog.count({ where: { action: "privacy.anonymized" } })).toBe(0);
  });
});

describe("PR-L2 — pré-condições (§14.3): recusa sem mudar nada", () => {
  const blocked = async (email: string, reason: RegExp) => {
    const r = await run(args(email));
    expect(r.code, r.out + r.err).toBe(1);
    expect(r.err, r.err).toMatch(reason);
    const c = await db.customer.findUnique({ where: { email } });
    expect(c?.deletedAt ?? null).toBeNull();
    expect(await db.auditLog.count({ where: { action: "privacy.anonymize.refused", entityId: c?.id ?? undefined } })).toBeGreaterThan(0);
    return r;
  };

  it("pedido pago e não entregue; entregue há menos de 7 dias", async () => {
    const e1 = "pre-pago@exemplo.com"; const c1 = await customer(e1); await orderFor(c1, e1, "paid");
    await blocked(e1, /não entregue|entregue/i);
    const e2 = "pre-entregue3@exemplo.com"; const c2 = await customer(e2); await deliveredOrder(c2, e2, 3);
    await blocked(e2, /7 dias|arrependimento/i);
  }, 60_000);

  it("cobrança com resultado desconhecido; Pix pendente no prazo; dinheiro em pedido cancelado; exceção aberta; estorno em andamento", async () => {
    const e1 = "pre-unknown@exemplo.com"; const c1 = await customer(e1); const o1 = await orderFor(c1, e1, "awaiting_payment");
    const order = await db.order.findUniqueOrThrow({ where: { id: o1.orderId }, select: { totalCents: true } });
    await db.payment.create({ data: { orderId: o1.orderId, gateway: "teste", method: "pix", amountCents: order.totalCents, creationStatus: "unknown", attemptKey: randomUUID() } });
    await blocked(e1, /desconhecid/i);

    const e2 = "pre-pixpendente@exemplo.com"; const c2 = await customer(e2); const o2 = await orderFor(c2, e2, "awaiting_payment");
    await db.payment.create({ data: { orderId: o2.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 100, externalId: `ext-${o2.orderId}`, pixExpiresAt: new Date(Date.now() + 600_000) } });
    await blocked(e2, /cobrança em andamento|andamento/i);

    const e3 = "pre-cancelado-pago@exemplo.com"; const c3 = await customer(e3); const o3 = await deliveredOrder(c3, e3, 30);
    await db.$executeRaw`UPDATE orders SET status = 'cancelled' WHERE id = ${o3.orderId}::uuid`.catch(() => undefined);
    const st = (await db.order.findUniqueOrThrow({ where: { id: o3.orderId }, select: { status: true } })).status;
    expect(st).toBe("cancelled");
    await blocked(e3, /estorno/i);

    const e4 = "pre-excecao@exemplo.com"; const c4 = await customer(e4); const o4 = await deliveredOrder(c4, e4, 30);
    const p4 = await db.payment.findFirstOrThrow({ where: { orderId: o4.orderId } });
    await db.paymentException.create({ data: { orderId: o4.orderId, paymentId: p4.id, kind: "unmatched_provider_payment" } });
    await blocked(e4, /exceção/i);

    const e5 = "pre-estorno@exemplo.com"; const c5 = await customer(e5); const o5 = await deliveredOrder(c5, e5, 30);
    const p5 = await db.payment.findFirstOrThrow({ where: { orderId: o5.orderId } });
    await db.paymentRefund.create({ data: { paymentId: p5.id, orderId: o5.orderId, amountCents: 100, status: "unknown", mode: "manual", reason: "adjustment", idempotencyKey: randomUUID() } });
    await blocked(e5, /estorno/i);
  }, 120_000);

  it("cobrança retida e disputa aberta (Checkout Pro); sessão de pagamento em criação", async () => {
    const e1 = "pre-retida@exemplo.com"; const c1 = await customer(e1); const o1 = await deliveredOrder(c1, e1, 30);
    await db.checkoutChargeObservation.create({ data: { externalId: String(Date.now()).slice(-9) + "1", orderId: o1.orderId, verdict: "held_amount", firstSource: "poll", lastSource: "poll" } });
    await blocked(e1, /retid/i);

    const e2 = "pre-disputa@exemplo.com"; const c2 = await customer(e2); const o2 = await deliveredOrder(c2, e2, 30);
    await db.checkoutChargeObservation.create({ data: { externalId: String(Date.now()).slice(-9) + "2", orderId: o2.orderId, verdict: "held_conflict", disputeOpen: true, disputeKind: "in_mediation", firstSource: "poll", lastSource: "poll" } });
    await blocked(e2, /disputa|retid/i);

    const e3 = "pre-sessao@exemplo.com"; const c3 = await customer(e3); const o3 = await orderFor(c3, e3, "awaiting_payment");
    await db.checkoutSession.create({ data: { id: randomUUID(), orderId: o3.orderId, gateway: "mercadopago", state: "creating", amountCents: 100, methods: ["pix"], idempotencyKey: randomUUID(),
      externalReference: randomUUID(), expectedEnvironment: "homologation", expectedAccountId: "123", termEndsAt: new Date(Date.now() + 600_000) } });
    await blocked(e3, /sessão de pagamento|andamento/i);
  }, 120_000);

  it("pós-venda aberto, conversa aberta, orçamento aprovado à espera de virar pedido", async () => {
    const e1 = "pre-posvenda@exemplo.com"; const c1 = await customer(e1); const o1 = await deliveredOrder(c1, e1, 30);
    await db.afterSalesRequest.create({ data: { orderId: o1.orderId, customerId: c1, type: "return", reason: "other", status: "open" } });
    await blocked(e1, /pós-venda/i);

    const e2 = "pre-conversa@exemplo.com"; const c2 = await customer(e2);
    await db.supportCase.create({ data: { customerId: c2, category: "other", subject: "Aberta", origin: "account", status: "waiting_staff", waitingSince: new Date() } });
    await blocked(e2, /conversa/i);

    const e3 = "pre-orcamento@exemplo.com";
    await db.quote.create({ data: { name: "Quem Aprovou", email: e3, phone: "11900000000", status: "accepted" } });
    await blocked(e3, /orçamento/i);
  }, 120_000);

  it("NÃO bloqueiam: pedido aguardando pagamento sem cobrança em andamento e fora da validade + folga (D-13)", async () => {
    const e1 = "pre-velho@exemplo.com"; const c1 = await customer(e1); const o1 = await orderFor(c1, e1, "awaiting_payment");
    await db.payment.create({ data: { orderId: o1.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 100, externalId: `ext-${o1.orderId}`,
      pixExpiresAt: daysAgo(3), createdAt: daysAgo(3) } });
    await db.order.update({ where: { id: o1.orderId }, data: { placedAt: daysAgo(3) } });
    const r = await run(args(e1));
    expect(r.code, r.out + r.err).toBe(0);
    expect((await db.customer.findUniqueOrThrow({ where: { id: c1 } })).deletedAt).not.toBeNull();
  }, 60_000);
});

describe("PR-L2 — a anonimização (§14.4) e os caminhos pelo e-mail antigo (§14.5)", () => {
  const cookie = { raw: "" };
  let before: { o2Access: boolean; o1Access: boolean };
  beforeAll(async () => {
    // permissões de pedido emitidas ANTES (o cookie de 90 dias): abrem antes
    cookie.raw = addOwnedOrder(addOwnedOrder(null, ids.o1!), ids.o2!);
    before = { o1Access: await canAccessOrder(ids.o1!, { ownedOrderIds: parseOwnedOrders(cookie.raw) }), o2Access: await canAccessOrder(ids.o2!, { ownedOrderIds: parseOwnedOrders(cookie.raw) }) };
    const r = await run(args(EMAIL));
    expect(r.code, r.out + r.err).toBe(0);
    expect(r.out + r.err).not.toContain(EMAIL);
  }, 120_000);

  it("o cadastro: nome removido, contatos e senha nulos, e-mail aleatório no domínio anonimizado, excluído; endereços e sessões apagados", async () => {
    const c = await db.customer.findUniqueOrThrow({ where: { id: ids.a } });
    expect(c.email).toMatch(ANON_RE);
    expect(c.email).not.toContain(ids.a!.slice(0, 8));   // G-20: aleatório, não o id
    expect(c).toMatchObject({ name: "Cliente removido", phone: null, document: null, documentType: null, companyName: null, passwordHash: null, emailVerifiedAt: null });
    expect(c.deletedAt).not.toBeNull();
    expect(await db.address.count({ where: { customerId: ids.a } })).toBe(0);
    expect(await db.customerSession.count({ where: { customerId: ids.a } })).toBe(0);
    expect(await db.customerAccessCode.count({ where: { email: EMAIL } })).toBe(0);
    expect(await db.quoteViewerSession.count({ where: { email: EMAIL } })).toBe(0);
  });

  it("pedidos: só o e-mail da foto muda; nome, documento e endereço ficam (guarda fiscal)", async () => {
    for (const id of [ids.o1!, ids.o2!]) {
      const o = await db.order.findUniqueOrThrow({ where: { id }, select: { customerSnapshot: true, shippingAddress: true } });
      const snap = o.customerSnapshot as { email: string; name: string; document?: string };
      expect(snap.email).toMatch(ANON_RE);
      expect(snap.name).toBeTruthy();
      expect((o.shippingAddress as { street: string }).street).toBeTruthy();
    }
    const other = await db.order.findUniqueOrThrow({ where: { id: ids.ob }, select: { customerSnapshot: true } });
    expect((other.customerSnapshot as { email: string }).email).toBe(OTHER);
  });

  it("orçamento sem pedido: e-mail anonimizado, nome/telefone/documento/empresa/CEP/mensagem limpos, foto apagada (arquivo e linha)", async () => {
    const q = await db.quote.findUniqueOrThrow({ where: { id: ids.q } });
    expect(q.email).toMatch(ANON_RE);
    expect(q).toMatchObject({ name: "Cliente removido", company: null, document: null, zip: null, message: null });
    expect(q.phone).not.toBe("11900000000");
    expect(await db.quoteAttachment.count({ where: { quoteId: ids.q } })).toBe(0);
    expect(existsSync(path.join(privateRoot(), ...ids.quoteKey!.split("/")))).toBe(false);
  });

  it("pós-venda e conversa encerrados: texto do cliente vira o marcador, anexos apagados; nota e mensagens da equipe ficam", async () => {
    const r = await db.afterSalesRequest.findFirstOrThrow({ where: { customerId: ids.a } });
    expect(r.details).toBe(MARKER);
    expect(r.internalNote).toBe("NOTA-DA-EQUIPE-L2");
    expect(await db.afterSalesAttachment.count({ where: { customerId: ids.a } })).toBe(0);
    expect(existsSync(path.join(privateRoot(), ...ids.afterSalesKey!.split("/")))).toBe(false);
    const msgs = await db.supportMessage.findMany({ where: { caseId: ids.c1 }, orderBy: { createdAt: "asc" } });
    expect(msgs.find((m) => m.authorType === "customer")!.body).toBe(MARKER);
    expect(msgs.find((m) => m.authorType === "staff")!.body).toBe("RESPOSTA-DA-EQUIPE-L2");
    expect(await db.supportAttachment.count({ where: { caseId: ids.c1 } })).toBe(0);
    expect(existsSync(path.join(privateRoot(), ...ids.supportKey!.split("/")))).toBe(false);
  });

  it("auditoria: `to` dos email.sent.* trocado pelo anonimizado; prova (refund.*) intocada; auditoria da execução sem dado pessoal; estatística do pedido apagada", async () => {
    const sent = await db.auditLog.findMany({ where: { action: { in: ["email.sent.order_placed", "email.sent.payment_reminder"] }, entityId: { in: [ids.o1!, ids.o2!] } } });
    expect(sent.length).toBeGreaterThanOrEqual(2);
    for (const s of sent) expect((s.after as { to?: string }).to).toMatch(ANON_RE);
    const prova = await db.auditLog.findFirstOrThrow({ where: { action: "refund.requested", entityId: ids.o1 } });
    expect(prova.after).toEqual({ amountCents: 100, prova: "intocada" });
    const done = await db.auditLog.findFirstOrThrow({ where: { action: "privacy.anonymized", entityId: ids.a } });
    expect(JSON.stringify(done)).not.toContain(EMAIL);
    expect(done.after).toMatchObject({ by: OPERADOR, pedido: PEDIDO });
    expect(await db.analyticsEvent.count({ where: { orderId: ids.o1 } })).toBe(0);
    expect(await db.analyticsEvent.count({ where: { orderId: ids.ob } })).toBeGreaterThanOrEqual(1);   // a de outra pessoa fica
  });

  it("o e-mail real não sobra em NENHUMA tabela do banco", async () => {
    const tables = await db.$queryRaw<{ t: string }[]>`SELECT table_name::text AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    const found: string[] = [];
    for (const { t } of tables) {
      const [row] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${t}" x WHERE x::text ILIKE $1`, `%${EMAIL}%`);
      if (row!.n > 0) found.push(`${t}: ${row!.n}`);
    }
    expect(found).toEqual([]);
  });

  it("lápide gravada (sem dado pessoal); lista de fora exportada ao destino do backup", async () => {
    const [t] = await db.$queryRaw<{ customer_id: string; anon_email: string; exported_at: Date | null }[]>`SELECT customer_id::text, anon_email, exported_at FROM privacy_tombstones WHERE customer_id = ${ids.a}::uuid`;
    expect(t?.customer_id).toBe(ids.a);
    expect(t?.anon_email).toMatch(ANON_RE);
    expect(t?.exported_at).not.toBeNull();
  });

  it("cookie de 90 dias emitido antes: abria antes, não abre depois (página, pós-venda, conversa, pagamento passam por canAccessOrder)", async () => {
    expect(before).toEqual({ o1Access: true, o2Access: true });
    expect(await canAccessOrder(ids.o1!, { ownedOrderIds: parseOwnedOrders(cookie.raw) })).toBe(false);
    expect(await canAccessOrder(ids.o2!, { ownedOrderIds: parseOwnedOrders(cookie.raw) })).toBe(false);
    expect(await S.getEntityConversationForCustomer({ kind: "order", orderId: ids.o1! }, { order: { ownedOrderIds: parseOwnedOrders(cookie.raw) } })).toBeNull();
  });

  it("'Meus pedidos' sem conta: nenhum código é emitido nem vale para o e-mail antigo; sessão antiga não volta", async () => {
    const ip = "203.0.113.90"; Auth.resetCustomerAuthLimitsForTests(ip, EMAIL);
    expect(await Auth.requestOrderLookupCode({ email: EMAIL, orderNumber: ids.o2n }, { ip })).toEqual({ status: "sent" });   // resposta neutra
    expect(await db.customerAccessCode.count({ where: { email: EMAIL } })).toBe(0);
    expect(await Auth.resolveCustomerSession("token-de-sessao-da-titular-l2-com-32-caracteres-ou-mais")).toBeNull();
  });

  it("orçamentos: a consulta pelo e-mail real e a permissão de código emitida antes não abrem nada", async () => {
    expect(await Q.listCustomerQuotes({ viewerEmail: EMAIL })).toEqual([]);
    const grant = addQuoteGrant(null, ids.q!, EMAIL);
    expect(await Q.findCustomerQuote({ quoteNumber: ids.qn }, { grantCookie: grant })).toBeNull();
  });

  it("conversa do orçamento: a equipe não consegue religar o caso nem criar visitante com o e-mail anonimizado", async () => {
    const at = await staffUser("atendimento", "ana.l2@exemplo.com", "Ana L2");
    const n = await db.customer.count();
    await expect(S.sendStaffConversationMessage(at, { kind: "quote", id: ids.q! }, { message: "OI", k: randomUUID() })).rejects.toThrow(/excluíd/i);
    expect(await db.customer.count()).toBe(n);
  });

  it("e-mails do pedido para o endereço anonimizado: pulados e registrados como pulados, nunca como falha", async () => {
    mailer.sent = [];
    const r = await sendOrderEmail(ids.o1!, "order_cancelled");
    expect(r.sent).toBe(false);
    await sendPaymentReminderEmail(ids.o2!, new Date());
    expect(mailer.sent).toEqual([]);
    expect(await db.auditLog.count({ where: { action: "email.failed", entityId: { in: [ids.o1!, ids.o2!] } } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: { startsWith: "email.skipped." }, entityId: { in: [ids.o1!, ids.o2!] } } })).toBeGreaterThanOrEqual(2);
  });

  it("o e-mail real fica livre: conta nova não vê pedidos, orçamentos nem conversas antigos; o limite do cupom continua contando (marca)", async () => {
    const novo = await customer(EMAIL);
    expect(novo).not.toBe(ids.a);
    expect(await db.order.count({ where: { customerId: novo } })).toBe(0);
    expect(await Q.listCustomerQuotes({ customerEmail: EMAIL })).toEqual([]);
    expect(await canAccessOrder(ids.o1!, { customerId: novo })).toBe(false);
    const v = await validateCoupon("PRIMEIRA-L2", 10_000, novo);
    expect(v.valid).toBe(false);
    await db.customer.delete({ where: { id: novo } });
  });

  it("idempotente: rodar de novo responde 'já anonimizado' e não cria outra lápide", async () => {
    const r = await run(args(EMAIL));
    expect(r.code).toBe(0);
    expect(r.out + r.err).toMatch(/já anonimizad/i);
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM privacy_tombstones WHERE customer_id = ${ids.a}::uuid`;
    expect(n).toBe(1);
    expect(await db.auditLog.count({ where: { action: "privacy.anonymized", entityId: ids.a } })).toBe(1);
  });
});

describe("PR-L2 — G-20: o domínio anonimizado é recusado em toda entrada e no banco", () => {
  const anon = "removido-0123456789abcdef01234567@anonimizado.invalid";
  it("lib: reconhece o domínio (maiúsculas e espaços incluídos)", async () => {
    const { isAnonymizedEmail } = await anonLib();
    expect(typeof isAnonymizedEmail).toBe("function");
    expect(isAnonymizedEmail!(` ${anon.toUpperCase()} `)).toBe(true);
    expect(isAnonymizedEmail!("alguem@exemplo.com")).toBe(false);
  });
  it("cadastro, códigos, checkout e orçamento recusam", async () => {
    const ip = "203.0.113.91"; Auth.resetCustomerAuthLimitsForTests(ip, anon);
    expect(await Auth.requestOrderLookupCode({ email: anon, orderNumber: "1" }, { ip })).toEqual({ status: "invalid", field: "email" });
    expect((await Auth.signUp({ name: "Fulano", email: anon, password: "SenhaForte!2026x", confirm: "SenhaForte!2026x" }, { ip })).status).toBe("invalid");
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    await expect(placeOrder(t, null, { name: "Fulano", email: anon, phone: "11933334444", address: { zip: "04567-000", street: "Rua", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
      shippingOptionId: "internal_table:table" })).rejects.toThrow();
    await expect(Q.requestQuote({ name: "Fulano", email: anon, phone: "11999994444", items: [{ offerId: ctx.off100, quantity: 1 }] })).rejects.toThrow();
  });
  it("no banco: cadastro VIVO com o domínio anonimizado é recusado pelo CHECK", async () => {
    await expect(db.customer.create({ data: { email: anon, name: "Plantado", isGuest: true } })).rejects.toThrow();
  });
});

describe("PR-L2 — corrida e execução dupla (§14.9)", () => {
  it("duas execuções ao mesmo tempo: uma anonimiza, a outra responde 'já anonimizado'; uma lápide só", async () => {
    const e = "dupla-l2@exemplo.com"; const c = await customer(e); await deliveredOrder(c, e, 30);
    const [r1, r2] = await Promise.all([run(args(e)), run(args(e))]);
    expect([r1.code, r2.code]).toEqual([0, 0]);
    expect(r1.out + r1.err + r2.out + r2.err).toMatch(/já anonimizad/i);
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM privacy_tombstones WHERE customer_id = ${c}::uuid`;
    expect(n).toBe(1);
  }, 60_000);

  it("compra sem conta com o mesmo e-mail NO MEIO da anonimização: vira cadastro novo com o e-mail real, nunca um pedido preso ao cadastro excluído", async () => {
    const e = "corrida-l2@exemplo.com"; const guest = await guestDeliveredOrder(e);
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let reached!: () => void; const atCommit = new Promise<void>((r) => { reached = r; });
    const anon = run(args(e), { beforeCommit: async () => { reached(); await gate; } });
    await atCommit;
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const buying = placeOrder(t, null, { name: "Compra no Meio", email: e, phone: "11933334444", address: { zip: "04567-000", street: "Rua", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
      shippingOptionId: "internal_table:table" });
    await new Promise((r) => setTimeout(r, 300));
    release();
    const [ra, rb] = await Promise.all([anon, buying.then((v) => ({ ok: true as const, v }), (err: unknown) => ({ ok: false as const, err }))]);
    expect(ra.code, ra.out + ra.err).toBe(0);
    expect((await db.customer.findUniqueOrThrow({ where: { id: guest.customerId } })).deletedAt).not.toBeNull();
    expect(rb.ok, String((rb as { err?: unknown }).err)).toBe(true);
    if (rb.ok) {
      const o = await db.order.findUniqueOrThrow({ where: { id: rb.v.orderId }, select: { customerId: true, customerSnapshot: true } });
      expect(o.customerId).not.toBe(guest.customerId);
      expect((o.customerSnapshot as { email: string }).email).toBe(e);
    }
  }, 60_000);
});
