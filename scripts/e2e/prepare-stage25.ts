/**
 * Prévia da ETAPA 25 (logística e pós-venda operacional) — SÓ banco `_test`, nunca produção. Precisa de
 * LOGISTICS_PROVIDER_MODE=fixture e PAYMENT_GATEWAY_MODE=fixture (adapters de TESTE — nada sai da máquina).
 * Cliente FICTÍCIO Fábio (fabio.teste@exemplo.com, senha em accounts.ts). Tudo pelos SERVIÇOS reais: checkout, pagamento
 * aprovado pelo fluxo de pagamento (estoque consumido de verdade), expedição, solicitações, devolução, recebimento,
 * inspeção, estorno. Cenários (um pedido cada):
 *   A enviado com rastreio (eventos da transportadora de teste) · B cancelamento aguardando análise (hold) ·
 *   C cancelamento aprovado aguardando execução · D devolução autorizada · E devolução com etiqueta reversa ·
 *   F devolução em trânsito reverso · G recebida aguardando inspeção · H recebida PARCIALMENTE (3 → 2) ·
 *   I inspeção com volta ao estoque · J inspeção danificado · K reembolso pendente (manual) · L reembolso concluído ·
 *   M rastreio sem provider suportado · N rastreio com falha de sincronização.
 * Uso: `tsx scripts/e2e/prepare-stage25.ts` (cenários fixos; idempotente) · `--fresh` (um pedido entregue + devolução
 * aprovada NOVOS para o E2E operar sem depender de estado anterior; imprime JSON) · `--refund-probe` (26C.3: um pedido PAGO
 * e não expedido NOVO, pagamento no gateway de teste — o E2E estorna R$ 0,17, que o gateway de teste EXECUTA e perde a
 * resposta; imprime JSON) · `--payment-probe` (R-37: um pedido AGUARDANDO PAGAMENTO novo; a cobrança Pix é pedida pelo serviço
 * real ao gateway de teste em modo `exec_timeout` — o gateway CRIA a cobrança e a resposta se perde; imprime JSON) ·
 * `--exception-probe` (R-37: dois pedidos NOVOS com dinheiro recebido fora do fluxo normal — Pix pago depois de a reserva
 * vencer e o estoque acabar [pago sem estoque] e Pix pago depois do cancelamento; imprime JSON) · `--paid-states-probe` (R-38,
 * 3ª revisão: pedidos NOVOS já pagos/estornados em que pagar NÃO é válido — pago com legado ambíguo [dois pagamentos aprovados
 * e nenhuma identidade gravada], enviado com legado ambíguo e estornado com o QR do Pix antigo guardado; 4ª revisão: aguardando
 * pagamento com Pix/boleto estornados antes da aprovação local; imprime JSON).
 */
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { assertNotProduction } from "@/lib/runtime-guard";
import { hashPassword } from "@/lib/password";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus, cancelOrderPayment, payOrder, setGatewayForTests } from "@/modules/payments/payments.service";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { FixturePaymentGateway } from "@/integrations/payments/fixture/fixture-gateway";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { createAfterSalesRequest, changeAfterSalesStatus, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { authorizeReturn, createReturnShipment, inspectReturnItem, receiveReturn } from "@/modules/returns/returns.service";
import { requestRefund } from "@/modules/payments/refunds.service";
import { syncTracking } from "@/modules/shipping/tracking.service";
import { E2E_ACCOUNTS } from "./accounts";
import { randomUUID } from "node:crypto";

const EMAIL = "fabio.teste@exemplo.com";
const ADDR = { zip: "04567-000", street: "Rua de Teste", number: "250", district: "Bairro Teste", city: "São Paulo", state: "SP" };
type Admin = Parameters<typeof registerShipment>[0];
/** Solicitação pelo serviço real; o limite por cliente (10/h, em memória) é zerado só NESTE processo de fixture. */
const ask = (customerId: string, input: Parameters<typeof createAfterSalesRequest>[1]) => { resetAfterSalesLimiterForTests(customerId); return createAfterSalesRequest(customerId, input); };

async function order(customerId: string, qty = 1, packQty = 100) {
  const t = Cart.newCartToken();
  const product = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  const offer = await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: product.id, packQty } } });
  await Cart.addItem(t, null, offer.id, qty);
  const o = await placeOrder(t, customerId, { name: "Fábio Teste", email: EMAIL, phone: "11900000005", address: ADDR, shippingOptionId: "internal_table:table" });
  return { id: o.orderId, number: o.orderNumber };
}
/** Pagamento de TESTE aprovado pelo FLUXO real (reserva consumida). `manual` = sem id no gateway → estorno vira pendente manual. */
async function pay(orderId: string, manual = false) {
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId, gateway: "fixture", method: "pix", status: "pending", amountCents: o.totalCents, externalId: manual ? null : `fx-pay-${orderId.slice(0, 8)}` } });
  await applyPaymentStatus(p.id, "approved", { source: "manual", raw: { fixture: true } });
}
async function ship(admin: Admin, orderId: string, code: string | null, trackingProvider: string | null = null, deliver = false) {
  await changeOrderStatus(admin, orderId, "preparing");
  const s = await registerShipment(admin, orderId, { provider: "Transportadora (teste)", serviceName: "Envio padrão (teste)", trackingCode: code, markShipped: true, trackingProvider });
  if (deliver) await changeOrderStatus(admin, orderId, "delivered");
  return s.id;
}
/** Entregue + devolução solicitada e APROVADA. */
async function returnApproved(admin: Admin, customerId: string, qty = 1) {
  const o = await order(customerId, qty); await pay(o.id); await ship(admin, o.id, `TESTE${o.number}BR`, null, true);
  const r = await ask(customerId, { orderNumber: o.number, type: "return", reason: "incompatible", details: "Não serviu no meu painel (teste)." });
  await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 });
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.id }, select: { id: true } });
  return { ...o, requestId: r.id, orderItemId: item.id };
}
async function authorized(admin: Admin, customerId: string, qty = 1) {
  const r = await returnApproved(admin, customerId, qty);
  const rc = await authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: qty }] });
  return { ...r, returnCaseId: rc.id };
}
async function received(admin: Admin, customerId: string, qty = 1, got = qty) {
  const r = await authorized(admin, customerId, qty);
  const ri = await db.returnItem.findFirstOrThrow({ where: { returnCaseId: r.returnCaseId }, select: { id: true } });
  await receiveReturn(admin, { returnCaseId: r.returnCaseId, version: 1, items: [{ returnItemId: ri.id, quantityReceived: got }] });
  return { ...r, returnItemId: ri.id };
}

