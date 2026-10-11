/**
 * R-87 — conferência do delta do PR #38 (`e212486..89df803`): comportamento real, sem regex de código-fonte.
 *  - B-5 / M-1: quem está LOGADO paga o pedido marcado pelo caminho real (consulta com código → permissão → Checkout Pro);
 *  - B-5 / M-2: a rota da etiqueta pela página do pedido (cabeçalhos; 404 sem acesso, etiqueta cancelada ou de outro pedido)
 *    — os e-mails de devolução e estorno ficam em `r87-guest-orders.test.ts` ("M-2 (e-mails)");
 *  - B-1: "estornar logo" decidido pelo PAGAMENTO (pedido cancelado com pagamento tardio continua com dinheiro na loja);
 *  - B-2: a página pública do pedido mostra os estornos (da devolução e fora dela), como a conta.
 * Ver docs/05-seguranca/R-87_PEDIDO_SEM_CONTA.md (conferência do delta).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>(); const who = { id: null as string | null };
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined), set: (k: string, v: string) => { jar.set(k, v); } }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/customer-session", () => ({ currentCustomer: async () => (who.id ? { id: who.id, email: "x", name: "x" } : null) }));

const { db, truncateAll } = await import("./setup");
const { admin, ctx, setupStore } = await import("./helpers/stage25");
const { FakeCheckoutPro } = await import("./helpers/fake-checkout-pro");
const { RefundMP } = await import("./helpers/fake-mp-refunds");
const Cart = await import("@/modules/cart/cart.service");
const { placeOrder } = await import("@/modules/checkout/checkout.service");
const Pay = await import("@/modules/payments/payments.service");
const CS = await import("@/modules/payments/checkout-sessions.service");
const { cancelOrder, changeOrderStatus, registerShipment } = await import("@/modules/orders/orders.service");
const { addOwnedOrder, parseOwnedOrders, ORDERS_COOKIE } = await import("@/modules/orders/order-access");
const AS = await import("@/modules/after-sales/after-sales.service");
const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service");
const { getPrivateFileStorage } = await import("@/modules/storage/storage.service");
const { ConsoleEmailSender } = await import("@/integrations/email/console/console-sender");
const { openCheckoutProAction } = await import("@/app/(storefront)/pedido/[id]/actions");
const { requestOrderCodeAction, verifyOrderCodeAction } = await import("@/app/(storefront)/meus-pedidos/actions");
const { GET: labelRoute } = await import("@/app/(storefront)/pedido/[id]/devolucao/etiqueta/[sid]/route");

const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const mailer = new ConsoleEmailSender();
const flush = () => new Promise((r) => setTimeout(r, 50));   // o e-mail do código sai fora da resposta (tempo neutro)
const ADDR = { zip: "04567-000", street: "Rua do Comprador", number: "77", district: "Centro", city: "São Paulo", state: "SP" };
const grant = (orderId: string) => ({ ownedOrderIds: parseOwnedOrders(addOwnedOrder(undefined, orderId)) });
const form = (orderId: string) => { const f = new FormData(); f.set("orderId", orderId); return f; };
const asAccount = (customerId: string | null) => { jar.clear(); who.id = customerId; };
const label = (orderId: string, sid: string) => labelRoute(new Request(`http://localhost:3240/pedido/${orderId}/devolucao/etiqueta/${sid}`), { params: Promise.resolve({ id: orderId, sid }) });

/** Conta CONFIRMADA (com senha) — a dona do e-mail. */
async function account(email: string) {
  return (await db.customer.create({ data: { email, name: "Dona da Conta", isGuest: false, passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$teste$teste", emailVerifiedAt: new Date() } })).id;
}
/** Checkout real SEM entrar na conta (pedido marcado); estado avançado pelo fluxo de pagamento/expedição. */
async function guestOrder(email: string, state: "awaiting_payment" | "paid" | "delivered" = "awaiting_payment") {
  const token = Cart.newCartToken(); await Cart.addItem(token, null, ctx.off100, 1);
  const o = await placeOrder(token, null, { name: "Quem Comprou", email, phone: "11933334444", address: ADDR, shippingOptionId: "internal_table:table" });
  if (state !== "awaiting_payment") {
    const { totalCents } = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: totalCents, externalId: `ext-${o.orderId}` } });
    await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
    if (state === "delivered") {
      await changeOrderStatus(admin, o.orderId, "preparing");
      await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `D2${o.orderNumber}BR`, markShipped: true });
      await changeOrderStatus(admin, o.orderId, "delivered");
    }
  }
  return o;
}
/** Devolução autorizada com etiqueta (arquivo no armazenamento PRIVADO). */
async function returnWithLabel(orderId: string) {
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { customerId: true } });
  const req = await AS.createAfterSalesRequestFromOrderLink(grant(orderId), orderId, { type: "return", reason: "changed_mind" });
  const rc = await db.returnCase.create({ data: { orderId, afterSalesRequestId: req.id, customerId: o.customerId, status: "authorized" } });
  const key = `teste/r87-d2-etiqueta-${rc.id}.pdf`; await getPrivateFileStorage().put(key, Buffer.from("%PDF-1.4 etiqueta"));
  const sh = await db.returnShipment.create({ data: { returnCaseId: rc.id, provider: "Correios (teste)", source: "test_fixture", idempotencyKey: `r87-d2-${rc.id}`, labelStorageKey: key, labelContentType: "application/pdf" } });
  return { rc, sh };
}
async function refundRow(orderId: string, status: string, amountCents: number, returnCaseId: string | null = null) {
  const p = await db.payment.findFirstOrThrow({ where: { orderId, status: { in: ["approved", "partially_refunded"] } } });
  return db.paymentRefund.create({ data: { paymentId: p.id, orderId, returnCaseId, amountCents, status, mode: "manual", reason: returnCaseId ? "return" : "adjustment", idempotencyKey: `r87-d2-${orderId}-${status}-${amountCents}` } });
}

