/**
 * Alerta "atenção no dinheiro" diz QUAL pedido e leva ao pedido (M-2 da revisão do #86; docs/05-seguranca/ALERTA_DINHEIRO_QUAL_PEDIDO.md),
 * banco `_test`, serviços reais, remetente falso. O número do pedido vem da tabela de pedidos a partir do que a auditoria cita (o próprio
 * pedido, um pagamento ou uma sessão de checkout). Falha ao achar o número NUNCA derruba o alerta: o e-mail sai igual, sem o número.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { publicBaseUrl } from "@/modules/notifications/email-layout";
import { scanSecurityAlerts } from "@/modules/security-alerts/alerts.service";
import * as alertOrders from "@/modules/security-alerts/alert-orders";
import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

const sent: EmailMessage[] = [];
const fake: EmailSender = { id: "fake", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: "x" }; } };
const NOW = new Date("2026-10-15T15:00:00Z");
const min = (m: number) => new Date(NOW.getTime() + m * 60_000);
const OWNER = "dono@exemplo.com";
const MONEY = "Alerta de segurança: atenção no dinheiro (pagamento ou webhook)";
const money = () => sent.filter((m) => m.to === OWNER && m.subject === MONEY);

const audit = (action: string, at: Date, o: { entityType: string; entityId: string | null; after?: unknown }) =>
  db.auditLog.create({ data: { actorType: "system", action, entityType: o.entityType, entityId: o.entityId, after: o.after as never, ip: null, createdAt: at } });

let A = { id: "", number: "", paymentId: "" }; let B = { id: "", number: "", sessionId: "" };

beforeAll(async () => {
  await truncateAll(); await setupStore();
  const c = await customer("cliente-alerta@exemplo.com");
  const a = await orderFor(c, "cliente-alerta@exemplo.com", "awaiting_payment");
  const b = await orderFor(c, "cliente-alerta@exemplo.com", "awaiting_payment");
  const totalA = (await db.order.findUniqueOrThrow({ where: { id: a.orderId }, select: { totalCents: true } })).totalCents;
  const pay = await db.payment.create({ data: { orderId: a.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: totalA, externalId: `ext-${a.orderId}` } });
  const sessionId = randomUUID();
  await db.checkoutSession.create({ data: { id: sessionId, orderId: b.orderId, gateway: "fake", state: "creating", amountCents: 1, methods: ["pix"], idempotencyKey: `cps-${sessionId}`,
    externalReference: `INFS-${b.orderNumber}-${sessionId}`, expectedEnvironment: "homologation", expectedAccountId: "acc", termEndsAt: min(60), createdAt: min(-10) } });
  A = { id: a.orderId, number: String(a.orderNumber), paymentId: pay.id }; B = { id: b.orderId, number: String(b.orderNumber), sessionId };
}, 180_000);
afterAll(async () => { vi.restoreAllMocks(); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });
beforeEach(async () => {
  sent.length = 0; setEmailSenderForTests(fake); vi.restoreAllMocks();
  await db.notificationDelivery.deleteMany({ where: { entityType: "audit_log" } }); await db.auditLog.deleteMany({});
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: OWNER as never }, create: { key: "notifications.owner_email", value: OWNER as never, type: "string", group: "notifications", label: "E-mail para avisos de venda" } });
});

describe("o alerta de dinheiro diz qual pedido", () => {
  it("pagamento, sessão de checkout e o próprio pedido viram 'Pedido #N'; o botão abre o pedido mais recente; cobrança órfã vira 'sem pedido ligado'", async () => {
    await audit("payment.webhook.amount_mismatch", min(-5), { entityType: "payment", entityId: A.paymentId, after: { expected: 100, received: 90 } });
    await audit("checkout_session.failed_but_charged", min(-3), { entityType: "checkout_session", entityId: B.sessionId, after: { externalId: "MP-777" } });
    await audit("payment.exception.opened.paid_without_stock", min(-2), { entityType: "order", entityId: A.id });
    await audit("checkout_charge.orphan", min(-1), { entityType: "checkout_charge_observation", entityId: randomUUID(), after: { externalId: "MP-999" } });
    expect((await scanSecurityAlerts(NOW)).enqueued).toBeGreaterThanOrEqual(1);
    expect(money()).toHaveLength(1);
    const m = money()[0]!;
    expect(m.text).toContain(`Pedido #${A.number}: valor do pagamento diferente do esperado`);
    expect(m.text).toContain(`Pedido #${B.number}: cobrança aprovada em sessão que falhou`);
    expect(m.text).toContain(`Pedido #${A.number}: pagamento aprovado sem estoque`);
    expect(m.text).toMatch(/Sem pedido ligado[^\n]*: cobrança sem pedido/);
    expect(m.text).not.toMatch(/MP-\d+|externalId|expected|received/);
    const base = publicBaseUrl()!.replace(/\/$/, "");
    expect(m.html).toContain(`href="${base}/admin/pedidos/${A.id}"`);   // a ocorrência mais recente COM pedido é a exceção do pedido A (a órfã, mais nova, não tem pedido)
    expect(m.html).not.toContain("/admin/atencao");
    expect(m.html + m.text).not.toMatch(/Centro de atenção/);
  });

  it("pedido que a auditoria cita mas não existe (id válido, sem linha) ou id estranho: 'pedido não identificado — procure em Pedidos' (nunca 'sem pedido ligado'), botão de Pedidos, nada de link inventado", async () => {
    await audit("checkout_session.create.unknown", min(-2), { entityType: "checkout_session", entityId: randomUUID(), after: { orderId: randomUUID(), code: "x" } });
    await audit("payment.refund_effects_held", min(-1), { entityType: "payment", entityId: randomUUID(), after: { orderId: "../../admin/usuarios", reason: "x" } });
    await scanSecurityAlerts(NOW);
    expect(money()).toHaveLength(1);
    const m = money()[0]!;
    expect(m.text).not.toContain("Pedido #");
    expect(m.text).toMatch(/Pedido não identificado — procure em Pedidos/);
    expect(m.text).not.toMatch(/Sem pedido ligado/);
    expect(m.html).toContain(`href="${publicBaseUrl()!.replace(/\/$/, "")}/admin/pedidos"`);
    expect(m.html).not.toMatch(/admin\/pedidos\/|admin\/usuarios|admin\/status/);
  });

  it("falha ao achar o número do pedido (banco recusa a consulta): o e-mail SAI, sem número, dizendo 'pedido não identificado — procure em Pedidos' (nunca 'sem pedido ligado') e com o botão de Pedidos", async () => {
    await audit("payment.webhook.amount_mismatch", min(-1), { entityType: "payment", entityId: A.paymentId, after: { expected: 100, received: 90 } });
    vi.spyOn(alertOrders, "resolveAlertOrders").mockRejectedValue(new Error("banco fora"));
    await scanSecurityAlerts(NOW);
    expect(money()).toHaveLength(1);
    const m = money()[0]!;
    expect(m.text).toMatch(/valor do pagamento diferente do esperado/);
    expect(m.text).not.toContain("Pedido #");
    expect(m.text).toMatch(/Pedido não identificado — procure em Pedidos: valor do pagamento diferente do esperado/);
    expect(m.text).not.toMatch(/Sem pedido ligado/);
    expect(m.html).toContain(`href="${publicBaseUrl()!.replace(/\/$/, "")}/admin/pedidos"`);
    expect(m.html).not.toContain("/admin/status");
  });

  it("a varredura só LÊ: pedidos, pagamentos e sessões ficam como estavam", async () => {
    const before = await Promise.all([db.order.findMany({ orderBy: { id: "asc" } }), db.payment.findMany({ orderBy: { id: "asc" } }), db.checkoutSession.findMany({ orderBy: { id: "asc" } })]);
    await audit("payment.webhook.amount_mismatch", min(-1), { entityType: "payment", entityId: A.paymentId });
    await audit("checkout_session.failed_but_charged", min(-2), { entityType: "checkout_session", entityId: B.sessionId });
    await scanSecurityAlerts(NOW);
    const after = await Promise.all([db.order.findMany({ orderBy: { id: "asc" } }), db.payment.findMany({ orderBy: { id: "asc" } }), db.checkoutSession.findMany({ orderBy: { id: "asc" } })]);
    const plain = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x));
    expect(plain(after)).toBe(plain(before));
  });
});
