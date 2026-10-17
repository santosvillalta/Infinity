/**
 * R-38 — revisão do Codex sobre 3f41054: IDENTIDADE financeira, conclusão recuperável e concorrência (banco `_test`, serviços
 * reais, "lado do Mercado Pago" programável — nada sai da máquina). Cada bloco reproduz um achado da revisão:
 *   1. cobrança ADICIONAL (mesma referência, outro id) antes/depois da resposta de criação, replay, duas adicionais;
 *   2. polling nunca aplica efeito financeiro só por orderId + status (B estornada × C aprovada);
 *   3. estorno preserva o pagamento SOLICITADO; ações por pedido atingem o pagamento que LIQUIDOU (as duas ordens cronológicas);
 *   4. evidência inconclusiva (id que some e reaparece; item ilegível na lista) mantém o valor reservado, sem novo POST;
 *   6. teto por identidade (nunca valor/data): mesmo id conta 1×; operações distintas somam; incerteza continua reservada;
 *   7. `succeeded` com efeitos pendentes é obrigação durável — job/webhook completam sem nova operação financeira;
 *   8. agregado sob lock (sem regressão de total → parcial) e colisão REAL de `provider_refund_id` no PostgreSQL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeMP, nextGatewayId, type Charge } from "./helpers/fake-mp";
import * as Pay from "@/modules/payments/payments.service";
import * as Exc from "@/modules/payments/payment-exceptions.service";
import { reconcilePendingRefunds, reconcileRefund, reconcileRefundsForPayment, refundSummary, requestRefund } from "@/modules/payments/refunds.service";
import { refundOrder } from "@/modules/orders/orders.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { GatewayCallError, type ProviderRefund, type RefundResult } from "@/modules/payments/ports/payment-gateway";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

// ------------------------------------------------------------------ "Mercado Pago" com cobranças E estornos
type RefundMode = "ok" | "exec_timeout" | "in_process" | "dup_id" | "panel_race";
type Stored = ProviderRefund & { key: string | null; hidden: boolean };
class MP extends FakeMP {
  refundModes: RefundMode[] = []; posts = 0; listFails: GatewayCallError | null = null;
  ledger = new Map<string, Stored[]>();
  private add(ext: string, cents: number, key: string | null, status: ProviderRefund["status"] = "approved") {
    const r: Stored = { providerRefundId: nextGatewayId(), amountCents: cents, status, createdAt: new Date(), key, hidden: false };
    this.ledger.set(ext, [...(this.ledger.get(ext) ?? []), r]);
    return r;
  }
  panel(ext: string, cents: number, status: ProviderRefund["status"] = "approved") { return this.add(ext, cents, null, status); }
  /** O gateway recusa estorno acima do saldo DELE (a barreira externa que nenhum lock local substitui). */
  private available(ext: string, paid: number) { return paid - this.moneyOut(ext); }
  paidOf = new Map<string, number>();
  override async refund(ext: string, amountCents?: number, key?: string): Promise<RefundResult> {
    this.posts += 1;
    const m = this.refundModes.shift() ?? "ok";
    if (m === "panel_race") this.panel(ext, 4_000);                                     // alguém estorna no painel DURANTE o nosso POST
    const again = (this.ledger.get(ext) ?? []).find((x) => key && x.key === key);
    if (!again && this.available(ext, this.paidOf.get(ext) ?? 10_000) < (amountCents ?? 0)) throw new GatewayCallError("unknown", "http_400", 400);
    const r = again ?? (m === "dup_id" ? { ...this.ledger.get(ext)![0], amountCents: amountCents!, status: "approved" as const } : this.add(ext, amountCents!, key ?? null, m === "in_process" ? "in_process" : "approved"));
    if (m === "dup_id") this.ledger.get(ext)!.push({ ...r, key: key ?? null });            // mesmo id do gateway devolvido 2× (colisão)
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    return { externalId: ext, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: r.status };
  }
  override async listRefunds(ext: string): Promise<ProviderRefund[]> {
    if (this.listFails) throw this.listFails;
    const seen = new Set<string>();
    return (this.ledger.get(ext) ?? []).filter((x) => !x.hidden && !seen.has(x.providerRefundId) && seen.add(x.providerRefundId)).map((x) => ({ providerRefundId: x.providerRefundId, amountCents: x.amountCents, status: x.status, createdAt: x.createdAt }));
  }
  moneyOut(ext: string) {
    const seen = new Set<string>();
    return (this.ledger.get(ext) ?? []).filter((x) => (x.status === "approved" || x.status === "in_process") && !seen.has(x.providerRefundId) && seen.add(x.providerRefundId)).reduce((a, x) => a + x.amountCents, 0);
  }
}

