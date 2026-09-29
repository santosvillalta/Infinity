/**
 * R-37 (conclusão) — pagamento confirmado × reserva × estoque × pedido (banco `_test`, serviços reais, gateway falso).
 * Regra: pagamento confirmado NUNCA vira "pedido normalmente pago" se o estoque necessário já não existe; dinheiro recebido
 * nunca some em auditoria; nada de estoque negativo, baixa dupla, estorno/cancelamento automático.
 * Estoque "= 1" = exatamente o saldo de UM pedido (1 pacote de 100 unidades).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, customer, estoque, orderFor, setupStore } from "./helpers/stage25";
import { FakeMP } from "./helpers/fake-mp";
import * as Pay from "@/modules/payments/payments.service";
import { reconcilePaymentCreation } from "@/modules/payments/payment-creation.service";
import { acknowledgeException, allocateStockForException, openPaymentExceptionCount, StockStillMissingError } from "@/modules/payments/payment-exceptions.service";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { changeOrderStatus, getOrder, listOrders, registerShipment } from "@/modules/orders/orders.service";
import { listCustomerOrderSummaries } from "@/modules/customers/customer-account.service";
import { runReadiness } from "@/modules/ops/readiness";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { paymentsConfig } from "@config/payments";

const UNIT = 100;                                                  // 1 pacote = 100 unidades
/** Testes de corrida repetem N ciclos COMPLETOS (checkout + cobrança + aprovação + expiração): ~0,25 s por ciclo isolado,
 *  mais sob a suíte inteira no mesmo banco — o padrão de 5 s não comporta N ciclos. Sem retry: a 1ª falha reprova. */
const LOOP_TIMEOUT = 60_000;
let fake: FakeMP;
const later = (min: number) => new Date(Date.now() + min * 60_000);
const ago = (min: number) => new Date(Date.now() - min * 60_000);

