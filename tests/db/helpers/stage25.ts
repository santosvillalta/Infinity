/**
 * Fábrica de cenários da Etapa 25 (banco `_test`): loja mínima publicada + pedidos em estados reais, pelos SERVIÇOS
 * (checkout real; pagamento aprovado pelo fluxo de pagamento com gateway de teste). Nada aqui roda fora de teste.
 */
import { db } from "../setup";
import { runSeed } from "../../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement, getStock } from "@/modules/inventory/inventory.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { applyPaymentStatus, setGatewayForTests } from "@/modules/payments/payments.service";
import { GatewayCallError, type PaymentGateway } from "@/modules/payments/ports/payment-gateway";

export const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000401", email: "adm25@x", name: "Admin 25", roles: ["admin"], permissions: [...roles.admin] };
export const atendimento: SessionUser = { id: "00000000-0000-4000-8000-000000000402", email: "at25@x", name: "Atendimento 25", roles: ["atendimento"], permissions: [...roles.atendimento] };
export const leitor: SessionUser = { id: "00000000-0000-4000-8000-000000000403", email: "le25@x", name: "Leitor 25", roles: ["financeiro"], permissions: [...roles.financeiro] };
export const estoque: SessionUser = { id: "00000000-0000-4000-8000-000000000404", email: "es25@x", name: "Estoque 25", roles: ["estoque"], permissions: [...roles.estoque] };

export const ctx = { off100: "", productId: "", unitPriceCents: 4975 };

/** Gateway de TESTE: registra chamadas; `failRefund` simula recusa; nada sai da máquina. */
export const gatewayCalls: { refund: { externalId: string; amountCents?: number }[] } = { refund: [] };
export let failRefund = false;
export function setFailRefund(v: boolean) { failRefund = v; }
export const testGateway: PaymentGateway = {
  id: "teste", isConfigured: () => true,
  createPayment: async (i) => ({ externalId: `ext-${i.orderId}`, status: "pending" }),
  getPayment: async (id) => ({ externalId: id, status: "approved" }),
  refund: async (externalId, amountCents) => {
    gatewayCalls.refund.push({ externalId, amountCents });
    // 26C.3: recusa do gateway = evidência de NÃO execução (erro genérico agora significaria resultado DESCONHECIDO)
    if (failRefund) throw new GatewayCallError("not_executed", "not_sent_refused");   // R-38: única falha provada = "nem saiu"
    return { externalId, refundedCents: amountCents ?? 0, status: amountCents != null ? "partially_refunded" : "refunded" };
  },
  listRefunds: async () => [], findPaymentsByReference: async () => [],
  cancel: async () => undefined,
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }),
};

export async function setupStore() {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await runSeed();
  setGatewayForTests(testGateway);
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } }); ctx.productId = pix.id;
  ctx.off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: ctx.unitPriceCents });
  await addImage(admin, pix.id, { url: "/uploads/teste.jpg", alt: "teste" });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 100_000 });
  await setProductStatus(admin, pix.id, "active");
  await db.setting.upsert({ where: { key: "store.origin_zip" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "loja", label: "CEP" }, update: { value: "01001-000" } });
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
}

export async function customer(email: string) {
  return (await db.customer.create({ data: { email, name: "Cliente Teste", isGuest: false, emailVerifiedAt: new Date() } })).id;
}

export type State = "awaiting_payment" | "paid" | "preparing" | "shipped" | "delivered";
/** Pedido pelo checkout real; `qty` em pacotes de 100. Pago = pagamento criado e aprovado PELO FLUXO de pagamento (estoque consumido). */
export async function orderFor(customerId: string, email: string, state: State = "paid", qty = 1) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, qty);
  const o = await placeOrder(t, customerId, { name: "Cliente Teste", email, phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  if (state !== "awaiting_payment") {
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await applyPaymentStatus(p.id, "approved", { source: "manual" });
    if (state !== "paid") await changeOrderStatus(admin, o.orderId, "preparing");
    if (state === "shipped" || state === "delivered") await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `TESTE${o.orderNumber}BR`, markShipped: true });
    if (state === "delivered") await changeOrderStatus(admin, o.orderId, "delivered");
  }
  return o;
}

export const onHand = async () => (await getStock(ctx.productId)).onHand;
export const available = async () => (await getStock(ctx.productId)).available;

/**
 * Corrida REAL e determinística: `holder` trava o pedido (FOR UPDATE) e só solta depois que `contender` comprovadamente
 * ficou BLOQUEADO esperando o lock; aí grava `during` e faz commit. O contender precisa então revalidar e enxergar isso.
 */
export async function raceOnOrderLock<T>(orderId: string, during: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<unknown>, contender: () => Promise<T>) {
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let signalLocked!: () => void; const locked = new Promise<void>((r) => { signalLocked = r; });
  const holder = db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    signalLocked(); await gate; await during(tx);
  }, { timeout: 30_000, maxWait: 10_000 });
  await locked;
  let settled = false;
  const c = contender().then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e: e as Error })).finally(() => { settled = true; });
  // espera o contender chegar no lock: ele aparece em pg_locks aguardando (granted = false)
  for (let i = 0; i < 100; i++) {
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid','tuple')`;
    if (n > 0) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  const blockedBeforeRelease = !settled;
  release(); await holder;
  return { result: await c, blockedBeforeRelease };
}