let fake: MP;
const k = () => randomUUID();
const ago = (min: number) => new Date(Date.now() - min * 60_000);
const later = (min: number) => new Date(Date.now() + min * 60_000);
const newOrder = async (tag: string) => { const email = `${tag}.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email); return { ...(await orderFor(id, email, "awaiting_payment")), customerId: id }; };
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
const reservationIds = async (orderId: string) => (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id);
const movements = async (orderId: string, type: "sale" | "cancellation") => db.inventoryMovement.count({ where: { type, referenceId: { in: await reservationIds(orderId) } } });
const exceptionsOf = (orderId: string) => db.paymentException.findMany({ where: { orderId }, orderBy: { openedAt: "asc" } });
/** Pedido de R$ 100 pago pelo fluxo real de cobrança (cobrança aprovada na criação → liquidação atômica). */
async function paidOrder(tag: string) {
  const o = await newOrder(tag);
  fake.statusOnCreate = "approved";
  const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  const p = await payment(r.paymentId);
  expect((await order(o.orderId))).toMatchObject({ status: "paid", settledPaymentId: p.id });
  fake.paidOf.set(p.externalId!, p.amountCents);
  return { ...o, paymentId: p.id, ext: p.externalId!, charge: fake.charges.find((c) => c.externalId === p.externalId)! };
}
/** Cobrança TARDIA aprovada de uma tentativa encerrada do mesmo pedido (vira exceção `order_already_paid`). */
async function additionalApproved(orderId: string, orderNumber: string, createdAt: Date) {
  const ext = nextGatewayId();
  const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, creationStatus: "failed", failureCode: "not_sent_refused",
    externalId: ext, attemptKey: `pay-${randomUUID()}`, externalReference: `INF-${orderNumber}-${randomUUID().slice(0, 8)}`, createdAt } });
  await Pay.applyPaymentStatus(p.id, "approved", { source: "webhook" });
  fake.paidOf.set(ext, 10_000);
  return { ...(await payment(p.id)), ext };
}
const refundBy = (orderId: string, amountCents?: number, paymentId?: string) =>
  requestRefund(admin, { orderId, reason: "adjustment", ...(paymentId ? { paymentId } : {}), ...(amountCents != null ? { amountCents } : {}), idempotencyKey: k() });
/** Isola a fila global do job (outros testes deixam linhas pendentes). */
const parkOthers = async (keepPaymentId: string) => {
  await db.paymentRefund.updateMany({ where: { paymentId: { not: keepPaymentId }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
  await db.paymentRefund.updateMany({ where: { paymentId: { not: keepPaymentId }, status: "succeeded", effectsAppliedAt: null }, data: { effectsAppliedAt: new Date() } });
};

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new MP(); Pay.setGatewayForTests(fake); });
afterAll(async () => { Pay.setGatewayForTests(null); vi.restoreAllMocks(); await truncateAll(); await db.$disconnect(); });

// ============================================================================================================== 1
describe("1 — cobrança ADICIONAL (mesma externalReference, outro externalId)", () => {
  it("DEPOIS da resposta de criação: a original fica intacta; a adicional vira exceção acionável; replay não duplica", async () => {
    const o = await paidOrder("adic-depois");
    const sales = await movements(o.orderId, "sale");
    const B = { externalId: nextGatewayId(), key: `outra-${k()}`, ref: o.charge.ref, amountCents: 10_000, method: "pix", status: "approved" as const };
    fake.charges.push(B);
    const w = await webhook(B.externalId);
    expect(w).toMatchObject({ accepted: true, reason: "cobrança adicional", paymentId: o.paymentId });
    for (let i = 0; i < 3; i++) await webhook(B.externalId);                                       // replay/eventos repetidos
    const ex = await exceptionsOf(o.orderId);
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ paymentId: o.paymentId, kind: "unmatched_provider_payment", status: "open", detail: expect.objectContaining({ externalId: B.externalId, reason: "attempt_has_other_charge" }) });
    expect(await payment(o.paymentId)).toMatchObject({ externalId: o.ext, status: "approved" });   // original preservada
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: o.paymentId });
    expect(await movements(o.orderId, "sale")).toBe(sales);
  });

  it("DUAS adicionais distintas = duas exceções; resolver uma (devolução verificada) não oculta a outra nem afeta o pedido legítimo", async () => {
    const o = await paidOrder("adic-duas");
    const sales = await movements(o.orderId, "sale");
    const mk = () => { const c: Charge = { externalId: nextGatewayId(), key: `x-${k()}`, ref: o.charge.ref, amountCents: 10_000, method: "pix", status: "approved" }; fake.charges.push(c); return c; };
    const B = mk(); const C = mk();
    await webhook(B.externalId); await webhook(C.externalId); await webhook(B.externalId);
    const ex = await exceptionsOf(o.orderId);
    expect(ex.map((e) => (e.detail as { externalId: string }).externalId).sort()).toEqual([B.externalId, C.externalId].sort());
    const exB = ex.find((e) => (e.detail as { externalId: string }).externalId === B.externalId)!;
    const exC = ex.find((e) => (e.detail as { externalId: string }).externalId === C.externalId)!;
    fake.panel(B.externalId, 10_000); B.status = "refunded";                                       // devolvida por inteiro no painel
    expect(await Exc.verifyExceptionAtGateway(admin, exB.id)).toMatchObject({ resolved: true, code: "refund_confirmed" });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: exB.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: exC.id } })).toMatchObject({ status: "open" });
    expect(await payment(o.paymentId)).toMatchObject({ externalId: o.ext, status: "approved" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: o.paymentId });
    expect(await movements(o.orderId, "sale")).toBe(sales);
    expect(await movements(o.orderId, "cancellation")).toBe(0);
  });

  it("ANTES da resposta de criação: a 1ª cobrança evidenciada fica com a tentativa, a outra vira exceção; nenhuma some; baixa 1×", async () => {
    const o = await newOrder("adic-antes");
    fake.modes = ["hang"]; fake.statusOnCreate = "approved";
    const pending = Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await vi.waitFor(() => expect(fake.hangs).toHaveLength(1));
    const A = fake.charges[0];
    const B = { externalId: nextGatewayId(), key: `x-${k()}`, ref: A.ref, amountCents: 10_000, method: "pix", status: "approved" as const };
    fake.charges.push(B);
    await webhook(B.externalId);                                                                   // a adicional chega antes da resposta
    fake.hangs[0]({ externalId: A.externalId, status: "approved", pixQrCode: "QR" });
    const r = await pending;
    await webhook(A.externalId); await webhook(B.externalId);
    const p = await payment(r.paymentId);
    const ex = await exceptionsOf(o.orderId);
    const charges = [p.externalId, ...ex.map((e) => (e.detail as { externalId: string }).externalId)].sort();
    expect(charges).toEqual([A.externalId, B.externalId].sort());                                  // as duas cobranças estão representadas
    expect(ex).toHaveLength(1);
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: r.paymentId });
    expect(await movements(o.orderId, "sale")).toBe(1);
  });
});

// ============================================================================================================== 2
describe("2 — polling e pagamento responsável", () => {
  it("B já estornada é selecionada pelo polling; C aprova e liquida; o polling retoma B: pedido, C e estoque corretos", async () => {
    const o = await newOrder("poll-bc");
    const B = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, externalId: nextGatewayId(), creationStatus: "created" } });
    await Pay.applyPaymentStatus(B.id, "refunded", { source: "webhook" });                       // chegou já estornada (nunca liquidou)
    await Pay.pollPendingPayments(0);
    expect(await order(o.orderId)).toMatchObject({ status: "awaiting_payment", settledPaymentId: null });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    const C = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, externalId: nextGatewayId(), creationStatus: "created" } });
    await Pay.applyPaymentStatus(C.id, "approved", { source: "webhook" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: C.id });
    const sales = await movements(o.orderId, "sale");
    expect(sales).toBe(1);
    // o passo do polling que tinha selecionado B ANTES de C liquidar retoma agora — com a identidade e sem ela (orderId + status)
    await Pay.reconcileOrderForPayment(o.orderId, "refunded", "poll", B.id);
    await Pay.reconcileOrderForPayment(o.orderId, "refunded", "poll");
    await Pay.pollPendingPayments(0);
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: C.id });
    expect(await payment(C.id)).toMatchObject({ status: "approved" });
    expect(await movements(o.orderId, "sale")).toBe(sales);
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "consumed" } })).toBeGreaterThan(0);
  });
});

// ============================================================================================================== 3
describe("3 — identidade do estorno (dois pagamentos, as duas ordens cronológicas)", () => {
  for (const when of ["ANTES", "DEPOIS"] as const) {
    it(`adicional criada ${when} da legítima: refundPayment(adicional) estorna a adicional; pedido segue quem o liquidou`, async () => {
      const o = await paidOrder(`ident-${when}`);
      const legitCreated = (await payment(o.paymentId)).createdAt;
      const add = await additionalApproved(o.orderId, String(o.orderNumber), new Date(legitCreated.getTime() + (when === "ANTES" ? -60_000 : 60_000)));
      expect(add.status).toBe("approved");
      const sales = await movements(o.orderId, "sale");
      // por PAGAMENTO: preserva o solicitado até gateway, ledger e conclusão
      const r1 = await Pay.refundPayment(admin, add.id, 1_000);
      expect(r1.status).toBe("succeeded");
      expect(await row(r1.refundId)).toMatchObject({ paymentId: add.id });
      expect(fake.moneyOut(add.ext)).toBe(1_000); expect(fake.moneyOut(o.ext)).toBe(0);
      expect(await payment(add.id)).toMatchObject({ status: "partially_refunded" });
      // por PEDIDO: o pagamento que LIQUIDOU (nunca o mais recente)
      const r2 = await refundBy(o.orderId, 2_000);
      expect(await row(r2.refundId)).toMatchObject({ paymentId: o.paymentId });
      expect(fake.moneyOut(o.ext)).toBe(2_000);
      expect((await refundSummary(o.orderId))!.paymentId).toBe(o.paymentId);
      // total da ADICIONAL: o pedido continua pago; nada de estoque
      await Pay.refundPayment(admin, add.id);
      expect(await payment(add.id)).toMatchObject({ status: "refunded" });
      expect(await order(o.orderId)).toMatchObject({ status: "paid" });
      expect(await movements(o.orderId, "cancellation")).toBe(0);
      expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
      // total do pedido (pela ação de pedido): atinge a legítima; pedido estornado; estoque volta 1×
      await refundOrder(admin, o.orderId);
      expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
      expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
      expect(await movements(o.orderId, "cancellation")).toBe(sales);
      expect(fake.moneyOut(o.ext)).toBe(10_000); expect(fake.moneyOut(add.ext)).toBe(10_000);
    });
  }

  it("CANCELAMENTO aprovado com dois pagamentos: o estorno atinge quem liquidou e conclui a solicitação", async () => {
    const o = await paidOrder("ident-cancel");
    const add = await additionalApproved(o.orderId, String(o.orderNumber), new Date(Date.now() + 60_000));
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    const out = await executeCancellation(admin, { requestId: req.id, idempotencyKey: k() }, SEM_REAUT);
    expect(out).toBeTruthy();
    const refunds = await db.paymentRefund.findMany({ where: { orderId: o.orderId } });
    expect(refunds.map((r) => r.paymentId)).toEqual([o.paymentId]);
    expect(await payment(add.id)).toMatchObject({ status: "approved" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "completed" });
  });

  it("legado SEM identidade gravada e dois aprovados: estorno pelo pedido é recusado (data não decide); pelo pagamento funciona", async () => {
    const o = await paidOrder("ident-legado");
    await db.order.update({ where: { id: o.orderId }, data: { settledPaymentId: null } });
    const other = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: 10_000, externalId: nextGatewayId(), creationStatus: "failed", createdAt: later(1) } });
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/mais de um pagamento aprovado/);
    expect(fake.posts).toBe(0);
    const r = await Pay.refundPayment(admin, o.paymentId, 1_000);
    expect(await row(r.refundId)).toMatchObject({ paymentId: o.paymentId });
    expect(await payment(other.id)).toMatchObject({ status: "approved" });
  });
});

// ============================================================================================================== 4
describe("4 — evidência inconclusiva nunca libera saldo nem reenvia POST", () => {
  it("estorno aceito (id conhecido) some da consulta e reaparece depois aprovado: reservado enquanto some; conclui ao reaparecer; 1 POST", async () => {
    const o = await paidOrder("inc-some");
    fake.refundModes = ["in_process"];
    const r = await refundBy(o.orderId, 4_000);
    expect(r.status).toBe("processing");
    const stored = fake.ledger.get(o.ext)![0];
    stored.hidden = true;
    for (const min of [31, 60 * 24 * 3]) {
      const x = await reconcileRefund(r.refundId, { trigger: "manual", actor: admin, now: later(min) });
      expect(x, `${min} min`).toMatchObject({ status: "processing", code: "not_listed_by_id" });
    }
    await expect(refundBy(o.orderId, 6_001)).rejects.toThrow(/máximo permitido/);               // os R$ 40 seguem reservados
    stored.hidden = false; stored.status = "approved";
    await db.paymentRefund.update({ where: { id: r.refundId }, data: { lastReconciledAt: null } });
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin })).toMatchObject({ status: "succeeded" });
    expect(fake.posts).toBe(1);
  });

  it("adapter REAL: item sem amount na lista ⇒ consulta inconclusiva: a linha continua reservada e nenhum estorno novo é criado", async () => {
    const o = await paidOrder("inc-amount");
    const items: unknown[] = [];
    const f = (async (url: string, init: RequestInit) => {
      if (init.method === "POST") throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
      if (url.endsWith("/refunds")) return new Response(JSON.stringify(items), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    Pay.setGatewayForTests(Object.assign(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80), { id: "teste" }));
    const ext = String(8_800_000_000 + Math.floor(Math.random() * 1e8));
    await db.payment.update({ where: { id: o.paymentId }, data: { externalId: ext } });
    const r = await refundBy(o.orderId, 4_000);                                                    // lista vazia (válida) → POST → timeout
    expect(r.status).toBe("unknown");
    items.push({ id: 71, amount: 40, status: "approved" }, { id: 72, status: "approved" });       // o 2º item não diz quanto devolveu
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin })).toMatchObject({ status: "unknown", code: "query_incomplete_list" });
    await expect(refundBy(o.orderId, 100)).rejects.toThrow(/Não foi possível confirmar/);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(1);
  });
});

// ============================================================================================================== 6
describe("6 — teto por identidade (local + externo, sem duplicar a MESMA operação)", () => {
  it("mesmo id local/externo de R$ 40 conta R$ 40 (máximo seguinte = R$ 60)", async () => {
    const o = await paidOrder("teto-mesmo");
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");
    await expect(refundBy(o.orderId, 6_001)).rejects.toThrow(/máximo permitido \(60,00\)/);
    expect((await refundBy(o.orderId, 6_000)).status).toBe("succeeded");
    expect(fake.moneyOut(o.ext)).toBe(10_000);
  });
  it("operações DISTINTAS de R$ 40 (sistema) + R$ 40 (painel) contam R$ 80", async () => {
    const o = await paidOrder("teto-distintas");
    await refundBy(o.orderId, 4_000);
    fake.panel(o.ext, 4_000);
    await expect(refundBy(o.orderId, 2_001)).rejects.toThrow(/máximo permitido \(20,00\)/);
    expect(fake.posts).toBe(1);
  });
  it("unknown local SEM id + estorno externo de mesmo valor: identidade incerta ⇒ os dois continuam reservados (nada deduplicado por valor)", async () => {
    const o = await paidOrder("teto-incerto");
    fake.refundModes = ["exec_timeout"];
    expect((await refundBy(o.orderId, 4_000)).status).toBe("unknown");
    await expect(refundBy(o.orderId, 2_001)).rejects.toThrow(/máximo permitido \(20,00\)/);
  });
  it("externo PENDENTE (em processamento no painel) continua reservado", async () => {
    const o = await paidOrder("teto-pendente");
    fake.panel(o.ext, 3_000, "in_process");
    await expect(refundBy(o.orderId, 7_001)).rejects.toThrow(/máximo permitido \(70,00\)/);
  });
  it("ação externa ENTRE a consulta e o POST: o lock local não impede — a barreira é o saldo do gateway; o resultado fica reservado", async () => {
    const o = await paidOrder("teto-corrida");
    fake.refundModes = ["panel_race"];                                                             // painel estorna R$ 40 durante o nosso POST
    const r = await refundBy(o.orderId, 10_000);
    expect(r.status).toBe("unknown");                                                              // 400 do gateway não prova nada
    expect(fake.moneyOut(o.ext)).toBe(4_000);                                                      // o gateway recusou o excedente
    await expect(refundBy(o.orderId, 1)).rejects.toThrow(/disponível/);                            // R$ 100 reservados + R$ 40 sem vínculo
  });
});

// ============================================================================================================== 7
describe("7 — conclusão recuperável (obrigação durável de efeitos)", () => {
  async function crashedAfterSucceeded(tag: string, cents: number) {
    const o = await paidOrder(tag);
    const id = randomUUID();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: cents, status: "succeeded", mode: "gateway", reason: "adjustment",
      idempotencyKey: `crash-${id}`, providerRefundId: nextGatewayId(), providerRefundIdSource: "post_response", completedAt: ago(5) } });           // commit de `succeeded`; o processo caiu antes dos efeitos
    await parkOthers(o.paymentId);
    return { ...o, refundId: id };
  }
  it("queda entre `succeeded` e os efeitos: o JOB completa pagamento, pedido e estoque — sem nova operação financeira; idempotente", async () => {
    const o = await crashedAfterSucceeded("rec-job", 10_000);
    const sales = await movements(o.orderId, "sale");
    expect(await payment(o.paymentId)).toMatchObject({ status: "approved" });
    const out = await reconcilePendingRefunds();
    expect(out.effectsRepaired).toBeGreaterThanOrEqual(1);
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect((await row(o.refundId)).effectsAppliedAt).not.toBeNull();
    await reconcilePendingRefunds(); await reconcileRefundsForPayment(o.paymentId);               // retry / webhook repetido
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "payment.refunded", entityId: o.paymentId } })).toBe(1);
    expect(fake.posts).toBe(0);
  });
  it("queda NO MEIO dos efeitos (pagamento já estornado, pedido não): o WEBHOOK do pagamento completa pedido e estoque", async () => {
    const o = await crashedAfterSucceeded("rec-meio", 10_000);
    const sales = await movements(o.orderId, "sale");
    await db.payment.update({ where: { id: o.paymentId }, data: { status: "refunded" } });
    await reconcileRefundsForPayment(o.paymentId);
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect((await row(o.refundId)).effectsAppliedAt).not.toBeNull();
  });
  it("parcial com efeitos pendentes: pagamento parcialmente estornado; pedido continua pago; estoque intacto", async () => {
    const o = await crashedAfterSucceeded("rec-parcial", 3_000);
    await reconcilePendingRefunds();
    expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
  });
  it("dentro da janela de graça o job não disputa com quem acabou de concluir; depois dela, completa", async () => {
    const o = await crashedAfterSucceeded("rec-graca", 2_000);
    await db.paymentRefund.update({ where: { id: o.refundId }, data: { completedAt: new Date() } });
    await reconcilePendingRefunds();
    expect((await row(o.refundId)).effectsAppliedAt).toBeNull();
    await reconcilePendingRefunds(later(5));
    expect((await row(o.refundId)).effectsAppliedAt).not.toBeNull();
  });
});

// ============================================================================================================== 8
describe("8 — concorrência e unicidade", () => {
  it("pagamento estornado por inteiro NÃO regride para parcial por um cálculo antigo", async () => {
    const o = await paidOrder("conc-regride");
    await refundBy(o.orderId, 5_000); await refundBy(o.orderId, 5_000);
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    await Pay.applyPaymentStatus(o.paymentId, "partially_refunded", { source: "refund" });     // efeito atrasado do 1º estorno
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
  });

  it("dois estornos DISTINTOS concluindo simultaneamente (5 rodadas): agregado recalculado sob lock ⇒ estornado por inteiro", async () => {
    for (let round = 0; round < 5; round++) {
      const o = await paidOrder(`conc-dois-${round}`);
      fake.refundModes = ["in_process", "in_process"];
      const a = await refundBy(o.orderId, 5_000); const b = await refundBy(o.orderId, 5_000);
      for (const x of fake.ledger.get(o.ext)!) x.status = "approved";
      await Promise.all([reconcileRefund(a.refundId, { trigger: "manual", actor: admin }), reconcileRefund(b.refundId, { trigger: "manual", actor: admin })]);
      expect(await payment(o.paymentId), `rodada ${round}`).toMatchObject({ status: "refunded" });
      expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
      expect(await db.auditLog.count({ where: { action: "payment.refunded", entityId: o.paymentId } })).toBe(2);
    }
  });

  it("colisão REAL de provider_refund_id no PostgreSQL: sem fallback em transação abortada; confirmação válida intacta; valor reservado; evidência", async () => {
    const o = await paidOrder("conc-colisao");
    const first = await refundBy(o.orderId, 3_000);
    const firstRow = await row(first.refundId);
    expect(firstRow).toMatchObject({ status: "succeeded" });
    fake.refundModes = ["dup_id"];                                                                  // o gateway devolve o MESMO id
    const second = await refundBy(o.orderId, 2_000);
    expect(second.status).toBe("unknown");
    expect(await row(second.refundId)).toMatchObject({ status: "unknown", providerRefundId: null, failureCode: "provider_id_conflict", reviewReason: "provider_id_conflict" });
    expect(await row(first.refundId)).toMatchObject({ status: "succeeded", providerRefundId: firstRow.providerRefundId });
    expect((await refundSummary(o.orderId))!).toMatchObject({ succeeded: 3_000, unknown: 2_000, availableCents: 5_000 });
    const ev = await db.auditLog.findFirstOrThrow({ where: { action: "refund.unknown", entityId: o.orderId, after: { path: ["refundId"], equals: second.refundId } } });
    expect(ev.after).toMatchObject({ code: "provider_id_conflict", conflictingProviderRefundId: firstRow.providerRefundId });
  });
});