/** Deixa o saldo DISPONÍVEL do produto exatamente em `n` unidades (entrada/saída auditada, só no `_test`). */
async function setAvailable(n: number) {
  const { available } = await getStock(ctx.productId);
  if (available > n) await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: available - n, note: "teste R-37: saldo exato" });
  if (available < n) await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: n - available, note: "teste R-37: saldo exato" });
  expect((await getStock(ctx.productId)).available).toBe(n);
}
const buyer = async (tag: string) => { const email = `${tag}.${randomUUID().slice(0, 6)}@exemplo.com`; return { id: await customer(email), email }; };
const newOrder = async (tag: string) => { const c = await buyer(tag); return { ...(await orderFor(c.id, c.email, "awaiting_payment")), customerId: c.id, email: c.email }; };
/** A reserva do pedido "venceu" (sem esperar 30 min): só o prazo muda; quem libera é o job real. */
const expireReservationOf = (orderId: string) => db.stockReservation.updateMany({ where: { orderId, status: "active" }, data: { expiresAt: ago(1) } });
/** A tentativa de cobrança é mais velha que o teto do hold (sem esperar 60 min). */
const ageAttempt = (paymentId: string, minutes: number) => db.payment.update({ where: { id: paymentId }, data: { createdAt: ago(minutes) } });
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
const status = async (orderId: string) => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status;
const sales = async (orderId: string) => db.inventoryMovement.count({ where: { type: "sale", referenceId: { in: (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id) } } });
const exceptions = (orderId: string) => db.paymentException.findMany({ where: { orderId } });
async function invariants() {
  const s = await getStock(ctx.productId);
  expect(s.onHand).toBeGreaterThanOrEqual(0);
  expect(s.available).toBeGreaterThanOrEqual(0);
  // nenhuma reserva baixada duas vezes
  const dup = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT reference_id FROM inventory_movements WHERE type = 'sale' GROUP BY reference_id HAVING count(*) > 1) x`;
  expect(dup[0].n).toBe(0);
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new FakeMP(); Pay.setGatewayForTests(fake); });
afterAll(async () => { Pay.setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("1/2 — UNKNOWN × reserva × estoque (estoque = 1)", () => {
  it("OBRIGATÓRIO 1: A UNKNOWN → reserva vence (hold segura até o teto) → expira → B compra → A APPROVED tardio: pago SEM estoque, bloqueado, visível", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("a"); fake.modes = ["exec_timeout"];
    const pa = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(pa.confirming).toBe(true);
    // a reserva de A chega ao prazo, mas a cobrança tem resultado DESCONHECIDO: o job não libera (hold)
    await expireReservationOf(A.orderId);
    expect(await expireReservations(new Date())).toBe(0);
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(1);
    await expect(orderFor((await buyer("b0")).id, "b0@exemplo.com", "awaiting_payment")).rejects.toThrow(/não está disponível/);   // checkout real
    // o teto do hold passou (tentativa com mais de 60 min): a reserva expira normalmente — estoque nunca fica preso para sempre
    await ageAttempt(pa.paymentId, paymentsConfig.creationReconcile.reservationHoldMaxMinutes + 1);
    expect(await expireReservations(new Date())).toBe(1);
    const B = await newOrder("b");                                                       // B compra a última unidade
    // o Mercado Pago tinha criado a cobrança de A; o cliente pagou; a conciliação/webhook traz APPROVED
    fake.charges[0].status = "approved";
    expect(await webhook(fake.charges[0].externalId)).toMatchObject({ processed: true, paymentId: pa.paymentId });
    expect(await status(A.orderId)).toBe("paid");                                         // o dinheiro entrou: pedido pago…
    expect(await sales(A.orderId)).toBe(0);                                                // …mas NADA baixado (não há estoque)
    const [ex] = await exceptions(A.orderId);
    expect(ex).toMatchObject({ kind: "paid_without_stock", status: "open", paymentId: pa.paymentId });
    expect((ex.detail as { items: { quantity: number; available: number }[] }).items).toEqual([expect.objectContaining({ quantity: UNIT, available: 0 })]);
    expect(await db.stockReservation.count({ where: { orderId: B.orderId, status: "active" } })).toBe(1);   // B intacto
    await invariants();
    // NÃO operável: nem preparação, nem expedição (serviço) — nem por SQL direto (trigger)
    await expect(changeOrderStatus(admin, A.orderId, "preparing")).rejects.toThrow(/sem estoque/);
    await expect(registerShipment(admin, A.orderId, { provider: "Transp", serviceName: "Envio" })).rejects.toThrow(/sem estoque/);
    await expect(db.$executeRaw`UPDATE orders SET status = 'preparing' WHERE id = ${A.orderId}::uuid`).rejects.toThrow(/expedição bloqueada/);
    // visível fora da auditoria: detalhe, filtro da lista, readiness e conta do cliente
    expect((await getOrder(admin, A.orderId)).paymentExceptions).toHaveLength(1);
    expect((await listOrders(admin, { pagamento: "excecao" })).items.map((x) => x.id)).toContain(A.orderId);
    expect((await runReadiness({ DATABASE_URL: "postgresql://x" })).checks.find((c) => c.id === "PAYMENT_EXCEPTIONS_OPEN")).toMatchObject({ status: "WARNING" });
    const conta = (await listCustomerOrderSummaries(A.customerId, 1)).items[0];
    expect(conta.headline.label).toBe("Pagamento recebido — em análise");
    expect(await db.auditLog.count({ where: { action: "order.paid.stock_unavailable", entityId: A.orderId } })).toBe(1);
    // webhook repetido: nada novo (uma exceção, zero baixa)
    await webhook(fake.charges[0].externalId);
    expect(await exceptions(A.orderId)).toHaveLength(1); expect(await sales(A.orderId)).toBe(0);
    // resolução de domínio: sem estoque, "alocar agora" recusa e NÃO altera nada; B desiste → alocar resolve
    await expect(allocateStockForException(admin, ex.id)).rejects.toThrow(StockStillMissingError);
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(0);
    await Pay.cancelOrderPayment(atendimento, B.orderId, "cliente B desistiu");
    await expect(allocateStockForException(estoque, ex.id)).rejects.toThrow(/orders.status/);
    expect(await allocateStockForException(admin, ex.id)).toMatchObject({ resolved: true });
    expect(await sales(A.orderId)).toBe(1);
    expect((await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } }))).toMatchObject({ status: "resolved", resolution: "stock_allocated" });
    await changeOrderStatus(admin, A.orderId, "preparing");                                // agora sim operável
    await invariants();
  });

  it("OBRIGATÓRIO 2: mesmo cenário com estoque ainda disponível → realoca atomicamente, pago normal, UMA baixa, sem exceção", async () => {
    await setAvailable(2 * UNIT);
    const A = await newOrder("a2"); fake.modes = ["exec_timeout"];
    const pa = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await expireReservationOf(A.orderId); await ageAttempt(pa.paymentId, paymentsConfig.creationReconcile.reservationHoldMaxMinutes + 1);
    expect(await expireReservations(new Date())).toBe(1);
    fake.charges[0].status = "approved";
    expect(await reconcilePaymentCreation(pa.paymentId, { trigger: "manual", actor: admin })).toMatchObject({ status: "created" });
    expect(await status(A.orderId)).toBe("paid");
    expect(await sales(A.orderId)).toBe(1);
    expect(await exceptions(A.orderId)).toHaveLength(0);
    expect(await db.auditLog.count({ where: { action: "order.paid.stock_reacquired", entityId: A.orderId } })).toBe(1);
    expect((await getOrder(admin, A.orderId)).latePaymentReacquiredStock).toBe(true);
    await invariants();
  });

  it("hold com TETO: dentro do prazo não expira; depois do teto expira; sem cobrança desconhecida expira normalmente", async () => {
    await setAvailable(3 * UNIT);
    const A = await newOrder("h1"); fake.modes = ["exec_timeout"];
    const pa = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    const N = await newOrder("h2");                                                         // sem cobrança
    await expireReservationOf(A.orderId); await expireReservationOf(N.orderId);
    await ageAttempt(pa.paymentId, paymentsConfig.creationReconcile.reservationHoldMaxMinutes - 5);
    expect(await expireReservations(new Date())).toBe(1);                                   // só N
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(1);
    await ageAttempt(pa.paymentId, paymentsConfig.creationReconcile.reservationHoldMaxMinutes + 1);
    expect(await expireReservations(new Date())).toBe(1);                                   // agora A
  });
});

describe("3/4 — Pix pago DEPOIS de a reserva expirar (sem UNKNOWN)", () => {
  const pixThenExpire = async (tag: string) => {
    const A = await newOrder(tag);
    const r = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(r).toMatchObject({ confirming: false, status: "pending" });                   // Pix gerado normalmente
    await expireReservationOf(A.orderId);
    expect(await expireReservations(new Date())).toBeGreaterThanOrEqual(1);                // sem hold: a cobrança é conhecida
    return { A, r };
  };
  it("OBRIGATÓRIO 3 (A): estoque ainda existe → realocado e baixado; pedido pago normal; e-mail/fluxo normais", async () => {
    await setAvailable(UNIT);
    const { A } = await pixThenExpire("pixa");
    fake.charges[0].status = "approved"; await webhook(fake.charges[0].externalId);
    expect(await status(A.orderId)).toBe("paid"); expect(await sales(A.orderId)).toBe(1); expect(await exceptions(A.orderId)).toHaveLength(0);
    expect((await getStock(ctx.productId)).available).toBe(0);
    await invariants();
  });
  it("OBRIGATÓRIO 4 (B): estoque vendido a outro cliente → pago SEM estoque, exceção aberta, sem negativo", async () => {
    await setAvailable(UNIT);
    const { A } = await pixThenExpire("pixb");
    await newOrder("pixb-outro");                                                           // a última unidade vai para outro
    fake.charges[0].status = "approved"; await webhook(fake.charges[0].externalId);
    expect(await status(A.orderId)).toBe("paid"); expect(await sales(A.orderId)).toBe(0);
    expect(await exceptions(A.orderId)).toEqual([expect.objectContaining({ kind: "paid_without_stock", status: "open" })]);
    await invariants();
  });
  it("C: pedido com 2 itens e estoque PARCIAL → baixa o que existe, exceção só do que falta; estorno total resolve e devolve", async () => {
    await setAvailable(UNIT);
    const { A, r } = await pixThenExpire("pixc");
    // 2º item do pedido: outro produto, com saldo (reserva criada como a do checkout, também vencida/liberada)
    const other = await db.product.findFirstOrThrow({ where: { sku: { not: "PIX-P39-OUT" }, kind: "simple", deletedAt: null } });
    await recordMovement(admin, { productId: other.id, type: "in_", quantity: 10 });
    await db.stockReservation.create({ data: { productId: other.id, quantity: 3, orderId: A.orderId, status: "released", expiresAt: ago(1) } });
    await newOrder("pixc-outro");                                                           // o 1º item acaba
    fake.charges[0].status = "approved"; await webhook(fake.charges[0].externalId);
    const [ex] = await exceptions(A.orderId);
    expect((ex.detail as { items: { sku: string }[] }).items.map((i) => i.sku)).toEqual(["PIX-P39-OUT"]);   // só o que falta
    expect((await getStock(other.id)).onHand).toBe((await db.inventoryMovement.aggregate({ where: { productId: other.id }, _sum: { quantity: true } }))._sum.quantity);
    expect(await db.inventoryMovement.count({ where: { productId: other.id, type: "sale" } })).toBe(1);        // o que existe foi baixado
    // resolução financeira válida: estorno TOTAL (decisão humana) → pedido estornado, exceção resolvida, item baixado devolvido
    await Pay.refundPayment(admin, r.paymentId);
    expect(await status(A.orderId)).toBe("refunded");
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect(await db.inventoryMovement.count({ where: { productId: other.id, type: "cancellation" } })).toBe(1);
    await invariants();
  });
  it("D: webhook duplicado / repetido / poll → UMA transição, UMA baixa, UMA exceção", async () => {
    await setAvailable(UNIT);
    const { A } = await pixThenExpire("pixd");
    fake.charges[0].status = "approved";
    await Promise.all([webhook(fake.charges[0].externalId), webhook(fake.charges[0].externalId), Pay.pollPendingPayments(0)]);
    await webhook(fake.charges[0].externalId);
    expect(await sales(A.orderId)).toBe(1);
    expect(await db.auditLog.count({ where: { action: "order.status.paid", entityId: A.orderId } })).toBe(1);
    expect(await exceptions(A.orderId)).toHaveLength(0);
    await invariants();
  });
  it("E / OBRIGATÓRIO 10: aprovação concorrendo com a expiração da reserva (10×) → sempre coerente, nunca erro, nunca dupla baixa", async () => {
    for (let i = 0; i < 10; i++) {
      await setAvailable(UNIT);
      const A = await newOrder(`race${i}`);
      await Pay.payOrder({ orderId: A.orderId, method: "pix" });
      await expireReservationOf(A.orderId);
      fake.charges.at(-1)!.status = "approved";
      await Promise.all([webhook(fake.charges.at(-1)!.externalId), expireReservations(new Date())]);
      expect(await status(A.orderId)).toBe("paid");
      expect(await sales(A.orderId)).toBe(1);                                              // estoque disponível: realocado ou consumido direto
      expect(await exceptions(A.orderId)).toHaveLength(0);
      await invariants();
    }
  }, LOOP_TIMEOUT);
});

describe("5 — pagamento aprovado em pedido CANCELADO", () => {
  it("OBRIGATÓRIO 5: cancelado → Pix antigo aprovado: continua cancelado, sem baixa, exceção visível; estorno resolve", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("canc");
    const r = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await Pay.cancelOrderPayment(atendimento, A.orderId, "cliente pediu");
    expect(await status(A.orderId)).toBe("cancelled");
    fake.charges[0].status = "approved";                                                   // o cliente pagou o Pix mesmo assim
    await webhook(fake.charges[0].externalId);
    expect(await status(A.orderId)).toBe("cancelled");                                     // não reabre
    expect(await sales(A.orderId)).toBe(0);                                                // não consome estoque
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).status).toBe("approved");   // dinheiro preservado
    const [ex] = await exceptions(A.orderId);
    expect(ex).toMatchObject({ kind: "paid_on_cancelled_order", status: "open" });
    expect((await listCustomerOrderSummaries(A.customerId, 1)).items[0].headline.label).toBe("Cancelado — pagamento recebido");
    expect(await openPaymentExceptionCount()).toBeGreaterThanOrEqual(1);
    await webhook(fake.charges[0].externalId);                                             // repetido: nada novo
    expect(await exceptions(A.orderId)).toHaveLength(1);
    await Pay.refundPayment(admin, r.paymentId);                                           // decisão financeira humana
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect(await status(A.orderId)).toBe("cancelled");
    await invariants();
  });
  it("aprovação concorrendo com o cancelamento: ou paga (cancelamento recusado) ou cancela (exceção) — nunca os dois nem nenhum", async () => {
    for (let i = 0; i < 5; i++) {
      await setAvailable(UNIT);
      const A = await newOrder(`cr${i}`);
      const r = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
      fake.charges.at(-1)!.status = "approved";
      const [c] = await Promise.allSettled([Pay.cancelOrderPayment(admin, A.orderId, "corrida"), webhook(fake.charges.at(-1)!.externalId)]);
      const st = await status(A.orderId); const ex = await exceptions(A.orderId);
      const p = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
      if (st === "paid") { expect(c.status).toBe("rejected"); expect(ex).toHaveLength(0); expect(await sales(A.orderId)).toBe(1); }
      else { expect(st).toBe("cancelled"); expect(p.status).toBe("approved"); expect(ex.map((e) => e.kind)).toEqual(["paid_on_cancelled_order"]); expect(await sales(A.orderId)).toBe(0); }
      await invariants();
    }
  }, LOOP_TIMEOUT);
  // revisão do PR #4: "decisão registrada" ENCERRAVA a exceção; agora é só CIÊNCIA — auditada, mas a pendência continua aberta
  it("ciência registrada exige permissão financeira e justificativa — e NÃO encerra a exceção (pedido segue cancelado)", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("man");
    await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await Pay.cancelOrderPayment(admin, A.orderId, "x");
    fake.charges[0].status = "approved"; await webhook(fake.charges[0].externalId);
    const [ex] = await exceptions(A.orderId);
    await expect(acknowledgeException(atendimento, ex.id, "devolvido no painel do MP")).rejects.toThrow(/refunds.execute/);
    await expect(acknowledgeException(admin, ex.id, "curto")).rejects.toThrow();
    expect(await acknowledgeException(admin, ex.id, "Valor devolvido no painel do Mercado Pago em 29/09")).toMatchObject({ acknowledged: true, stillOpen: true });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "open", resolution: null, resolvedBy: null });
    expect(await db.auditLog.count({ where: { action: "payment.exception.acknowledged.paid_on_cancelled_order", actorId: admin.id } })).toBeGreaterThanOrEqual(1);
    expect(await status(A.orderId)).toBe("cancelled");
  });
});

describe("6–9 — recusa, nova tentativa legítima e UNKNOWN", () => {
  it("OBRIGATÓRIO 6: cartão recusado → NOVA tentativa (nova chave) → aprovada; o pedido nunca foi cancelado", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("card");
    fake.statusOnCreate = "rejected";
    const t1 = await Pay.payOrder({ orderId: A.orderId, method: "credit_card", cardToken: "tok_recusado" });
    expect(t1.status).toBe("rejected"); expect(await status(A.orderId)).toBe("awaiting_payment");
    fake.statusOnCreate = "approved";
    const t2 = await Pay.payOrder({ orderId: A.orderId, method: "credit_card", cardToken: "tok_corrigido" });
    expect(t2.paymentId).not.toBe(t1.paymentId);
    expect(fake.charges.map((c) => c.key)).toEqual([`pay-${t1.paymentId}`, `pay-${t2.paymentId}`]);
    expect(await status(A.orderId)).toBe("paid"); expect(await sales(A.orderId)).toBe(1);
    await invariants();
  });
  it("OBRIGATÓRIO 7: recusado → reserva expira → estoque vendido → nova tentativa REVALIDA e NÃO cobra; com estoque, realoca e cobra", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("card7");
    fake.statusOnCreate = "rejected";
    await Pay.payOrder({ orderId: A.orderId, method: "credit_card", cardToken: "tok_x" });
    await expireReservationOf(A.orderId); await expireReservations(new Date());
    const B = await newOrder("card7-b");
    const calls = fake.calls; const rows = await db.payment.count({ where: { orderId: A.orderId } });
    fake.statusOnCreate = "approved";
    await expect(Pay.payOrder({ orderId: A.orderId, method: "pix" })).rejects.toThrow(Pay.StockUnavailableForPaymentError);
    expect(fake.calls).toBe(calls);                                                        // o gateway NÃO foi chamado
    expect(await db.payment.count({ where: { orderId: A.orderId } })).toBe(rows);          // nenhuma tentativa criada
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(0);   // nada realocado pela metade
    await Pay.cancelOrderPayment(admin, B.orderId, "B desistiu");                           // o estoque volta
    const t = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(t.status).toBe("approved"); expect(await status(A.orderId)).toBe("paid"); expect(await sales(A.orderId)).toBe(1);
    expect(await db.auditLog.count({ where: { action: "order.stock.reacquired_for_payment", entityId: A.orderId } })).toBe(1);
    await invariants();
  });
  it("OBRIGATÓRIO 8: UNKNOWN → cliente tenta outro método (10× em paralelo) → nenhuma cobrança concorrente", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("unk8"); fake.modes = ["exec_timeout"];
    const t = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => Pay.payOrder({ orderId: A.orderId, method: i % 2 ? "boleto" : "credit_card", cardToken: "tok" })));
    expect(new Set(rs.map((x) => x.paymentId))).toEqual(new Set([t.paymentId]));          // a MESMA tentativa (Pix), nunca outra forma
    expect(fake.calls).toBe(1); expect(fake.chargedFor(A.orderNumber)).toHaveLength(1);    // nenhuma criação nova — só CONSULTA
    // a repetição do cliente aciona a conciliação (só consulta): converge para a cobrança que o gateway criou
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.paymentId } })).toMatchObject({ creationStatus: "created", method: "pix", externalId: fake.charges[0].externalId });
    expect(await db.payment.count({ where: { orderId: A.orderId } })).toBe(1);
  });
  // revisão do PR #4: "não encontrada na busca" deixou de ser evidência de falha (fica UNKNOWN — r37-review-blockers). A
  // falha DEFINITIVA que libera nova tentativa é a recusa do próprio POST (ou requisição que nem saiu)
  it("OBRIGATÓRIO 9: falha DEFINITIVA (requisição que nem saiu) → nova tentativa legítima, nova chave, estoque revalidado; UNKNOWN sem resultado NÃO libera", async () => {
    await setAvailable(UNIT);
    const U = await newOrder("unk9u"); fake.modes = ["lost_before"];
    const tu = await Pay.payOrder({ orderId: U.orderId, method: "pix" });
    expect(await reconcilePaymentCreation(tu.paymentId, { trigger: "manual", actor: admin, now: later(60 * 24) })).toMatchObject({ status: "unknown" });
    expect((await Pay.payOrder({ orderId: U.orderId, method: "boleto" })).paymentId).toBe(tu.paymentId);
    await setAvailable(UNIT);
    const A = await newOrder("unk9"); fake.modes = ["reject"];
    await expect(Pay.payOrder({ orderId: A.orderId, method: "pix" })).rejects.toThrow(Pay.PaymentUnavailableError);
    const t1 = { paymentId: (await db.payment.findFirstOrThrow({ where: { orderId: A.orderId } })).id };
    expect(await db.payment.findUniqueOrThrow({ where: { id: t1.paymentId } })).toMatchObject({ creationStatus: "failed", failureCode: "not_sent_refused" });
    const t2 = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(t2.paymentId).not.toBe(t1.paymentId);
    expect(fake.charges.map((c) => c.key)).toEqual([`pay-${t2.paymentId}`]);              // a 1ª nunca existiu no gateway
    expect(fake.chargedFor(A.orderNumber)).toHaveLength(1);
  });
  it("limite de tentativas por pedido (anti-abuso da realocação)", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("lim");
    fake.statusOnCreate = "rejected";
    for (let i = 0; i < paymentsConfig.creationReconcile.maxAttemptsPerOrder; i++) await Pay.payOrder({ orderId: A.orderId, method: "credit_card", cardToken: `tok_${i}` });
    const calls = fake.calls;
    await expect(Pay.payOrder({ orderId: A.orderId, method: "pix" })).rejects.toThrow(Pay.TooManyPaymentAttemptsError);
    expect(fake.calls).toBe(calls);
  });
});

describe("11 — conciliação APPROVED concorrendo com a compra da última unidade", () => {
  it("exatamente UM leva a unidade: ou A pago normal e B recusado, ou B reservado e A pago-sem-estoque (5×)", async () => {
    for (let i = 0; i < 5; i++) {
      await setAvailable(UNIT);
      const A = await newOrder(`rc${i}`); fake.modes = ["exec_timeout"];
      const pa = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
      await expireReservationOf(A.orderId); await ageAttempt(pa.paymentId, paymentsConfig.creationReconcile.reservationHoldMaxMinutes + 1);
      await expireReservations(new Date());
      fake.charges.at(-1)!.status = "approved";
      const cb = await buyer(`rcb${i}`);
      const [rec, buy] = await Promise.allSettled([reconcilePaymentCreation(pa.paymentId, { trigger: "manual", actor: admin }), orderFor(cb.id, cb.email, "awaiting_payment")]);
      expect(rec.status).toBe("fulfilled");
      const ex = await exceptions(A.orderId);
      expect(await status(A.orderId)).toBe("paid");
      if (buy.status === "fulfilled") { expect(ex.map((e) => e.kind)).toEqual(["paid_without_stock"]); expect(await sales(A.orderId)).toBe(0); }
      else { expect(String((buy.reason as Error).message)).toMatch(/sem estoque|não está (mais )?disponível/i);   // recusa de ESTOQUE (pré-checagem do carrinho ou reserva atômica)
         expect(ex).toHaveLength(0); expect(await sales(A.orderId)).toBe(1); }
      await invariants();
    }
  }, LOOP_TIMEOUT);
});
