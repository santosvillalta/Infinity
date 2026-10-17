/**
 * "Falar com o cliente" (parte 1: orçamento e pedido) — banco `_test`, serviços reais, e-mail em memória.
 * Ver docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import type { SessionUser } from "@/modules/auth/rbac";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Q from "@/modules/quotes/quotes.service";
import { addOwnedOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as S from "@/modules/support/support.service";

const sent: EmailMessage[] = [];
let atendimento: SessionUser; let leitor: SessionUser;   // equipe de verdade no banco (a mensagem guarda o autor)
let n = 0;
const k = () => randomUUID();
const notices = (to: string) => sent.filter((m) => m.to === to && /Mensagem da equipe sobre/.test(m.subject));
const owned = (orderId: string) => parseOwnedOrders(addOwnedOrder("", orderId));
const ADDR = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };

async function quote(email = `orc${++n}@exemplo.com`) {
  const r = await Q.requestQuote({ name: "Cliente Orçamento", email, phone: "11999994444", items: [{ offerId: ctx.off100, quantity: 2 }] });
  return { id: r.quoteId, number: r.quoteNumber, email };
}
async function accountOrder() {
  const email = `conta${++n}@exemplo.com`;
  const customerId = await customer(email);
  return { ...(await orderFor(customerId, email, "awaiting_payment")), email, customerId };
}
async function guestOrder() {
  const email = `visitante${++n}@exemplo.com`;
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
  const o = await placeOrder(t, null, { name: "Visitante", email, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
  const { customerId } = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { customerId: true } });
  return { ...o, email, customerId };
}
const send = (entity: S.ConversationEntity, message: string, now?: Date) => S.sendStaffConversationMessage(atendimento, entity, { message, k: k() }, now ? { now } : {});
const staffCase = (where: { quoteId?: string; orderId?: string }) => db.supportCase.findFirstOrThrow({ where: { origin: "staff", ...where } });
/** O último aviso da conversa ficou `hours` horas no passado (o relógio do teste anda sem esperar). */
async function ageLastNotice(caseId: string, hours: number) {
  const d = await db.notificationDelivery.findFirstOrThrow({ where: { entityType: "support_case", entityId: caseId, template: "staff_conversation" }, orderBy: { createdAt: "desc" } });
  await db.notificationDelivery.update({ where: { id: d.id }, data: { createdAt: new Date(d.createdAt.getTime() - hours * 3_600_000) } });
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  atendimento = await staffUser("atendimento", "ana.atendente@exemplo.com", "Ana Atendente");
  leitor = await staffUser("financeiro", "fabio.financeiro@exemplo.com", "Fábio Financeiro");
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
}, 120_000);
beforeEach(() => { env.QUOTE_PUBLIC_ACCESS = "open"; S.resetSupportLimitersForTests(atendimento.id); });
afterAll(async () => { setEmailSenderForTests(null); env.QUOTE_PUBLIC_ACCESS = "open"; await truncateAll(); await db.$disconnect(); });