async function main() {
  assertNotProduction("scripts/e2e/prepare-stage25.ts");
  const dbName = new URL((process.env.DATABASE_URL ?? "").replace(/^postgres(ql)?:/, "http:")).pathname.slice(1);
  if (!dbName.endsWith("_test")) throw new Error(`Recusado: "${dbName}" não é um banco _test.`);
  if (process.env.LOGISTICS_PROVIDER_MODE !== "fixture" || process.env.PAYMENT_GATEWAY_MODE !== "fixture") throw new Error("Defina LOGISTICS_PROVIDER_MODE=fixture e PAYMENT_GATEWAY_MODE=fixture.");
  const u = await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" }, select: { id: true } });
  const admin = { id: u.id, email: "admin@infinity.local", name: "Admin (prévia)", roles: ["admin"], permissions: [...roles.admin] } as Admin;
  let fabio = await db.customer.findUnique({ where: { email: EMAIL } });
  const fresh = process.argv.includes("--fresh");
  // mapa dos cenários gravado numa auditoria MARCADORA (E2E localiza por número, sem raspar texto; rodada parcial é retomada)
  const marker = await db.auditLog.findFirst({ where: { action: "fixture.stage25.scenarios" }, orderBy: { createdAt: "desc" } });
  if (process.argv.includes("--json")) { console.log(JSON.stringify(marker?.after ?? null)); return db.$disconnect(); }
  // o limite REAL de solicitações por cliente (10/h) vale no site; aqui é fixture de teste num processo próprio
  const relax = () => { if (fabio) resetAfterSalesLimiterForTests(fabio.id); };
  if (process.argv.includes("--refund-probe")) {
    if (!fabio) throw new Error("Rode primeiro sem --refund-probe.");
    const o = await order(fabio.id); await pay(o.id);
    console.log(JSON.stringify({ orderId: o.id, orderNumber: o.number }));
    return db.$disconnect();
  }
  if (process.argv.includes("--payment-probe")) {
    if (!fabio) throw new Error("Rode primeiro sem --payment-probe.");
    const o = await order(fabio.id);
    // só NESTE processo de fixture: o gateway de teste cria a cobrança e "perde" a resposta (timeout)
    setGatewayForTests(new FixturePaymentGateway()); process.env.FIXTURE_PAYMENT_CREATE = "exec_timeout";
    const r = await payOrder({ orderId: o.id, method: "pix" });
    if (!r.confirming) throw new Error("fixture R-37: esperado resultado não confirmado");
    console.log(JSON.stringify({ orderId: o.id, orderNumber: o.number, paymentId: r.paymentId }));
    return db.$disconnect();
  }
  if (process.argv.includes("--paid-states-probe")) {
    if (!fabio) throw new Error("Rode primeiro sem --paid-states-probe.");
    // legado AMBÍGUO: pago pelo fluxo real; a identidade do pagamento que liquidou some (dado anterior à R-38) e há um 2º aprovado
    const ambiguous = async (o: { id: string }) => {
      const t = await db.order.update({ where: { id: o.id }, data: { settledPaymentId: null }, select: { totalCents: true } });
      await db.payment.create({ data: { orderId: o.id, gateway: "fixture", method: "boleto", status: "approved", amountCents: t.totalCents, creationStatus: "failed",
        externalId: `fx-amb-${o.id.slice(0, 8)}`, boletoUrl: "https://exemplo.invalid/boleto-antigo", boletoBarcode: "23790000000000000000000000000000000000000000" } });
    };
    const a = await order(fabio.id); await pay(a.id); await ambiguous(a);
    const sh = await order(fabio.id); await pay(sh.id); await ship(admin, sh.id, `TESTE${sh.number}BR`); await ambiguous(sh);
    // estornado com o QR do Pix ANTIGO ainda guardado no pagamento (o cliente nunca pode ver "pague pelo Pix" aqui)
    const r = await order(fabio.id);
    const ro = await db.order.findUniqueOrThrow({ where: { id: r.id }, select: { totalCents: true } });
    const rp = await db.payment.create({ data: { orderId: r.id, gateway: "fixture", method: "pix", status: "pending", amountCents: ro.totalCents, externalId: `fx-qr-${r.id.slice(0, 8)}`,
      pixQrCode: "00020126-QR-ANTIGO-DE-TESTE", pixQrBase64: null } });
    await applyPaymentStatus(rp.id, "approved", { source: "manual", raw: { fixture: true } });
    // R-38 (6ª revisão): o "gateway de teste" confirmou o estorno total (consulta simulada) — origem nominal não é prova
    await applyPaymentStatus(rp.id, "refunded", { source: "webhook", raw: { fixture: true },
      confirmation: { externalId: rp.externalId!, status: "refunded", amountCents: ro.totalCents, via: "webhook_query" } });
    // R-38 (4ª revisão): estorno que chega ANTES da aprovação local (evento fora de ordem) — o pedido continua AGUARDANDO
    // pagamento e a tentativa guarda o QR do Pix / o boleto antigos: o instrumento encerrado nunca pode aparecer
    const fid = fabio.id;
    const closed = async (method: "pix" | "boleto") => {
      const x = await order(fid);
      const t = await db.order.findUniqueOrThrow({ where: { id: x.id }, select: { totalCents: true } });
      const cp = await db.payment.create({ data: { orderId: x.id, gateway: "fixture", method, status: "pending", amountCents: t.totalCents, externalId: `fx-cl-${method}-${x.id.slice(0, 8)}`,
        ...(method === "pix" ? { pixQrCode: "00020126-QR-ANTIGO-DE-TESTE" } : { boletoUrl: "https://exemplo.invalid/boleto-antigo", boletoBarcode: "23790000000000000000000000000000000000000000" }) } });
      await applyPaymentStatus(cp.id, "refunded", { source: "webhook", raw: { fixture: true },
        confirmation: { externalId: cp.externalId!, status: "refunded", amountCents: t.totalCents, via: "webhook_query" } });
      return { orderId: x.id, orderNumber: x.number };
    };
    const closedPix = await closed("pix"); const closedBoleto = await closed("boleto");
    console.log(JSON.stringify({ ambiguous: { orderId: a.id, orderNumber: a.number }, shipped: { orderId: sh.id, orderNumber: sh.number }, refunded: { orderId: r.id, orderNumber: r.number }, closedPix, closedBoleto }));
    return db.$disconnect();
  }
  if (process.argv.includes("--exception-probe")) {
    if (!fabio) throw new Error("Rode primeiro sem --exception-probe.");
    // R-37 — dinheiro recebido fora do fluxo normal, pelos SERVIÇOS reais (gateway de teste, só neste processo):
    setGatewayForTests(new FixturePaymentGateway()); process.env.FIXTURE_PAYMENT_CREATE = "ok";
    const pid = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
    // (1) Pix gerado → a reserva vence (job real) → o estoque acaba → o Pix antigo é pago: PAGO SEM ESTOQUE (exceção aberta).
    //     O esgotamento é temporário e desfeito logo depois (E2E roda com 1 worker: nenhum outro spec corre em paralelo).
    const s = await order(fabio.id);
    const ps = await payOrder({ orderId: s.id, method: "pix" });
    await db.stockReservation.updateMany({ where: { orderId: s.id, status: "active" }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await expireReservations(new Date());
    const avail = (await getStock(pid)).available;
    await recordMovement(admin, { productId: pid, type: "out", quantity: avail, note: "fixture R-37: esgotamento temporário" });
    await applyPaymentStatus(ps.paymentId, "approved", { source: "webhook", raw: { fixture: true } });
    await recordMovement(admin, { productId: pid, type: "in_", quantity: avail, note: "fixture R-37: estoque restaurado" });
    // (2) Pix gerado → pedido cancelado pela equipe → o Pix antigo é pago: PAGO EM PEDIDO CANCELADO (exceção aberta)
    const c = await order(fabio.id);
    const pc = await payOrder({ orderId: c.id, method: "pix" });
    await cancelOrderPayment(admin, c.id, "fixture R-37: cliente desistiu");
    await applyPaymentStatus(pc.paymentId, "approved", { source: "webhook", raw: { fixture: true } });
    console.log(JSON.stringify({ stock: { orderId: s.id, orderNumber: s.number }, cancelled: { orderId: c.id, orderNumber: c.number } }));
    return db.$disconnect();
  }
  if (fresh) {
    if (!fabio) throw new Error("Rode primeiro sem --fresh.");
    relax();
    const r = await returnApproved(admin, fabio.id, 3);
    const c = await order(fabio.id); await pay(c.id); await changeOrderStatus(admin, c.id, "preparing");
    const cr = await ask(fabio.id, { orderNumber: c.number, type: "cancel", reason: "changed_mind" });
    console.log(JSON.stringify({ returnOrder: r.number, returnRequestId: r.requestId, cancelOrder: c.number, cancelOrderId: c.id, cancelRequestId: cr.id }));
    return db.$disconnect();
  }
  // `--novo-conjunto`: cria um CONJUNTO NOVO de A–N (os antigos ficam como estão) quando uma revisão manual já consumiu
  // os cenários (ex.: estorno pendente confirmado no painel). Nunca edita estorno/estoque existente para "voltar" o cenário.
  if (marker && !process.argv.includes("--novo-conjunto")) { console.log("cenários da Etapa 25 já existem — nada a fazer"); return db.$disconnect(); }
  fabio ??= await db.customer.create({ data: { email: EMAIL, name: "Fábio Teste", phone: "11900000005", isGuest: false, emailVerifiedAt: new Date(), passwordHash: await hashPassword(E2E_ACCOUNTS[EMAIL]) } });
  const f = fabio.id; const out: Record<string, string> = {};
  const step = <T,>(v: T) => { relax(); return v; };
  relax();

  { const o = await order(f); await pay(o.id); const sid = await ship(admin, o.id, `FX${o.number}SAIUBR`, "fixture"); await syncTracking({ kind: "shipment", id: sid }, { force: true }); out.A = o.number; }
  { const o = await order(f); await pay(o.id); await changeOrderStatus(admin, o.id, "preparing");
    await ask(f, { orderNumber: o.number, type: "cancel", reason: "changed_mind", details: "Pedi em duplicidade (teste)." }); out.B = o.number; }
  { const o = await order(f, 2); await pay(o.id);
    const r = await ask(f, { orderNumber: o.number, type: "cancel", reason: "delay" }); await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 }); out.C = o.number; }
  out.D = (await authorized(admin, f)).number;
  { const r = await authorized(admin, f); await createReturnShipment(admin, { mode: "provider", returnCaseId: r.returnCaseId, providerId: "fixture", idempotencyKey: randomUUID() }); out.E = r.number; }
  { const r = await authorized(admin, f);
    const s = await createReturnShipment(admin, { mode: "manual", returnCaseId: r.returnCaseId, carrier: "Transportadora (teste)", serviceName: "Reversa (teste)", trackingCode: `REVFX${r.number}BR`, trackingProvider: "fixture", idempotencyKey: randomUUID() });
    await syncTracking({ kind: "return", id: s.id }, { force: true }); out.F = r.number; }
  out.G = (await received(admin, f)).number;
  out.H = (await received(admin, f, 3, 2)).number;
  { const r = await received(admin, f, 2); await inspectReturnItem(admin, { returnItemId: r.returnItemId, condition: "as_new", decisions: [{ kind: "restock", quantity: 2 }], idempotencyKey: randomUUID() }); out.I = r.number; }
  { const r = await received(admin, f); await inspectReturnItem(admin, { returnItemId: r.returnItemId, condition: "damaged", note: "Conector quebrado (teste).", decisions: [{ kind: "damaged", quantity: 1 }], idempotencyKey: randomUUID() }); out.J = r.number; }
  { const o = await order(f); await pay(o.id, true); await ship(admin, o.id, `TESTE${o.number}BR`, null, true);
    const r = await ask(f, { orderNumber: o.number, type: "return", reason: "damaged" }); await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 });
    const it = await db.orderItem.findFirstOrThrow({ where: { orderId: o.id } }); const rc = await authorizeReturn(admin, { requestId: r.id, items: [{ orderItemId: it.id, quantity: 1 }] });
    const ri = await db.returnItem.findFirstOrThrow({ where: { returnCaseId: rc.id } }); await receiveReturn(admin, { returnCaseId: rc.id, version: 1, items: [{ returnItemId: ri.id, quantityReceived: 1 }] });
    await inspectReturnItem(admin, { returnItemId: ri.id, decisions: [{ kind: "quarantine", quantity: 1 }], idempotencyKey: randomUUID() });
    await requestRefund(admin, { orderId: o.id, reason: "return", returnCaseId: rc.id, idempotencyKey: randomUUID() }); out.K = o.number; }
  { const r = await received(admin, f); await inspectReturnItem(admin, { returnItemId: r.returnItemId, condition: "opened", decisions: [{ kind: "restock", quantity: 1 }], idempotencyKey: randomUUID() });
    await requestRefund(admin, { orderId: r.id, reason: "return", returnCaseId: r.returnCaseId, idempotencyKey: randomUUID() }); out.L = r.number; }
  { const o = await order(f); await pay(o.id); const sid = await ship(admin, o.id, `TESTE${o.number}BR`);
    await db.shipment.update({ where: { id: sid }, data: { trackingProvider: "melhorenvio" } }); await syncTracking({ kind: "shipment", id: sid }, { force: true }); out.M = o.number; }
  { const o = await order(f); await pay(o.id); const sid = await ship(admin, o.id, `FX${o.number}FALHABR`, "fixture"); await syncTracking({ kind: "shipment", id: sid }, { force: true }); out.N = o.number; }

  step(null);
  await db.auditLog.create({ data: { actorType: "system", action: "fixture.stage25.scenarios", entityType: "fixture", entityId: "stage25", after: out } });
  console.log(`Etapa 25 pronta em ${dbName}: ${Object.entries(out).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
