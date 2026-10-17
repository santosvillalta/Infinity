/**
 * "Falar com o cliente" — parte 2: solicitação de pós-venda (cancelamento ou devolução), que cobre também a devolução e o estorno
 * dela. Banco `_test`, serviços reais, e-mail em memória. docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md §10.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import type { SessionUser } from "@/modules/auth/rbac";
import { createAfterSalesRequest, createAfterSalesRequestFromOrderLink, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { addOwnedOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as S from "@/modules/support/support.service";

const sent: EmailMessage[] = [];
let atendimento: SessionUser;
let n = 0;
const k = () => randomUUID();
const notices = (to: string) => sent.filter((m) => m.to === to && /Mensagem da equipe sobre/.test(m.subject));
const owned = (orderId: string) => parseOwnedOrders(addOwnedOrder("", orderId));

/** Pedido pago + solicitação de pós-venda. `account` = pedido feito com a conta (R-87); senão, com o acesso do link do pedido. */
async function request(type: "cancel" | "return", opts: { account: boolean } = { account: true }) {
  const email = `pv${++n}@exemplo.com`;
  const customerId = await customer(email);
  const state = type === "cancel" ? "paid" : "delivered";
  const o = await orderFor(customerId, email, state);
  if (!opts.account) await db.order.update({ where: { id: o.orderId }, data: { placedWithoutAccount: true } });
  resetAfterSalesLimiterForTests(customerId);
  const base = { type, reason: type === "cancel" ? "changed_mind" : "damaged" };
  const r = opts.account ? await createAfterSalesRequest(customerId, { orderNumber: String(o.orderNumber), ...base })
    : await createAfterSalesRequestFromOrderLink({ ownedOrderIds: owned(o.orderId), customerId: null }, o.orderId, base);
  return { requestId: r.id, orderId: o.orderId, orderNumber: String(o.orderNumber), email, customerId };
}
const send = (requestId: string, message: string) => S.sendStaffConversationMessage(atendimento, { kind: "after_sales", id: requestId }, { message, k: k() });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  atendimento = await staffUser("atendimento", "ana.atendente2@exemplo.com", "Ana Atendente");
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
}, 120_000);
beforeEach(() => { S.resetSupportLimitersForTests(atendimento.id); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("abrir a conversa pela solicitação de pós-venda", () => {
  it("cancelamento: caso da loja ligado ao pedido E à solicitação, assunto 'Cancelamento do pedido #N'; aviso SEM o texto, com o texto do cancelamento", async () => {
    const r = await request("cancel");
    const out = await send(r.requestId, "SEGREDO-PV-1: o estorno sai em quantos dias?");
    expect(out).toMatchObject({ created: true, notified: true });
    const c = await db.supportCase.findFirstOrThrow({ where: { origin: "staff", afterSalesRequestId: r.requestId } });
    expect(c).toMatchObject({ orderId: r.orderId, returnCaseId: null, quoteId: null, status: "waiting_customer", subject: `Cancelamento do pedido #${r.orderNumber}` });
    const [m, ...rest] = notices(r.email);
    expect(rest).toHaveLength(0);
    expect(m.subject).toBe(`Mensagem da equipe sobre a sua solicitação de cancelamento do pedido nº ${r.orderNumber}`);
    expect(m.text).toContain(`solicitação de cancelamento do pedido nº ${r.orderNumber}`);
    expect(m.text).toContain(`/minha-conta/suporte/${c.number}`);                       // pedido da conta → Atendimento da conta
    expect(`${m.subject}${m.text}${m.html}`).not.toContain("SEGREDO-PV-1");
  });

  it("devolução: texto da devolução; sem conta (R-87) o link é o 'Meus pedidos' com o número (código por e-mail)", async () => {
    const r = await request("return", { account: false });
    await send(r.requestId, "Pode enviar uma foto do defeito?");
    const [m] = notices(r.email);
    expect(m.subject).toBe(`Mensagem da equipe sobre a sua solicitação de devolução do pedido nº ${r.orderNumber}`);
    expect(m.text).toContain(`/meus-pedidos?numero=${r.orderNumber}`);
  });

  it("uma conversa por solicitação (também com dois atendentes ao mesmo tempo) e SEPARADA da conversa do pedido", async () => {
    const r = await request("cancel");
    await Promise.all([send(r.requestId, "Primeira."), send(r.requestId, "Segunda, ao mesmo tempo.")]);
    expect(await db.supportCase.count({ where: { origin: "staff", afterSalesRequestId: r.requestId } })).toBe(1);
    await S.sendStaffConversationMessage(atendimento, { kind: "order", id: r.orderId }, { message: "Sobre o pedido em si.", k: k() });
    const casos = await db.supportCase.findMany({ where: { origin: "staff", orderId: r.orderId }, select: { afterSalesRequestId: true } });
    expect(casos).toHaveLength(2);
    expect(casos.filter((c) => c.afterSalesRequestId === null)).toHaveLength(1);
    const painelPedido = await S.getStaffConversation(atendimento, { kind: "order", id: r.orderId });
    expect(painelPedido.messages.map((x) => x.body)).toEqual(["Sobre o pedido em si."]);   // nada da solicitação no pedido
  });

  it("painel: vínculo, destino (C1) e a conversa só desta solicitação; nada muda na solicitação", async () => {
    const r = await request("return");
    const antes = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.requestId }, select: { status: true, version: true } });
    await send(r.requestId, "Mensagem só desta solicitação.");
    const v = await S.getStaffConversation(atendimento, { kind: "after_sales", id: r.requestId });
    expect(v.label).toBe(`Devolução do pedido #${r.orderNumber}`);
    expect(v.recipient).toBe(r.email);
    expect(v.messages.map((x) => x.body)).toEqual(["Mensagem só desta solicitação."]);
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.requestId }, select: { status: true, version: true } })).toEqual(antes);
  });

  it("solicitação inexistente → não encontrada; sem support.reply → recusado", async () => {
    await expect(send(randomUUID(), "x")).rejects.toThrow(/não encontrad/i);
    const r = await request("cancel");
    const leitor = await staffUser("financeiro", `fin${++n}@exemplo.com`, "Leitor");
    await expect(S.sendStaffConversationMessage(leitor, { kind: "after_sales", id: r.requestId }, { message: "x", k: k() })).rejects.toThrow();
  });
});

