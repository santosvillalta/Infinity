/**
 * Checkout Pro — fixture de E2E (só banco `_test`, só gateway de TESTE `CHECKOUT_PRO_GATEWAY_MODE=fixture`). Chamado pelo spec
 * `tests/e2e/checkout-pro.spec.ts` (imprime JSON na última linha):
 *   --order                         pedido NOVO do Fábio aguardando pagamento → { orderId, orderNumber }
 *   --pay <orderId> --status <s> --method card|pix [--charge <id>]
 *                                   o comprador "paga" na página simulada da última preferência do pedido → { chargeId, preferenceId }
 *   --create-mode ok|exec_timeout|lost_before|not_sent
 *                                   falha injetada na PRÓXIMA criação de preferência do gateway de teste
 *   --state <orderId>               { orderStatus, payments[], sessions[], createCalls } para as asserções
 *   --elapse <orderId>              a sessão ABERTA mais recente do pedido passa a "prazo vencido" (fato de relógio; o painel não
 *                                   pode mandar cancelar pedido já pago — revisão do PR #36, BAIXA-C)
 *   --stuck-refund <orderId>        estorno `unknown` SEM id do gateway, de 2 h atrás (como o POST recusado com 401 da
 *                                   homologação local, A-5) no pagamento do pedido → { refundId }. Só dado de TESTE.
 *   --panel-refund <orderId> --cents <n>
 *                                   estorno feito no "painel do Mercado Pago" (A-10): a lista de estornos que o gateway devolveria
 *                                   entra pelo MESMO caminho da leitura automática (incorporateProviderRefunds) → { providerRefundId }
 *   --cancel-request <orderId>      solicitação de CANCELAMENTO do Fábio para o pedido, aprovada pelo admin do seed → { requestId }
 */
import { db } from "@/lib/db";
import { assertNotProduction } from "@/lib/runtime-guard";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { fixturePay, readControl, writeControl, type FxControl } from "@/integrations/payments/fixture/fixture-checkout-pro";
import { incorporateProviderRefunds } from "@/modules/payments/refunds.service";
import { changeAfterSalesStatus, createAfterSalesRequest } from "@/modules/after-sales/after-sales.service";
import { roles } from "@config/roles";

const EMAIL = "fabio.teste@exemplo.com";
const ADDR = { zip: "04567-000", street: "Rua de Teste", number: "250", district: "Bairro Teste", city: "São Paulo", state: "SP" };
const arg = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const out = (v: unknown) => console.log(JSON.stringify(v));

async function main() {
  assertNotProduction("scripts/e2e/prepare-checkout-pro.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  if (process.env.CHECKOUT_PRO_GATEWAY_MODE !== "fixture") throw new Error("Defina CHECKOUT_PRO_GATEWAY_MODE=fixture.");
  if (process.argv.includes("--order")) {
    const fabio = await db.customer.findUniqueOrThrow({ where: { email: EMAIL } });
    const t = Cart.newCartToken();
    const product = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    const offer = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: product.id, packQty: 100 } } });
    await Cart.addItem(t, null, offer.id, 1);
    const o = await placeOrder(t, fabio.id, { name: "Fábio Teste", email: EMAIL, phone: "11900000005", address: ADDR, shippingOptionId: "internal_table:table" });
    return out({ orderId: o.orderId, orderNumber: o.orderNumber });
  }
  const mode = arg("--create-mode");
  if (mode) { writeControl({ ...readControl(), createMode: mode as FxControl["createMode"] }); return out(readControl()); }
  const payFor = arg("--pay");
  if (payFor) {
    const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId: payFor, preferenceId: { not: null } }, orderBy: { createdAt: "desc" }, select: { preferenceId: true } });
    const c = fixturePay(s.preferenceId!, { status: arg("--status") ?? "approved", method: (arg("--method") as "card" | "pix") ?? "card", chargeId: arg("--charge") });
    return out({ chargeId: c.id, preferenceId: s.preferenceId });
  }
  const stuck = arg("--stuck-refund");
  if (stuck) {
    const p = await db.payment.findFirstOrThrow({ where: { orderId: stuck, status: "approved" }, select: { id: true } });
    const at = new Date(Date.now() - 2 * 3_600_000);
    const r = await db.paymentRefund.create({ data: { orderId: stuck, paymentId: p.id, amountCents: 1_000, status: "unknown", mode: "gateway", reason: "adjustment",
      idempotencyKey: `e2e-a5-${stuck}`, failureCode: "http_401", lastReconcileCode: "not_found_yet", createdAt: at, updatedAt: at, nextReconcileAt: new Date(Date.now() + 3_600_000) } });
    return out({ refundId: r.id });
  }
  const elapse = arg("--elapse");
  if (elapse) {
    const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId: elapse, state: "open" }, orderBy: { createdAt: "desc" }, select: { id: true } });
    await db.checkoutSession.update({ where: { id: s.id }, data: { state: "term_elapsed" } });
    return out({ sessionId: s.id });
  }
  const panel = arg("--panel-refund");
  if (panel) {
    const p = await db.payment.findFirstOrThrow({ where: { orderId: panel, status: { in: ["approved", "partially_refunded"] }, checkoutSessionId: { not: null } }, select: { id: true, externalId: true } });
    const providerRefundId = String(3_318_000_000 + Math.floor(Math.random() * 99_999));
    await incorporateProviderRefunds(p.id, p.externalId!, [{ providerRefundId, amountCents: Number(arg("--cents") ?? "500"), status: "approved", createdAt: new Date() }], "e2e_fixture");
    return out({ providerRefundId });
  }
  const cancelFor = arg("--cancel-request");
  if (cancelFor) {
    const o = await db.order.findUniqueOrThrow({ where: { id: cancelFor }, select: { number: true, customerId: true } });
    const admin = { id: (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
    const r = await createAfterSalesRequest(o.customerId!, { orderNumber: String(o.number), type: "cancel", reason: "changed_mind", details: "E2E A-10: pedido pago pelo Checkout Pro." });
    await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 });
    return out({ requestId: r.id });
  }
  const st = arg("--state");
  if (st) {
    const o = await db.order.findUniqueOrThrow({ where: { id: st }, select: { status: true } });
    const payments = await db.payment.findMany({ where: { orderId: st }, select: { externalId: true, status: true, checkoutSessionId: true } });
    const sessions = await db.checkoutSession.findMany({ where: { orderId: st }, select: { state: true, preferenceId: true } });
    return out({ orderStatus: o.status, payments, sessions, createCalls: readControl().createCalls });
  }
  throw new Error("uso: --order | --pay <orderId> | --create-mode <m> | --state <orderId> | --stuck-refund <orderId> | --panel-refund <orderId> --cents <n> | --cancel-request <orderId>");
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