beforeAll(async () => { await truncateAll(); await setupStore(); setEmailSenderForTests(mailer); }, 120_000);
beforeEach(() => {
  mailer.sent.length = 0; jar.clear(); who.id = null;
  CS.setCheckoutProForTests({ gateway: new FakeCheckoutPro(), env: ON, observed: null, contracts: null });
  Pay.setGatewayForTests(new RefundMP()); Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  setEmailSenderForTests(null); await truncateAll(); await db.$disconnect();
});

describe("R-87 delta (B-5, M-1) — quem está logado paga o pedido marcado pelo código", () => {
  it("a sessão sozinha não abre o pagamento; consulta com código (Meus pedidos) → permissão do pedido → o Checkout Pro abre", async () => {
    const email = "r87-d2-pagar@exemplo.com"; const id = await account(email);
    const o = await guestOrder(email);
    asAccount(id);
    expect((await openCheckoutProAction({}, form(o.orderId))).url).toBeFalsy();                 // só a conta: não abre
    expect(await requestOrderCodeAction(o.orderNumber, email)).toMatchObject({ ok: true });
    await flush();
    const code = /\b(\d{6})\b/.exec(mailer.sent.filter((m) => m.to === email).at(-1)?.text ?? "")?.[1];
    expect(code).toBeTruthy();
    expect(await verifyOrderCodeAction(o.orderNumber, email, code!)).toEqual({ ok: true, orderId: o.orderId });
    expect(jar.get(ORDERS_COOKIE)).toBeTruthy();                                                  // a permissão do pedido foi gravada
    const r = await openCheckoutProAction({}, form(o.orderId));
    expect(r.error).toBeUndefined(); expect(r.url).toMatch(/^https:\/\/www\.mercadopago\.com\.br\//);
  });
});

describe("R-87 delta (B-5, M-2) — etiqueta pela página do pedido", () => {
  it("rota: com a permissão do pedido → PDF privado (no-store, nosniff, sandbox, attachment); sem acesso, só a conta, outro pedido ou etiqueta cancelada → 404", async () => {
    const email = "r87-d2-etiqueta@exemplo.com"; const id = await account(email);
    const a = await guestOrder(email, "delivered"); const b = await guestOrder(email, "delivered");
    const la = await returnWithLabel(a.orderId); const lb = await returnWithLabel(b.orderId);
    jar.set(ORDERS_COOKIE, addOwnedOrder(undefined, a.orderId));
    const ok = await label(a.orderId, la.sh.id);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.headers.get("cache-control")).toMatch(/private, no-store/);
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.headers.get("content-security-policy")).toMatch(/sandbox/);
    expect(ok.headers.get("content-disposition")).toMatch(/^attachment; filename="devolucao-pedido-\d+\.pdf"$/);
    expect((await label(a.orderId, lb.sh.id)).status).toBe(404);                                 // etiqueta de OUTRO pedido
    asAccount(id);
    expect((await label(a.orderId, la.sh.id)).status).toBe(404);                                 // só a conta, pedido marcado
    asAccount(null);
    expect((await label(a.orderId, la.sh.id)).status).toBe(404);                                 // sem acesso
    jar.set(ORDERS_COOKIE, addOwnedOrder(undefined, a.orderId));
    await db.returnShipment.update({ where: { id: la.sh.id }, data: { status: "cancelled" } });
    expect((await label(a.orderId, la.sh.id)).status).toBe(404);                                 // etiqueta cancelada
  });

});

