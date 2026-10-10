/**
 * R-37 — REVISÃO DO PR #4: os dois bloqueadores de domínio (banco `_test`, serviços reais, gateway falso programável).
 *  1. Ausência na busca NÃO prova que não houve cobrança: `unknown` nunca vira `failed` por prazo/busca vazia; a tentativa
 *     continua viva (nenhuma nova cobrança, nem com outra forma) até evidência; o prazo da RESERVA não encerra a tentativa.
 *  2. Decisão manual NÃO dispensa estoque nem devolução: "Registrar ciência" não encerra a exceção nem libera expedição
 *     (serviço E banco); resolução só verificável (estoque alocado/baixado · valor devolvido confirmado).
 * Estoque "= 1" = exatamente o saldo de UM pedido (1 pacote de 100 unidades).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeMP } from "./helpers/fake-mp";
import * as Pay from "@/modules/payments/payments.service";
import { nextCreationReconcileAt, reconcilePaymentCreation, reconcilePendingCreations, unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import * as Exc from "@/modules/payments/payment-exceptions.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { paymentsConfig } from "@config/payments";

const UNIT = 100;
const LOOP_TIMEOUT = 60_000;
let fake: FakeMP;
const later = (min: number) => new Date(Date.now() + min * 60_000);
const ago = (min: number) => new Date(Date.now() - min * 60_000);
async function setAvailable(n: number) {
  const { available } = await getStock(ctx.productId);
  if (available > n) await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: available - n, note: "teste R-37: saldo exato" });
  if (available < n) await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: n - available, note: "teste R-37: saldo exato" });
  expect((await getStock(ctx.productId)).available).toBe(n);
}
const newOrder = async (tag: string) => { const email = `${tag}.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email); return { ...(await orderFor(id, email, "awaiting_payment")), customerId: id }; };
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
const status = async (orderId: string) => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status;
const reservationIds = async (orderId: string) => (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id);
const sales = async (orderId: string) => db.inventoryMovement.count({ where: { type: "sale", referenceId: { in: await reservationIds(orderId) } } });
const ship = (orderId: string) => registerShipment(admin, orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `TESTE${orderId.slice(0, 6)}BR`, markShipped: true });
/** Cenário "pago SEM estoque": Pix gerado, reserva vence e é liberada, outro cliente leva a última unidade, o Pix é pago. */
async function paidWithoutStock(tag: string) {
  await setAvailable(UNIT);
  const A = await newOrder(tag);
  const r = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
  await db.stockReservation.updateMany({ where: { orderId: A.orderId, status: "active" }, data: { expiresAt: ago(1) } });
  expect(await expireReservations(new Date())).toBeGreaterThanOrEqual(1);
  await newOrder(`${tag}-outro`);
  const charge = fake.charges.find((c) => c.key === `pay-${r.paymentId}`)!;
  charge.status = "approved"; await webhook(charge.externalId);
  const [ex] = await db.paymentException.findMany({ where: { orderId: A.orderId } });
  expect(ex).toMatchObject({ kind: "paid_without_stock", status: "open" });
  expect(await status(A.orderId)).toBe("paid");
  return { A, r, ex, charge };
}
async function invariants() {
  const s = await getStock(ctx.productId);
  expect(s.onHand).toBeGreaterThanOrEqual(0); expect(s.available).toBeGreaterThanOrEqual(0);
  const dup = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT reference_id FROM inventory_movements WHERE type = 'sale' GROUP BY reference_id HAVING count(*) > 1) x`;
  expect(dup[0].n).toBe(0);
  // nenhum pedido em preparação/envio com exceção de estoque não resolvida por alocação/estorno
  const bad = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM orders o JOIN payment_exceptions e ON e.order_id = o.id
    WHERE e.kind = 'paid_without_stock' AND o.status IN ('preparing','shipped','delivered') AND (e.status = 'open' OR e.resolution NOT IN ('stock_allocated','refunded'))`;
  expect(bad[0].n).toBe(0);
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new FakeMP(); Pay.setGatewayForTests(fake); });
afterAll(async () => { Pay.setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("BLOQUEADOR 1 — ausência na busca não prova que não houve cobrança", () => {
  it("busca vazia por 10 min, 1 dia e 30 dias: continua UNKNOWN; nova tentativa e troca de forma de pagamento seguem bloqueadas", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("vazia"); fake.modes = ["lost_before"];                  // o gateway NÃO mostra nada na busca
    const t = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    for (const min of [11, 60 * 24, 60 * 24 * 30]) {
      const r = await reconcilePaymentCreation(t.paymentId, { trigger: "manual", actor: admin, now: later(min) });
      expect(r).toMatchObject({ status: "unknown", code: "not_found_yet" });
      expect(await db.payment.findUniqueOrThrow({ where: { id: t.paymentId } })).toMatchObject({ creationStatus: "unknown", externalId: null });
    }
    const again = await Promise.all([
      Pay.payOrder({ orderId: A.orderId, method: "pix" }), Pay.payOrder({ orderId: A.orderId, method: "boleto" }),
      Pay.payOrder({ orderId: A.orderId, method: "credit_card", cardToken: "tok_outro" }),
    ]);
    expect(new Set(again.map((x) => x.paymentId))).toEqual(new Set([t.paymentId]));
    expect(again.every((x) => x.confirming)).toBe(true);
    expect(fake.calls).toBe(1);                                                         // nenhuma cobrança nova foi pedida
    expect(await db.payment.count({ where: { orderId: A.orderId } })).toBe(1);
    expect(await unconfirmedPaymentCount()).toBeGreaterThanOrEqual(1);                 // visível para revisão
  });

  it("o job nunca encerra a tentativa sozinho: depois do limite de backoff continua consultando (intervalo longo) e visível", () => {
    const now = new Date();
    const last = nextCreationReconcileAt(now, paymentsConfig.creationReconcile.maxAutoAttempts + 5);
    expect(last).not.toBeNull();
    expect(last!.getTime() - now.getTime()).toBe(paymentsConfig.creationReconcile.reviewBackoffMinutes * 60_000);
  });

  it("job com busca vazia por muito tempo: nada vira failed; quando a cobrança aparece (atraso da busca) converge SEM cobrança nova", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("atraso"); fake.modes = ["exec_timeout"];
    const t = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    const charge = fake.charges[0];
    const hidden = { ...charge }; fake.charges.length = 0;                             // a busca ainda não indexou a cobrança
    await db.payment.updateMany({ where: { id: { not: t.paymentId }, creationStatus: { in: ["requesting", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
    for (const min of [5, 30, 120, 60 * 24]) {
      await db.payment.update({ where: { id: t.paymentId }, data: { nextReconcileAt: ago(1), lastReconciledAt: null } });
      await reconcilePendingCreations(later(min));
      expect((await db.payment.findUniqueOrThrow({ where: { id: t.paymentId } })).creationStatus).toBe("unknown");
    }
    fake.charges.push({ ...hidden, status: "approved" });                              // aparece — e já foi paga
    await db.payment.update({ where: { id: t.paymentId }, data: { lastReconciledAt: null } });   // (o laço simulou consultas no futuro)
    expect(await reconcilePaymentCreation(t.paymentId, { trigger: "manual", actor: admin })).toMatchObject({ status: "created" });
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.paymentId } })).toMatchObject({ creationStatus: "created", status: "approved", externalId: charge.externalId });
    expect(await status(A.orderId)).toBe("paid");
    expect(fake.calls).toBe(1); expect(fake.chargedFor(A.orderNumber)).toHaveLength(1);
    await invariants();
  });

  it("reserva vence (teto do hold) durante UNKNOWN: o estoque é liberado, mas a TENTATIVA continua viva — nenhuma nova cobrança", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("hold"); fake.modes = ["exec_timeout"];
    const t = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await db.stockReservation.updateMany({ where: { orderId: A.orderId, status: "active" }, data: { expiresAt: ago(1) } });
    await db.payment.update({ where: { id: t.paymentId }, data: { createdAt: ago(paymentsConfig.creationReconcile.reservationHoldMaxMinutes + 1) } });
    expect(await expireReservations(new Date())).toBeGreaterThanOrEqual(1);
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(0);
    const again = await Pay.payOrder({ orderId: A.orderId, method: "boleto" });
    expect(again.paymentId).toBe(t.paymentId);
    expect(fake.calls).toBe(1);
  });

  it("falha REALMENTE definitiva (requisição que nem saiu): nova tentativa com NOVA chave e estoque revalidado", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("def"); fake.modes = ["reject"];
    await expect(Pay.payOrder({ orderId: A.orderId, method: "pix" })).rejects.toThrow(Pay.PaymentUnavailableError);
    const [t1] = await db.payment.findMany({ where: { orderId: A.orderId } });
    expect(t1).toMatchObject({ creationStatus: "failed", failureCode: "not_sent_refused" });
    // a reserva venceu e a unidade foi vendida a outro: a nova tentativa revalida e NÃO cobra
    await db.stockReservation.updateMany({ where: { orderId: A.orderId, status: "active" }, data: { expiresAt: ago(1) } });
    await expireReservations(new Date());
    const B = await newOrder("def-outro");
    await expect(Pay.payOrder({ orderId: A.orderId, method: "pix" })).rejects.toThrow(Pay.StockUnavailableForPaymentError);
    expect(fake.calls).toBe(1);
    // estoque volta: nova tentativa legítima, nova chave, reserva realocada
    await db.stockReservation.updateMany({ where: { orderId: B.orderId, status: "active" }, data: { expiresAt: ago(1) } });
    await expireReservations(new Date());
    const t2 = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(t2.paymentId).not.toBe(t1.id);
    expect(fake.charges.map((c) => c.key)).toEqual([`pay-${t2.paymentId}`]);
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(1);
  });

  // verificação final do PR #4: nenhuma documentação INTEGRAL do MP pôde ser consultada que prove "4xx no POST /v1/payments ⇒
  // cobrança não criada" — o status HTTP sozinho não prova. Toda resposta HTTP da criação sem cobrança identificável = UNKNOWN.
  it("adapter do MP (matriz): QUALQUER resposta HTTP sem cobrança = desconhecido (com corpo de erro do MP, sem corpo, malformado, código desconhecido); só 'nem saiu' é definitivo", async () => {
    const input = { orderId: randomUUID(), orderNumber: "1", amountCents: 10_000, method: "pix" as const, description: "Pedido 1", idempotencyKey: "pay-x", externalReference: "INF-1-abc", payer: { name: "Ana", email: "a@exemplo.com" } };
    const mp = (res: () => Response) => new MercadoPagoGateway("APP_USR-teste", "segredo", (async () => res()) as unknown as typeof fetch, 80);
    const mpError = (status: number) => JSON.stringify({ message: "invalid parameter", error: "bad_request", status, cause: [{ code: 2067, description: "Invalid user identification number" }] });
    for (const s of [400, 401, 403, 404, 408, 409, 418, 422, 429, 500, 502, 503, 599]) {
      await expect(mp(() => new Response(mpError(s), { status: s })).createPayment(input)).rejects.toMatchObject({ outcome: "unknown", httpStatus: s });   // corpo de erro do MP
      await expect(mp(() => new Response(null, { status: s })).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" });                    // sem corpo
      await expect(mp(() => new Response("<html>gateway</html>", { status: s })).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" }); // malformado
    }
    for (const body of [null, "", "not json", JSON.stringify({ status: "pending" })])                                                                      // 2xx sem cobrança
      await expect(mp(() => new Response(body, { status: 201 })).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" });
    const neverSent = (code: string) => new MercadoPagoGateway("APP_USR-teste", "segredo", (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code } }); }) as unknown as typeof fetch, 80);
    for (const [code, out] of [["ECONNREFUSED", "not_sent_refused"], ["ENOTFOUND", "not_sent_dns"], ["UND_ERR_CONNECT_TIMEOUT", "not_sent_connect_timeout"]] as const)
      await expect(neverSent(code).createPayment(input)).rejects.toMatchObject({ outcome: "not_executed", code: out });
    for (const code of ["ECONNRESET", "UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT"]) await expect(neverSent(code).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" });
  });

  it("serviço + adapter REAL: 400 com corpo de erro do MP ⇒ UNKNOWN; nova tentativa (inclusive outra forma) bloqueada; 1 POST só", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("mp400");
    let posts = 0;
    const f = (async (url: string, init: RequestInit) => {
      if (init.method === "POST") { posts += 1; return new Response(JSON.stringify({ message: "bad request", status: 400, cause: [{ code: 4020, description: "invalid" }] }), { status: 400 }); }
      if (url.includes("/v1/payments/search")) return new Response(JSON.stringify({ results: [], paging: { total: 0 } }), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    Pay.setGatewayForTests(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80));
    const t = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(t.confirming).toBe(true);
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.paymentId } })).toMatchObject({ creationStatus: "unknown", failureCode: "http_400" });
    for (const method of ["pix", "boleto"] as const) expect((await Pay.payOrder({ orderId: A.orderId, method })).paymentId).toBe(t.paymentId);
    expect(await reconcilePaymentCreation(t.paymentId, { trigger: "manual", actor: admin, now: later(60 * 24) })).toMatchObject({ status: "unknown" });
    expect(posts).toBe(1);
    expect(await db.payment.count({ where: { orderId: A.orderId } })).toBe(1);
  });

  it("serviço + adapter REAL: conexão recusada (nem saiu) ⇒ FAILED ⇒ nova tentativa com NOVA chave, estoque revalidado, cobrança criada", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("mpref");
    const keys: string[] = [];
    let n = 0;
    const f = (async (_url: string, init: RequestInit) => {
      if (init.method !== "POST") return new Response("{}", { status: 404 });
      n += 1;
      if (n === 1) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      keys.push((init.headers as Record<string, string>)["X-Idempotency-Key"]);
      return new Response(JSON.stringify({ id: 700000001, status: "pending", transaction_amount: 100, point_of_interaction: { transaction_data: { qr_code: "000201OK" } } }), { status: 201 });
    }) as unknown as typeof fetch;
    Pay.setGatewayForTests(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80));
    await expect(Pay.payOrder({ orderId: A.orderId, method: "pix" })).rejects.toThrow(Pay.PaymentUnavailableError);
    const [t1] = await db.payment.findMany({ where: { orderId: A.orderId } });
    expect(t1).toMatchObject({ creationStatus: "failed", failureCode: "not_sent_refused" });
    await db.stockReservation.updateMany({ where: { orderId: A.orderId, status: "active" }, data: { expiresAt: ago(1) } });
    await expireReservations(new Date());                                                       // a reserva venceu nesse meio-tempo
    const t2 = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(t2.paymentId).not.toBe(t1.id);
    expect(keys).toEqual([`pay-${t2.paymentId}`]);
    expect(await db.payment.findUniqueOrThrow({ where: { id: t2.paymentId } })).toMatchObject({ creationStatus: "created", externalId: "700000001" });
    expect(await db.stockReservation.count({ where: { orderId: A.orderId, status: "active" } })).toBe(1);   // estoque revalidado/realocado
  });

  it("legado sem referência própria e não localizado: continua UNKNOWN visível (`legacy_not_found`), nunca liberado por prazo", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("leg");
    const p = await db.payment.create({ data: { orderId: A.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, creationStatus: "unknown", nextReconcileAt: new Date(), lastReconcileCode: "legacy_no_external_id", createdAt: ago(60 * 24 * 90) } });
    expect(await reconcilePaymentCreation(p.id, { trigger: "manual", actor: admin })).toMatchObject({ status: "unknown", code: "legacy_not_found" });
    expect((await Pay.payOrder({ orderId: A.orderId, method: "pix" })).paymentId).toBe(p.id);
    expect(fake.calls).toBe(0);
  });
});

