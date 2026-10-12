/**
 * R-118 (O1 da Fase 1 do painel de impacto; docs/03-funcionalidades/PAINEL_IMPACTO_ACOES.md §3) — e-mails do estorno pelo botão
 * do PEDIDO (`refundOrder`) que conclui na hora (banco `_test`, serviços reais, gateway de TESTE). Hoje o cliente recebe
 * "reembolso iniciado", "reembolso concluído" e ainda "Pedido N estornado" — este último também no estorno PARCIAL.
 * O primeiro bloco REGISTRA o comportamento atual; os `it.fails` descrevem o desejado e passam enquanto o problema existir.
 * Quem corrigir o R-118: o registro passa a falhar e os `it.fails` também — troque-os por `it` e apague o registro.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { refundOrder } from "@/modules/orders/orders.service";
import type { PaymentGateway, ProviderRefund, RefundResult } from "@/modules/payments/ports/payment-gateway";

/** Gateway de teste: o estorno é executado e aprovado na hora (resposta completa, com o id do estorno). */
class InstantRefunds implements PaymentGateway {
  id = "teste"; seq = 910_000; done = new Map<string, ProviderRefund[]>();
  isConfigured() { return true; }
  async createPayment(): Promise<never> { throw new Error("não usado"); }
  async getPayment(externalId: string) { return { externalId, status: "approved" as const }; }
  async findPaymentsByReference() { return []; }
  async cancel() { /* nada */ }
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null }; }
  async refund(externalId: string, amountCents?: number): Promise<RefundResult> {
    const r: ProviderRefund = { providerRefundId: String(++this.seq), amountCents: amountCents!, status: "approved", createdAt: new Date() };
    this.done.set(externalId, [...(this.done.get(externalId) ?? []), r]);
    return { externalId, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: "approved" };
  }
  async listRefunds(externalId: string) { return (this.done.get(externalId) ?? []).map((x) => ({ ...x })); }
}

const EMAIL = "lia.r118@exemplo.com";
let cid = "";
/** E-mails ligados ao estorno que o cliente recebeu neste pedido (pedido estornado + reembolso iniciado/concluído). */
async function refundEmails(orderId: string) {
  const ids = [orderId, ...(await db.paymentRefund.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id)];
  return (await db.auditLog.findMany({ where: { entityId: { in: ids }, action: { in: ["email.sent.order_refunded", "email.sent.refund.requested", "email.sent.refund.completed"] } }, select: { action: true } }))
    .map((a) => a.action.replace("email.sent.", "")).sort();
}

beforeAll(async () => { await truncateAll(); await setupStore(); setGatewayForTests(new InstantRefunds()); cid = await customer(EMAIL); }, 120_000);
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-118 — registro do comportamento atual", () => {
  it("estorno PARCIAL pelo pedido, concluído na hora: 'reembolso iniciado', 'reembolso concluído' E 'Pedido N estornado'", async () => {
    const o = await orderFor(cid, EMAIL, "paid");
    expect((await refundOrder(admin, o.orderId, 500, `r118-p-${randomUUID()}`)).status).toBe("succeeded");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");     // parcial: o pedido segue pago
    expect(await refundEmails(o.orderId)).toEqual(["order_refunded", "refund.completed", "refund.requested"]);
  });
  it("estorno TOTAL pelo pedido, concluído na hora: duas confirmações de conclusão ('reembolso concluído' e 'Pedido N estornado')", async () => {
    const o = await orderFor(cid, EMAIL, "paid");
    expect((await refundOrder(admin, o.orderId, undefined, `r118-t-${randomUUID()}`)).status).toBe("succeeded");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("refunded");
    expect(await refundEmails(o.orderId)).toEqual(["order_refunded", "refund.completed", "refund.requested"]);
  });
});

describe("R-118 — comportamento desejado (falha hoje: it.fails)", () => {
  it.fails("estorno parcial não diz ao cliente que o PEDIDO foi estornado", async () => {
    const o = await orderFor(cid, EMAIL, "paid");
    await refundOrder(admin, o.orderId, 500, `r118-dp-${randomUUID()}`);
    expect(await refundEmails(o.orderId)).not.toContain("order_refunded");
  });
  it.fails("estorno total manda UMA confirmação de conclusão", async () => {
    const o = await orderFor(cid, EMAIL, "paid");
    await refundOrder(admin, o.orderId, undefined, `r118-dt-${randomUUID()}`);
    const sent = await refundEmails(o.orderId);
    expect(sent.filter((e) => e === "order_refunded" || e === "refund.completed")).toHaveLength(1);
  });
});