describe("orçamento: abrir a conversa, aviso sem conteúdo, uma conversa por orçamento", () => {
  it("primeira mensagem: caso 'iniciado pela loja' ligado ao orçamento, aguardando o cliente; UM aviso para o e-mail do orçamento, SEM o texto, com o link da consulta (sem conta)", async () => {
    const q = await quote();
    const r = await send({ kind: "quote", id: q.id }, "SEGREDO-ORC-1: qual é o modelo exato do painel?");
    expect(r).toMatchObject({ created: true, duplicate: false, notified: true });
    const c = await staffCase({ quoteId: q.id });
    expect(c).toMatchObject({ origin: "staff", orderId: null, status: "waiting_customer", subject: `Orçamento #${q.number}` });
    const [m, ...rest] = notices(q.email);
    expect(rest).toHaveLength(0);
    expect(m.subject).toBe(`Mensagem da equipe sobre o seu orçamento nº ${q.number}`);
    expect(m.text).toContain(`/orcamento?numero=${q.number}`);
    expect(`${m.subject}${m.text}${m.html}`).not.toContain("SEGREDO-ORC-1");
  });

  it("reaproveita: a segunda mensagem vai para o MESMO caso e, em sequência (cliente não viu, < 12 h), não manda outro e-mail", async () => {
    const q = await quote();
    await send({ kind: "quote", id: q.id }, "Primeira pergunta da equipe.");
    const r = await send({ kind: "quote", id: q.id }, "Segunda pergunta da equipe.");
    expect(r).toMatchObject({ created: false, notified: false });
    expect(await db.supportCase.count({ where: { origin: "staff", quoteId: q.id } })).toBe(1);
    expect(await db.supportMessage.count({ where: { case: { quoteId: q.id }, authorType: "staff" } })).toBe(2);
    expect(notices(q.email)).toHaveLength(1);
  });

  it("dois atendentes ao mesmo tempo: um caso só, as duas mensagens, um aviso", async () => {
    const q = await quote();
    await Promise.all([send({ kind: "quote", id: q.id }, "Mensagem do atendente A."), send({ kind: "quote", id: q.id }, "Mensagem do atendente B.")]);
    expect(await db.supportCase.count({ where: { origin: "staff", quoteId: q.id } })).toBe(1);
    expect(await db.supportMessage.count({ where: { case: { quoteId: q.id }, authorType: "staff" } })).toBe(2);
    expect(notices(q.email)).toHaveLength(1);
  });

  it("clique duplo (mesma chave) → uma mensagem só", async () => {
    const q = await quote();
    const key = k();
    await S.sendStaffConversationMessage(atendimento, { kind: "quote", id: q.id }, { message: "Uma vez só.", k: key });
    expect(await S.sendStaffConversationMessage(atendimento, { kind: "quote", id: q.id }, { message: "Uma vez só.", k: key })).toMatchObject({ duplicate: true });
    expect(await db.supportMessage.count({ where: { case: { quoteId: q.id }, authorType: "staff" } })).toBe(1);
  });

  it("e-mail do orçamento trocado: o aviso vai para o e-mail ATUAL", async () => {
    const q = await quote();
    const novo = `novo${++n}@exemplo.com`;
    await db.quote.update({ where: { id: q.id }, data: { email: novo } });
    await send({ kind: "quote", id: q.id }, "Mensagem depois da troca do e-mail.");
    expect(notices(q.email)).toHaveLength(0);
    expect(notices(novo)).toHaveLength(1);
    expect((await S.getStaffConversation(atendimento, { kind: "quote", id: q.id })).recipient).toBe(novo);
  });
});

describe("limite de e-mails (§3)", () => {
  it("cliente não viu: 12 h depois do último aviso, a nova mensagem avisa de novo", async () => {
    const q = await quote();
    await send({ kind: "quote", id: q.id }, "Primeira.");
    const c = await staffCase({ quoteId: q.id });
    await ageLastNotice(c.id, 13);
    expect(await send({ kind: "quote", id: q.id }, "Segunda, 13 h depois.")).toMatchObject({ notified: true });
    expect(notices(q.email)).toHaveLength(2);
  });

  it("cliente respondeu: a próxima mensagem da equipe avisa na hora (a contagem recomeça)", async () => {
    const q = await quote();
    await send({ kind: "quote", id: q.id }, "Pergunta.");
    await S.addEntityCustomerMessage({ kind: "quote", quoteNumber: q.number }, { quote: { viewerEmail: q.email } }, { message: "Resposta do cliente.", clientKey: k() });
    expect(await send({ kind: "quote", id: q.id }, "Obrigado, mais uma coisa.")).toMatchObject({ notified: true });
    expect(notices(q.email)).toHaveLength(2);
  });

  it("cliente VIU e não respondeu: nem 13 h depois sai outro e-mail (leitura literal da regra)", async () => {
    const q = await quote();
    await send({ kind: "quote", id: q.id }, "Pergunta.");
    const c = await staffCase({ quoteId: q.id });
    await ageLastNotice(c.id, 13);
    expect(await S.getEntityConversationForCustomer({ kind: "quote", quoteNumber: q.number }, { quote: { viewerEmail: q.email } })).not.toBeNull();   // abriu = viu
    expect(await send({ kind: "quote", id: q.id }, "Mais uma.")).toMatchObject({ notified: false });
    expect(notices(q.email)).toHaveLength(1);
  });
});

