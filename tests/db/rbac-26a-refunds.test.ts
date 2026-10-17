/**
 * Etapa 26A.0 — `refunds.execute` = admin + financeiro. Atendimento conversa/analisa/aprova/encaminha, mas NÃO
 * movimenta dinheiro: serviço, Server Action real (sessão simulada) e estorno legado falham; financeiro executa.
 * O caminho "pedido não pago" (sem dinheiro) segue sendo operação (orders.status).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, estoque, gatewayCalls, leitor as financeiro, orderFor, setupStore } from "./helpers/stage25";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { createAfterSalesRequest, changeAfterSalesStatus, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { cancelManualRefund, confirmManualRefund, requestRefund } from "@/modules/payments/refunds.service";
import { refundPayment, setGatewayForTests } from "@/modules/payments/payments.service";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

const session = vi.hoisted(() => ({ user: null as SessionUser | null, redirects: [] as string[] }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => session.user, auth: async () => null }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { session.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${to}` }); } }));

let cid = "";
const email = "cli26a-refund@exemplo.com";
async function approvedCancel(state: "paid" | "awaiting_payment") {
  const o = await orderFor(cid, email, state);
  resetAfterSalesLimiterForTests(cid);
  const req = await createAfterSalesRequest(cid, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
  const r = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } });
  await changeAfterSalesStatus(atendimento, { id: r.id, to: "approved", version: r.version }); // atendimento DECIDE
  return { orderId: o.orderId, requestId: r.id };
}
const moneyState = async (orderId: string) => ({
  order: (await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })).status,
  refunds: await db.paymentRefund.count({ where: { orderId } }), gateway: gatewayCalls.refund.length,
});

beforeAll(async () => { await truncateAll(); await setupStore(); cid = await customer(email); }, 180_000);
beforeEach(() => { session.user = null; session.redirects = []; });
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26A.0 — política de refunds.execute", () => {
  it("config: admin e financeiro têm; atendimento e estoque não", () => {
    expect(roles.admin).toContain("refunds.execute");
    expect(roles.financeiro).toContain("refunds.execute");
    expect(roles.atendimento).not.toContain("refunds.execute");
    expect(roles.estoque).not.toContain("refunds.execute");
    expect(roles.financeiro).not.toContain("orders.status");           // financeiro não ganhou operação junto
  });
  it("atendimento: serviço de estorno, confirmação manual, estorno legado e cancelamento PAGO falham — nada se move", async () => {
    const { orderId, requestId } = await approvedCancel("paid");
    const before = await moneyState(orderId);
    await expect(requestRefund(atendimento, { orderId, reason: "cancellation", afterSalesRequestId: requestId, idempotencyKey: randomUUID() })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(executeCancellation(atendimento, { requestId, idempotencyKey: randomUUID() }, SEM_REAUT)).rejects.toBeInstanceOf(ForbiddenError);
    const pay = await db.payment.findFirstOrThrow({ where: { orderId } });
    await expect(refundPayment(atendimento, pay.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(confirmManualRefund(atendimento, randomUUID())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(cancelManualRefund(atendimento, randomUUID())).rejects.toBeInstanceOf(ForbiddenError);
    expect(await moneyState(orderId)).toEqual(before);
  });
  it("Server Actions reais (sessão de atendimento): estorno e cancelamento pago voltam com erro de permissão; nada se move", async () => {
    const { orderId, requestId } = await approvedCancel("paid");
    const before = await moneyState(orderId);
    const A = await import("@/app/(admin)/admin/pos-venda/actions");
    session.user = atendimento;
    const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
    await expect(A.refundAction(fd({ requestId, orderId, reason: "cancellation", afterSalesRequestId: requestId, k: randomUUID(), amount: "1,00" }))).rejects.toThrow("NEXT_REDIRECT");
    await expect(A.executeCancellationAction(fd({ requestId, k: randomUUID() }))).rejects.toThrow("NEXT_REDIRECT");
    expect(session.redirects).toHaveLength(2);
    for (const to of session.redirects) expect(new URL(to, "http://x").searchParams.get("erro")).toBe("Permissão necessária: refunds.execute");
    expect(await moneyState(orderId)).toEqual(before);
  });
  it("financeiro executa o cancelamento pago (estorno total) decidido pelo atendimento; repetir não estorna de novo", async () => {
    const { orderId, requestId } = await approvedCancel("paid");
    const calls = gatewayCalls.refund.length;
    const k = randomUUID();
    const out = await executeCancellation(financeiro, { requestId, idempotencyKey: k }, SEM_REAUT);
    expect(out.kind).toBe("refund");
    expect(out.kind === "refund" && out.refund.status).toBe("succeeded");
    await executeCancellation(financeiro, { requestId, idempotencyKey: k }, SEM_REAUT);
    expect(gatewayCalls.refund.length).toBe(calls + 1);
    expect(await db.paymentRefund.count({ where: { orderId, status: "succeeded" } })).toBe(1);
  });
  it("pedido NÃO pago: cancelar é operação — atendimento executa; financeiro (sem orders.status) não", async () => {
    const a = await approvedCancel("awaiting_payment");
    await expect(executeCancellation(financeiro, { requestId: a.requestId, idempotencyKey: randomUUID() }, SEM_REAUT)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db.order.findUniqueOrThrow({ where: { id: a.orderId } })).status).toBe("awaiting_payment");
    expect((await executeCancellation(atendimento, { requestId: a.requestId, idempotencyKey: randomUUID() }, SEM_REAUT)).kind).toBe("cancelled");
  });
  it("estoque (nenhuma das duas) é barrado antes de ler a solicitação; admin continua podendo tudo", async () => {
    await expect(executeCancellation(estoque, { requestId: randomUUID(), idempotencyKey: randomUUID() }, SEM_REAUT)).rejects.toBeInstanceOf(ForbiddenError);
    const { requestId } = await approvedCancel("paid");
    expect((await executeCancellation(admin, { requestId, idempotencyKey: randomUUID() }, SEM_REAUT)).kind).toBe("refund");
  });
});