describe("ordem de lock produto → reserva (deadlock reproduzido na suíte completa)", () => {
  it("liquidação (produto travado, depois a reserva) × expiração da MESMA reserva: nenhum deadlock, resultado coerente", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("lock");
    await db.stockReservation.updateMany({ where: { orderId: A.orderId, status: "active" }, data: { expiresAt: ago(1) } });
    const [res] = await db.stockReservation.findMany({ where: { orderId: A.orderId } });
    let expiring: Promise<number> | null = null;
    // imita `settleApprovedPayment`: pedido → produto travados; a expiração começa; só então pede a reserva
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${A.orderId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${res.productId}::uuid FOR UPDATE`;
      expiring = expireReservations(new Date());
      await new Promise((r) => setTimeout(r, 300));                                           // a expiração já está em curso
      await tx.$queryRaw`SELECT id FROM stock_reservations WHERE id = ${res.id}::uuid FOR UPDATE`;
      await tx.stockReservation.update({ where: { id: res.id }, data: { status: "consumed" } });
    }, { timeout: 20_000 });
    await expect(expiring!).resolves.toBeGreaterThanOrEqual(0);                               // sem erro de deadlock
    expect((await db.stockReservation.findUniqueOrThrow({ where: { id: res.id } })).status).toBe("consumed");   // a liquidação venceu
  });
});

describe("BLOQUEADOR 2 — decisão manual não dispensa estoque nem devolução", () => {
  it("'Registrar ciência' sem estoque: exceção CONTINUA aberta; preparar/enviar bloqueados no serviço E no banco (rotas alternativas)", async () => {
    const { A, ex } = await paidWithoutStock("ciencia");
    await expect(Exc.acknowledgeException(atendimento, ex.id, "cliente avisado por telefone")).rejects.toThrow(/refunds.execute/);
    await expect(Exc.acknowledgeException(admin, ex.id, "curto")).rejects.toThrow();
    expect(await Exc.acknowledgeException(admin, ex.id, "Cliente avisado; aguardando reposição")).toMatchObject({ acknowledged: true, stillOpen: true });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "open", resolution: null });
    expect(await db.auditLog.count({ where: { action: "payment.exception.acknowledged.paid_without_stock", entityId: A.orderId } })).toBe(1);
    await expect(changeOrderStatus(admin, A.orderId, "preparing")).rejects.toThrow(/sem estoque/);
    await expect(ship(A.orderId)).rejects.toThrow(/sem estoque/);
    // rotas alternativas direto no banco: mudança de status e encerramento "manual" da exceção
    await expect(db.order.update({ where: { id: A.orderId }, data: { status: "preparing" } })).rejects.toThrow(/expedição bloqueada/);
    await expect(db.paymentException.update({ where: { id: ex.id }, data: { status: "resolved", resolution: "manual", resolvedAt: new Date() } })).rejects.toThrow(/resolução verificável/);
    expect(await status(A.orderId)).toBe("paid"); expect(await sales(A.orderId)).toBe(0);
    await invariants();
  });

  it("reposição + 'Alocar estoque agora': baixa UMA vez, resolve por alocação e só então libera preparar/enviar", async () => {
    const { A, ex } = await paidWithoutStock("repoe");
    await expect(Exc.allocateStockForException(admin, ex.id)).rejects.toThrow(Exc.StockStillMissingError);   // sem saldo: nada muda
    expect(await sales(A.orderId)).toBe(0);
    await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: UNIT, note: "reposição (teste)" });
    expect(await Exc.allocateStockForException(admin, ex.id)).toMatchObject({ resolved: true });
    expect(await Exc.allocateStockForException(admin, ex.id)).toMatchObject({ resolved: false, already: true });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "stock_allocated" });
    expect(await sales(A.orderId)).toBe(1);
    await changeOrderStatus(admin, A.orderId, "preparing");
    await ship(A.orderId);
    expect(await status(A.orderId)).toBe("shipped");
    expect(await sales(A.orderId)).toBe(1);
    await invariants();
  });

  it("estorno PARCIAL não libera itens não alocados; estorno TOTAL resolve (e o pedido vira estornado, não enviado)", async () => {
    const { A, r, ex } = await paidWithoutStock("parcial");
    await Pay.refundPayment(admin, r.paymentId, 2_500);
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "open" });
    await expect(changeOrderStatus(admin, A.orderId, "preparing")).rejects.toThrow(/sem estoque/);
    await expect(db.order.update({ where: { id: A.orderId }, data: { status: "preparing" } })).rejects.toThrow(/expedição bloqueada/);
    await Pay.refundPayment(admin, r.paymentId);                                            // o restante
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect(await status(A.orderId)).toBe("refunded");
    await expect(changeOrderStatus(admin, A.orderId, "preparing")).rejects.toThrow();
    await invariants();
  });

  it("pedido CANCELADO + pagamento tardio: continua cancelado após ciência; não reabre nem expede (serviço e banco); só encerra com valor devolvido verificado", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("canc");
    const r = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await Pay.cancelOrderPayment(admin, A.orderId, "cliente desistiu");
    const charge = fake.charges[0]; charge.status = "approved"; await webhook(charge.externalId);
    const [ex] = await db.paymentException.findMany({ where: { orderId: A.orderId } });
    expect(ex).toMatchObject({ kind: "paid_on_cancelled_order", status: "open" });
    await Exc.acknowledgeException(admin, ex.id, "Cliente pediu devolução por Pix");
    expect(await status(A.orderId)).toBe("cancelled");
    await expect(changeOrderStatus(admin, A.orderId, "preparing")).rejects.toThrow();
    for (const s of ["awaiting_payment", "paid", "preparing"] as const)
      await expect(db.order.update({ where: { id: A.orderId }, data: { status: s } })).rejects.toThrow(/não pode ser reaberto/);
    // verificação no gateway: ainda recebido → continua aberta
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, providerStatus: "approved" });
    await expect(Exc.verifyExceptionAtGateway(atendimento, ex.id)).rejects.toThrow(/refunds.execute/);
    // devolvido no painel do MP → a consulta prova → pagamento estornado pelo fluxo normal, exceção resolvida, pedido cancelado
    fake.refundInPanel(charge.externalId, 4_000);                                         // parcial: continua "approved" no MP
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, providerStatus: "approved", code: "still_held" });
    fake.refundInPanel(charge.externalId, 6_000);                                         // o restante: total devolvido
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: true, providerStatus: "refunded", code: "refund_confirmed" });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).status).toBe("refunded");
    expect(await status(A.orderId)).toBe("cancelled");
  });

  it("cobrança DUPLICADA (order_already_paid) devolvida: resolve a exceção e NÃO estorna o pedido legítimo nem devolve o estoque dele", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("dup");
    fake.statusOnCreate = "approved";
    const legit = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    expect(await status(A.orderId)).toBe("paid");
    await Pay.refundPayment(admin, legit.paymentId, 1_000);                                // a legítima deixa de ser "viva"
    // tentativa antiga liberada pela REGRA ANTERIOR (failed por prazo) cuja cobrança aparece aprovada
    const old = await db.payment.create({ data: { orderId: A.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, creationStatus: "failed", failureCode: "not_found_at_provider",
      attemptKey: `pay-old-${randomUUID()}`, externalReference: `INF-${A.orderNumber}-old${randomUUID().slice(0, 8)}` } });
    fake.charges.push({ externalId: String(9_100_000_000 + Math.floor(Math.random() * 1e6)), key: old.attemptKey!, ref: old.externalReference!, amountCents: 10_000, method: "pix", status: "approved" });
    const dup = fake.charges.at(-1)!;
    await webhook(dup.externalId);
    const [ex] = await db.paymentException.findMany({ where: { orderId: A.orderId } });
    expect(ex).toMatchObject({ paymentId: old.id, kind: "unmatched_provider_payment", status: "open" });
    const salesBefore = await sales(A.orderId);
    dup.status = "refunded"; await webhook(dup.externalId);                                // devolvida no painel do MP
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect(await status(A.orderId)).toBe("paid");                                          // o pedido segue o pagamento legítimo
    expect(await db.inventoryMovement.count({ where: { type: "cancellation", referenceId: { in: await reservationIds(A.orderId) } } })).toBe(0);
    expect(await sales(A.orderId)).toBe(salesBefore);
  });

  it("concorrência: ciência + alocação + webhook repetido + conciliação + expedição (5×) nunca contornam o bloqueio nem duplicam baixa", async () => {
    for (let i = 0; i < 5; i++) {
      fake = new FakeMP(); Pay.setGatewayForTests(fake);
      const { A, ex, charge } = await paidWithoutStock(`corr${i}`);
      if (i % 2 === 0) await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: UNIT, note: "reposição (teste)" });
      await Promise.allSettled([
        Exc.acknowledgeException(admin, ex.id, "Operação ciente do caso (teste)"),
        Exc.allocateStockForException(admin, ex.id),
        webhook(charge.externalId), webhook(charge.externalId),
        Pay.pollPendingPayments(0),
        changeOrderStatus(admin, A.orderId, "preparing"),
        db.order.update({ where: { id: A.orderId }, data: { status: "preparing" } }),
      ]);
      const e = await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } });
      const st = await status(A.orderId);
      if (st === "preparing") { expect(e).toMatchObject({ status: "resolved", resolution: "stock_allocated" }); expect(await sales(A.orderId)).toBe(1); }
      else { expect(st).toBe("paid"); expect(await sales(A.orderId)).toBe(e.status === "resolved" ? 1 : 0); }
      if (i % 2 === 1) expect(e.status).toBe("open");                                    // sem reposição, nada resolve
      await invariants();
    }
  }, LOOP_TIMEOUT);
});

describe("cobrança ADICIONAL (order_already_paid): estorno nunca afeta o pagamento legítimo, o pedido nem o estoque dele", () => {
  /** Pedido pago pela tentativa legítima (estornada parcialmente → não "viva") + cobrança adicional de uma tentativa liberada pela regra antiga. */
  async function withAdditionalCharge(tag: string, additionalStatus: "approved" | "refunded" = "approved") {
    await setAvailable(UNIT);
    const A = await newOrder(tag);
    fake.statusOnCreate = "approved";
    const legit = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await Pay.refundPayment(admin, legit.paymentId, 1_000);
    const legitBefore = await db.payment.findUniqueOrThrow({ where: { id: legit.paymentId } });
    expect(legitBefore.status).toBe("partially_refunded");
    const old = await db.payment.create({ data: { orderId: A.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, creationStatus: "failed", failureCode: "not_found_at_provider",
      attemptKey: `pay-old-${randomUUID()}`, externalReference: `INF-${A.orderNumber}-old${randomUUID().slice(0, 8)}` } });
    const extId = String(9_200_000_000 + Math.floor(Math.random() * 1e7));
    fake.charges.push({ externalId: extId, key: old.attemptKey!, ref: old.externalReference!, amountCents: 10_000, method: "pix", status: additionalStatus });
    const salesBefore = await sales(A.orderId);
    return { A, legit, legitBefore, old, charge: fake.charges.at(-1)!, salesBefore };
  }
  async function legitUntouched(x: Awaited<ReturnType<typeof withAdditionalCharge>>) {
    expect(await db.payment.findUniqueOrThrow({ where: { id: x.legit.paymentId } })).toMatchObject({ status: x.legitBefore.status, externalId: x.legitBefore.externalId });
    expect(await status(x.A.orderId)).toBe("paid");
    expect(await db.inventoryMovement.count({ where: { type: "cancellation", referenceId: { in: await reservationIds(x.A.orderId) } } })).toBe(0);
    expect(await sales(x.A.orderId)).toBe(x.salesBefore);
  }

  it("estorno PARCIAL no painel: exceção continua aberta (parcial não quita); pagamento legítimo, pedido e estoque intactos", async () => {
    const x = await withAdditionalCharge("adic-parc");
    await webhook(x.charge.externalId);
    const [ex] = await db.paymentException.findMany({ where: { orderId: x.A.orderId } });
    expect(ex).toMatchObject({ paymentId: x.old.id, kind: "unmatched_provider_payment", status: "open" });
    fake.refundInPanel(x.charge.externalId, 5_000);
    await webhook(x.charge.externalId); await webhook(x.charge.externalId);                   // webhook duplicado
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "open" });
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, code: "still_held" });
    await legitUntouched(x);
  });

  it("estorno TOTAL no painel (webhook duplicado): exceção resolvida pela cobrança CERTA; pedido segue pago; estoque não devolvido", async () => {
    const x = await withAdditionalCharge("adic-total");
    await webhook(x.charge.externalId);
    const [ex] = await db.paymentException.findMany({ where: { orderId: x.A.orderId } });
    fake.refundInPanel(x.charge.externalId, 10_000);
    await Promise.all([webhook(x.charge.externalId), webhook(x.charge.externalId)]);
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect((await db.payment.findUniqueOrThrow({ where: { id: x.old.id } })).status).toBe("refunded");
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ already: true });
    await legitUntouched(x);
  });

  it("fora de ordem: a cobrança adicional chega JÁ estornada (nunca aprovada aqui) e depois um evento 'approved' atrasado — pedido e legítimo intactos", async () => {
    const x = await withAdditionalCharge("adic-ordem", "refunded");
    await webhook(x.charge.externalId);
    expect((await db.payment.findUniqueOrThrow({ where: { id: x.old.id } })).status).toBe("refunded");
    expect(await db.auditLog.count({ where: { action: "payment.refunded.without_settlement", entityId: x.old.id } })).toBe(1);
    await legitUntouched(x);
    x.charge.status = "approved";                                                              // evento antigo reprocessado
    await webhook(x.charge.externalId);
    expect((await db.payment.findUniqueOrThrow({ where: { id: x.old.id } })).status).toBe("refunded");   // nunca regride
    x.charge.status = "refunded"; await webhook(x.charge.externalId);                         // repetido
    expect(await db.paymentException.count({ where: { orderId: x.A.orderId } })).toBe(0);    // nada retido: nada a tratar
    await legitUntouched(x);
  });

  it("estorno do pagamento LEGÍTIMO por inteiro continua estornando o pedido e devolvendo o estoque (comportamento preservado)", async () => {
    await setAvailable(UNIT);
    const A = await newOrder("legit-total");
    fake.statusOnCreate = "approved";
    const legit = await Pay.payOrder({ orderId: A.orderId, method: "pix" });
    await Pay.refundPayment(admin, legit.paymentId);
    expect(await status(A.orderId)).toBe("refunded");
    expect(await db.inventoryMovement.count({ where: { type: "cancellation", referenceId: { in: await reservationIds(A.orderId) } } })).toBe(1);
  });

  it("verificação ambígua NÃO encerra: timeout do gateway, id divergente na resposta e estornos listados que não cobrem o valor", async () => {
    const x = await withAdditionalCharge("adic-ambig");
    await webhook(x.charge.externalId);
    const [ex] = await db.paymentException.findMany({ where: { orderId: x.A.orderId } });
    const realGet = fake.getPayment.bind(fake);
    fake.getPayment = async () => { throw new (await import("@/modules/payments/ports/payment-gateway")).GatewayCallError("unknown", "timeout"); };
    await expect(Exc.verifyExceptionAtGateway(admin, ex.id)).rejects.toMatchObject({ outcome: "unknown" });
    fake.getPayment = async (id: string) => ({ ...(await realGet(id)), externalId: "999" });
    x.charge.status = "refunded";
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, code: "provider_id_mismatch" });
    fake.getPayment = realGet;
    fake.providerRefunds.set(x.charge.externalId, [{ providerRefundId: "r1", amountCents: 3_000, status: "approved", createdAt: new Date() }]);
    expect(await Exc.verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, code: "refund_amount_unconfirmed" });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "open" });
    // R-38 (6ª revisão): a lista REAL da cobrança entra pelo caminho comum de evidência (por id): R$ 30 aprovados ⇒ a cobrança
    // fica PARCIALMENTE estornada (verdade parcial); a exceção continua aberta e nenhum efeito terminal é aplicado sem prova
    expect((await db.payment.findUniqueOrThrow({ where: { id: x.old.id } })).status).toBe("partially_refunded");
    expect(await db.providerRefundObservation.count({ where: { paymentId: x.old.id, providerRefundId: "r1", amountCents: 3_000, status: "approved" } })).toBe(1);
    expect((await db.$queryRaw<{ due: boolean }[]>`SELECT refund_effects_due_at IS NOT NULL AS due FROM payments WHERE id = ${x.old.id}::uuid`)[0].due).toBe(false);
    await legitUntouched(x);
  });
});

describe("ordem de lock com VÁRIOS produtos: dois pedidos com os mesmos 2 produtos, liquidações e expirações simultâneas", () => {
  it("5 rodadas: sem deadlock, sem baixa dupla, sem estoque negativo", async () => {
    const other = await db.product.findFirstOrThrow({ where: { id: { not: ctx.productId }, kind: "simple", deletedAt: null, allowBackorder: false } });
    for (let i = 0; i < 5; i++) {
      fake = new FakeMP(); Pay.setGatewayForTests(fake);
      await setAvailable(2 * UNIT);
      await recordMovement(admin, { productId: other.id, type: "in_", quantity: 10, note: "teste de lock" });
      const A = await newOrder(`mp-a${i}`); const B = await newOrder(`mp-b${i}`);
      for (const o of [A, B]) await db.stockReservation.create({ data: { productId: other.id, quantity: 2, orderId: o.orderId, expiresAt: ago(1) } });
      const ra = await Pay.payOrder({ orderId: A.orderId, method: "pix" }); const rb = await Pay.payOrder({ orderId: B.orderId, method: "pix" });
      await db.stockReservation.updateMany({ where: { orderId: { in: [A.orderId, B.orderId] }, status: "active" }, data: { expiresAt: ago(1) } });
      for (const c of fake.charges) c.status = "approved";
      const ca = fake.charges.find((c) => c.key === `pay-${ra.paymentId}`)!; const cb = fake.charges.find((c) => c.key === `pay-${rb.paymentId}`)!;
      const out = await Promise.allSettled([webhook(ca.externalId), webhook(cb.externalId), expireReservations(new Date()), expireReservations(new Date())]);
      const errors = out.filter((o) => o.status === "rejected").map((o) => String((o as PromiseRejectedResult).reason));
      expect(errors.filter((m) => /deadlock|40P01/.test(m))).toEqual([]);
      expect(errors).toEqual([]);
      for (const o of [A, B]) expect(await status(o.orderId)).toBe("paid");
      await invariants();
    }
  }, LOOP_TIMEOUT);
});