describe("acesso do cliente ao orçamento: só com o código (SEC-01) ou a conta do e-mail", () => {
  it("sem prova, prova de OUTRO e-mail, ou consulta fechada → nada (leitura e resposta)", async () => {
    const q = await quote();
    await send({ kind: "quote", id: q.id }, "SEGREDO-ORC-2 só para o dono do e-mail.");
    for (const access of [{}, { viewerEmail: "outra.pessoa@exemplo.com" }, { customerEmail: "outra.pessoa@exemplo.com" }]) {
      expect(await S.getEntityConversationForCustomer({ kind: "quote", quoteNumber: q.number }, { quote: access }), JSON.stringify(access)).toBeNull();
      await expect(S.addEntityCustomerMessage({ kind: "quote", quoteNumber: q.number }, { quote: access }, { message: "invasão", clientKey: k() })).rejects.toThrow();
    }
    env.QUOTE_PUBLIC_ACCESS = "closed";
    expect(await S.getEntityConversationForCustomer({ kind: "quote", quoteNumber: q.number }, { quote: { viewerEmail: q.email } })).toBeNull();
    expect(await db.supportMessage.count({ where: { case: { quoteId: q.id }, authorType: "customer" } })).toBe(0);
  });

  it("com o código (sessão de consulta do e-mail): vê só mensagens públicas, a equipe como 'Equipe Infinity'; responde → o caso volta para a equipe", async () => {
    const q = await quote();
    await send({ kind: "quote", id: q.id }, "Pergunta pública da equipe.");
    const c = await staffCase({ quoteId: q.id });
    await S.addInternalNote(atendimento, { caseId: c.id, note: "NOTA-INTERNA-NAO-MOSTRAR", k: k() });
    const v = await S.getEntityConversationForCustomer({ kind: "quote", quoteNumber: q.number }, { quote: { viewerEmail: q.email } });
    expect(v?.messages.map((m) => m.body)).toEqual(["Pergunta pública da equipe."]);
    expect(v?.messages[0].authorLabel).toBe("Equipe Infinity");
    await S.addEntityCustomerMessage({ kind: "quote", quoteNumber: q.number }, { quote: { viewerEmail: q.email } }, { message: "O modelo é o P10.", clientKey: k() });
    expect(await db.supportCase.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "waiting_staff" });
    const staff = await S.getStaffConversation(atendimento, { kind: "quote", id: q.id });
    expect(staff.messages.map((m) => m.body)).toEqual(["Pergunta pública da equipe.", "O modelo é o P10."]);
  });

  it("nada na conversa altera o orçamento (R-102)", async () => {
    const q = await quote();
    const before = await db.quote.findUniqueOrThrow({ where: { id: q.id }, select: { status: true, totalCents: true, shippingCents: true, discountCents: true, updatedAt: true } });
    await send({ kind: "quote", id: q.id }, "Pergunta.");
    await S.addEntityCustomerMessage({ kind: "quote", quoteNumber: q.number }, { quote: { viewerEmail: q.email } }, { message: "Resposta com valor R$ 1,00 e 'aceito'.", clientKey: k() });
    expect(await db.quote.findUniqueOrThrow({ where: { id: q.id }, select: { status: true, totalCents: true, shippingCents: true, discountCents: true, updatedAt: true } })).toEqual(before);
  });
});