describe("R-87 delta (B-2) — a página pública do pedido mostra os estornos", () => {
  it("estorno da devolução no cartão da devolução; estorno fora de devolução na lista; estorno que falhou não aparece", async () => {
    const o = await guestOrder("r87-d2-pagina@exemplo.com", "delivered");
    const { rc } = await returnWithLabel(o.orderId);
    await refundRow(o.orderId, "succeeded", 1500, rc.id);
    await refundRow(o.orderId, "manual_pending", 700);
    await refundRow(o.orderId, "failed", 300);
    const v = await AS.orderLinkAfterSalesView(grant(o.orderId), o.orderId);
    expect(v!.returns[0]!.refunds).toEqual([expect.objectContaining({ amountCents: 1500, label: "Reembolso concluído" })]);
    expect(v!.otherRefunds).toEqual([expect.objectContaining({ amountCents: 700, label: "Reembolso em andamento" })]);
  });
});

describe("R-87 delta (B-1) — \"estornar logo\" pelo PAGAMENTO, não pelo status do pedido", () => {
  it("pedido cancelado pelo painel com arrependimento ativo + pagamento tardio aprovado → dinheiro na loja → \"estornar logo\"; sem pagamento → não", async () => {
    const o = await guestOrder("r87-d2-tardio@exemplo.com");
    const req = await AS.createAfterSalesRequestFromOrderLink(grant(o.orderId), o.orderId, { type: "cancel", reason: "changed_mind" });
    const naoPago = await guestOrder("r87-d2-naopago@exemplo.com");
    const reqNaoPago = await AS.createAfterSalesRequestFromOrderLink(grant(naoPago.orderId), naoPago.orderId, { type: "cancel", reason: "changed_mind" });
    await cancelOrder(admin, o.orderId, "cancelado pelo painel (teste)");
    const { totalCents } = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: totalCents, externalId: `tardio-${o.orderId}` } });
    await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("cancelled");
    expect(await db.paymentException.count({ where: { orderId: o.orderId, kind: "paid_on_cancelled_order" } })).toBe(1);
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("open");   // pedido de arrependimento ainda ativo
    const list = await AS.listAfterSales(admin, {});
    const row = (id: string) => list.items.find((i) => i.id === id)!;
    expect(row(req.id)).toMatchObject({ withdrawal: true, paid: true });
    expect(row(reqNaoPago.id)).toMatchObject({ withdrawal: true, paid: false });
    expect(await AS.getAfterSales(admin, req.id)).toMatchObject({ withdrawal: true, paid: true });
    expect(await AS.getAfterSales(admin, reqNaoPago.id)).toMatchObject({ withdrawal: true, paid: false });
  });
});