describe("cliente: lê e responde pela página do pedido (mesmo acesso), nunca a de outro pedido", () => {
  it("com o acesso do pedido: as conversas das solicitações dele; responder leva a conversa para 'precisa responder'", async () => {
    const r = await request("cancel", { account: false });
    await send(r.requestId, "Confirme os dados bancários? (só teste)");
    const access = { order: { ownedOrderIds: owned(r.orderId), customerId: null } };
    const lista = await S.afterSalesConversationsForCustomer(r.orderId, access);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ requestId: r.requestId, typeLabel: "cancelamento" });
    expect(lista[0].conv.messages.map((x) => x.authorLabel)).toEqual(["Equipe Infinity"]);
    const resp = await S.addEntityCustomerMessage({ kind: "after_sales", orderId: r.orderId, requestId: r.requestId }, access, { message: "Respondendo pela página do pedido.", clientKey: k() });
    expect(resp.duplicate).toBe(false);
    const c = await db.supportCase.findFirstOrThrow({ where: { origin: "staff", afterSalesRequestId: r.requestId } });
    expect(c.status).toBe("waiting_staff");
  });

  it("sem acesso, com o acesso de OUTRO pedido, ou com a solicitação de outro pedido → nada (não encontrado)", async () => {
    const a = await request("cancel", { account: false }); const b = await request("cancel", { account: false });
    await send(a.requestId, "Da loja para A."); await send(b.requestId, "Da loja para B.");
    expect(await S.afterSalesConversationsForCustomer(a.orderId, { order: { ownedOrderIds: [], customerId: null } })).toEqual([]);
    expect(await S.afterSalesConversationsForCustomer(a.orderId, { order: { ownedOrderIds: owned(b.orderId), customerId: null } })).toEqual([]);
    // acesso do pedido A + id da solicitação de B
    await expect(S.addEntityCustomerMessage({ kind: "after_sales", orderId: a.orderId, requestId: b.requestId }, { order: { ownedOrderIds: owned(a.orderId), customerId: null } },
      { message: "tentando a conversa de outro pedido", clientKey: k() })).rejects.toThrow(/não encontrad/i);
    expect(await db.supportMessage.count({ where: { body: "tentando a conversa de outro pedido" } })).toBe(0);
  });

  it("R-87: solicitação de pedido feito sem conta não aparece no Atendimento da conta do mesmo e-mail; a de pedido da conta aparece", async () => {
    const semConta = await request("cancel", { account: false });
    await send(semConta.requestId, "Sobre pedido sem conta.");
    await db.customer.update({ where: { id: semConta.customerId }, data: { emailVerifiedAt: new Date() } });
    const naConta = await S.listCustomerCases(semConta.customerId);
    expect(naConta.items.map((i) => i.subject)).not.toContain(`Cancelamento do pedido #${semConta.orderNumber}`);
    const comConta = await request("cancel");
    await db.customer.update({ where: { id: comConta.customerId }, data: { emailVerifiedAt: new Date() } });
    await send(comConta.requestId, "Sobre pedido da conta.");
    expect((await S.listCustomerCases(comConta.customerId)).items.map((i) => i.subject)).toContain(`Cancelamento do pedido #${comConta.orderNumber}`);
  });
});

describe("Atendimento: filtro 'Pós-venda' e vínculo", () => {
  it("a fila 'Iniciados pela loja' filtra a pós-venda; o vínculo leva à solicitação no painel", async () => {
    const r = await request("return");
    await send(r.requestId, "Da loja, na solicitação.");
    await S.sendStaffConversationMessage(atendimento, { kind: "order", id: r.orderId }, { message: "Da loja, no pedido.", k: k() });
    const pv = await db.supportCase.findFirstOrThrow({ where: { origin: "staff", afterSalesRequestId: r.requestId } });
    const ped = await db.supportCase.findFirstOrThrow({ where: { origin: "staff", orderId: r.orderId, afterSalesRequestId: null } });
    const nums = async (vinculo: string) => (await S.listSupportQueue(atendimento, { status: "todos", origem: "loja", vinculo })).items.map((i) => i.number);
    expect(await nums("pos-venda")).toContain(String(pv.number));
    expect(await nums("pos-venda")).not.toContain(String(ped.number));
    expect(await nums("pedidos")).not.toContain(String(pv.number));
    const item = (await S.listSupportQueue(atendimento, { status: "todos", origem: "loja", vinculo: "pos-venda" })).items.find((i) => i.number === String(pv.number))!;
    expect(item.link).toEqual({ label: `Devolução do pedido #${r.orderNumber}`, href: `/admin/pos-venda/${r.requestId}` });
    expect((await S.getSupportCaseForStaff(atendimento, String(pv.number))).link).toEqual({ label: `Devolução do pedido #${r.orderNumber}`, href: `/admin/pos-venda/${r.requestId}` });
  });
});