describe("pedido: link certo, acesso pelo código (R-71) ou pela conta dona, R-87", () => {
  it("pedido DA conta: aviso com o link do Atendimento da conta; a conversa aparece na conta e o cliente responde por lá", async () => {
    const o = await accountOrder();
    await send({ kind: "order", id: o.orderId }, "SEGREDO-PED-1: o número da casa está certo?");
    const c = await staffCase({ orderId: o.orderId });
    expect(c).toMatchObject({ subject: `Pedido #${o.orderNumber}`, customerId: o.customerId });
    const [m] = notices(o.email);
    expect(m.subject).toBe(`Mensagem da equipe sobre o seu pedido nº ${o.orderNumber}`);
    expect(m.text).toContain(`/minha-conta/suporte/${c.number}`);
    expect(`${m.text}${m.html}`).not.toContain("SEGREDO-PED-1");
    expect((await S.listCustomerCases(o.customerId)).items.map((i) => i.number)).toContain(String(c.number));
    expect(await S.addCustomerMessage(o.customerId, { caseNumber: String(c.number), message: "Está certo, sim.", clientKey: k() })).toMatchObject({ duplicate: false });
    expect(await db.supportCase.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "waiting_staff" });
  });

  it("pedido feito SEM conta: aviso com o link de 'Meus pedidos' (código); a conversa NÃO aparece em conta nenhuma, nem depois de o e-mail virar conta (R-87)", async () => {
    const o = await guestOrder();
    await send({ kind: "order", id: o.orderId }, "Pergunta sobre o pedido sem conta.");
    const c = await staffCase({ orderId: o.orderId });
    expect(notices(o.email)[0].text).toContain(`/meus-pedidos?numero=${o.orderNumber}`);
    await db.customer.update({ where: { id: o.customerId }, data: { emailVerifiedAt: new Date(), isGuest: false } });   // o e-mail virou conta
    expect((await S.listCustomerCases(o.customerId)).items.map((i) => i.number)).not.toContain(String(c.number));
    expect(await S.getCustomerCase(o.customerId, String(c.number))).toBeNull();
    await expect(S.addCustomerMessage(o.customerId, { caseNumber: String(c.number), message: "pela conta", clientKey: k() })).rejects.toThrow();
    expect(await S.customerUnreadCount(o.customerId)).toBe(0);
  });

  it("página do pedido: sem cookie, cookie de OUTRO pedido ou conta de outra pessoa → nada; com o cookie do pedido → lê e responde", async () => {
    const o = await guestOrder(); const other = await guestOrder(); const stranger = await accountOrder();
    await send({ kind: "order", id: o.orderId }, "SEGREDO-PED-2 para quem tem o código.");
    for (const access of [{}, { ownedOrderIds: owned(other.orderId) }, { customerId: stranger.customerId }]) {
      expect(await S.getEntityConversationForCustomer({ kind: "order", orderId: o.orderId }, { order: access })).toBeNull();
      await expect(S.addEntityCustomerMessage({ kind: "order", orderId: o.orderId }, { order: access }, { message: "invasão", clientKey: k() })).rejects.toThrow();
    }
    const v = await S.getEntityConversationForCustomer({ kind: "order", orderId: o.orderId }, { order: { ownedOrderIds: owned(o.orderId) } });
    expect(v?.messages.map((m) => m.body)).toEqual(["SEGREDO-PED-2 para quem tem o código."]);
    await S.addEntityCustomerMessage({ kind: "order", orderId: o.orderId }, { order: { ownedOrderIds: owned(o.orderId) } }, { message: "Recebi, obrigado.", clientKey: k() });
    expect(await db.supportMessage.count({ where: { case: { orderId: o.orderId, origin: "staff" }, authorType: "customer" } })).toBe(1);
  });

  it("a conversa do pedido é só dele: o bloco de um pedido nunca mostra a de outro", async () => {
    const a = await accountOrder(); const b = await accountOrder();
    await send({ kind: "order", id: a.orderId }, "Mensagem do pedido A.");
    expect(await S.getEntityConversationForCustomer({ kind: "order", orderId: b.orderId }, { order: { customerId: b.customerId } })).toBeNull();
    expect((await S.getStaffConversation(atendimento, { kind: "order", id: b.orderId })).case).toBeNull();
  });

  it("nada na conversa altera o pedido nem o pagamento", async () => {
    const o = await accountOrder();
    const before = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { status: true, totalCents: true, updatedAt: true } });
    await send({ kind: "order", id: o.orderId }, "Pergunta.");
    expect(await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { status: true, totalCents: true, updatedAt: true } })).toEqual(before);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
  });
});

describe("bloqueios e permissão", () => {
  it("sem `support.reply` → recusado; conta excluída → bloqueado; orçamento com a consulta fechada → bloqueado (nada gravado, nada enviado)", async () => {
    const q = await quote();
    await expect(S.sendStaffConversationMessage(leitor, { kind: "quote", id: q.id }, { message: "x", k: k() })).rejects.toThrow(/support.reply/);
    env.QUOTE_PUBLIC_ACCESS = "closed";
    expect((await S.getStaffConversation(atendimento, { kind: "quote", id: q.id })).blocked).toMatch(/fechada/);
    await expect(send({ kind: "quote", id: q.id }, "não deve sair")).rejects.toThrow(/fechada/);
    env.QUOTE_PUBLIC_ACCESS = "open";
    const o = await accountOrder();
    await db.customer.update({ where: { id: o.customerId }, data: { deletedAt: new Date() } });
    await expect(send({ kind: "order", id: o.orderId }, "não deve sair")).rejects.toThrow(/excluída/);
    expect(await db.supportCase.count({ where: { origin: "staff", OR: [{ quoteId: q.id }, { orderId: o.orderId }] } })).toBe(0);
    expect(notices(q.email)).toHaveLength(0);
  });
});

describe("Atendimento: 'Abertos pelos clientes' × 'Iniciados pela loja' e o vínculo", () => {
  it("a fila separa as abas, filtra pelo vínculo e mostra o vínculo com link", async () => {
    const q = await quote(); const o = await accountOrder();
    await send({ kind: "quote", id: q.id }, "Da loja, no orçamento.");
    await send({ kind: "order", id: o.orderId }, "Da loja, no pedido.");
    const own = await S.createSupportCase(o.customerId, { intent: "question", category: "other", message: "Aberto pelo cliente.", createKey: k() });
    const nums = async (f: Record<string, string>) => (await S.listSupportQueue(atendimento, { status: "todos", ...f })).items.map((i) => i.number);
    const qc = await staffCase({ quoteId: q.id }); const oc = await staffCase({ orderId: o.orderId });
    expect(await nums({ origem: "loja" })).toEqual(expect.arrayContaining([String(qc.number), String(oc.number)]));
    expect(await nums({ origem: "loja" })).not.toContain(own.number);
    expect(await nums({ origem: "clientes" })).toContain(own.number);
    expect(await nums({ origem: "clientes" })).not.toContain(String(qc.number));
    expect(await nums({ origem: "loja", vinculo: "orcamentos" })).toEqual(expect.arrayContaining([String(qc.number)]));
    expect(await nums({ origem: "loja", vinculo: "orcamentos" })).not.toContain(String(oc.number));
    expect(await nums({ origem: "loja", vinculo: "pedidos" })).not.toContain(String(qc.number));
    const item = (await S.listSupportQueue(atendimento, { status: "todos", origem: "loja", vinculo: "orcamentos" })).items.find((i) => i.number === String(qc.number))!;
    expect(item.link).toEqual({ label: `Orçamento #${q.number}`, href: `/admin/orcamentos/${q.id}` });
    const detail = await S.getSupportCaseForStaff(atendimento, String(qc.number));
    expect(detail.link).toEqual({ label: `Orçamento #${q.number}`, href: `/admin/orcamentos/${q.id}` });
    expect(detail.origin).toBe("staff");
  });
});
