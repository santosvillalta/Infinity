/**
 * "Falar com o cliente" (parte 1) — correções da revisão completa do PR #62 (SHA 8f38317): M-1 (a conversa de orçamento
 * acompanha o e-mail ATUAL do orçamento) e M-3 (freios contra golpe em nome da Infinity: só o e-mail da entidade, limites
 * diários contados no banco, auditoria). Banco `_test`, serviços reais, e-mail em memória. FALAR_COM_O_CLIENTE.md §6 e §8.
 */
import { randomUUID } from "node:crypto";
import { Prisma } from "@/lib/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { supportConfig } from "@config/support";
import { db, truncateAll } from "./setup";
import { ctx, customer, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import type { SessionUser } from "@/modules/auth/rbac";
import * as Q from "@/modules/quotes/quotes.service";
import { deliver } from "@/modules/notifications/deliveries.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { maskEmail } from "@/modules/quotes/quote-notice";
import * as S from "@/modules/support/support.service";

const sent: EmailMessage[] = [];
const okSender = { id: "teste", isConfigured: () => true, send: async (m: EmailMessage) => { sent.push(m); return { id: null }; } };
let atendimento: SessionUser;
let n = 0;
const k = () => randomUUID();
const notices = (to: string) => sent.filter((m) => m.to === to && /Mensagem da equipe sobre/.test(m.subject));
const HOUR = 3_600_000;

async function quote(email = `orc${++n}@exemplo.com`) {
  const r = await Q.requestQuote({ name: "Cliente Orçamento", email, phone: "11999994444", items: [{ offerId: ctx.off100, quantity: 1 }] });
  return { id: r.quoteId, number: r.quoteNumber, email };
}
const send = (quoteId: string, message: string) => S.sendStaffConversationMessage(atendimento, { kind: "quote", id: quoteId }, { message, k: k() });
const staffCase = (quoteId: string) => db.supportCase.findFirstOrThrow({ where: { origin: "staff", quoteId } });
/** Conversas novas já abertas na janela de 24 h (simuladas pela auditoria, que é a fonte da contagem). */
async function openedInWindow(actorId: string, count: number, agoMs = HOUR) {
  if (count <= 0) return;
  await db.auditLog.createMany({ data: Array.from({ length: count }, () => ({ actorType: "user" as const, actorId, action: "support.case.started_by_staff",
    entityType: "support_case", entityId: randomUUID(), createdAt: new Date(Date.now() - agoMs) })) });
}
/** As linhas simuladas não têm `after` (as reais têm): saem entre um teste e outro. */
const clearSimulated = () => db.auditLog.deleteMany({ where: { action: "support.case.started_by_staff", after: { equals: Prisma.DbNull } } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  atendimento = await staffUser("atendimento", "ana.revisao@exemplo.com", "Ana Atendente");
  setEmailSenderForTests(okSender);
}, 120_000);
beforeEach(async () => { env.QUOTE_PUBLIC_ACCESS = "open"; S.resetSupportLimitersForTests(atendimento.id); setEmailSenderForTests(okSender); await clearSimulated(); });
afterAll(async () => { setEmailSenderForTests(null); env.QUOTE_PUBLIC_ACCESS = "open"; await truncateAll(); await db.$disconnect(); });

describe("M-1 — e-mail do orçamento trocado DEPOIS de aberta a conversa", () => {
  it("a próxima mensagem religa o caso ao cliente do e-mail atual (auditado): a conta nova vê, responde com o próprio nome e recebe o aviso mesmo dentro das 12 h; a antiga não vê", async () => {
    const antigo = `antigo${++n}@exemplo.com`; const antigoId = await customer(antigo);
    const q = await quote(antigo);
    await send(q.id, "Primeira, para o e-mail antigo.");
    const c0 = await staffCase(q.id);
    expect(c0.customerId).toBe(antigoId);
    expect(notices(antigo)).toHaveLength(1);

    const novo = `novo${++n}@exemplo.com`; const novoId = await customer(novo);
    await db.customer.update({ where: { id: novoId }, data: { name: "Yara Nova" } });
    await db.quote.update({ where: { id: q.id }, data: { email: novo } });   // correção do e-mail (fora do fluxo do #62)
    await send(q.id, "Segunda, depois da troca do e-mail.");

    const c1 = await staffCase(q.id);
    expect(c1.customerId).toBe(novoId);
    const [m, ...rest] = notices(novo);
    expect(rest).toHaveLength(0);                                           // dentro das 12 h, mas é o PRIMEIRO aviso a este endereço
    expect(m.text).toContain(`/minha-conta/suporte/${c1.number}`);
    expect(await S.getCustomerCase(novoId, String(c1.number))).not.toBeNull();
    expect((await S.listCustomerCases(novoId)).items.map((i) => i.number)).toContain(String(c1.number));
    expect(await S.getCustomerCase(antigoId, String(c1.number))).toBeNull();
    await S.addCustomerMessage(novoId, { caseNumber: String(c1.number), message: "Respondendo pela conta nova.", clientKey: k() });
    const painel = await S.getStaffConversation(atendimento, { kind: "quote", id: q.id });
    expect(painel.messages.at(-1)).toMatchObject({ author: "customer", authorLabel: "Yara Nova" });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "support.case.customer_relinked", entityId: c1.id } });
    expect(a).toMatchObject({ actorId: atendimento.id, before: { customerId: antigoId }, after: { customerId: novoId, cause: "quote_email_changed" } });
  });

  it("e-mail trocado ENTRE a fila e a entrega do aviso: o link é o da consulta com código, nunca o da conta de quem ainda não é o cliente do caso", async () => {
    const antigo = `fila${++n}@exemplo.com`; await customer(antigo);
    const q = await quote(antigo);
    setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => { throw new Error("provedor fora"); } });
    await send(q.id, "Mensagem cujo aviso falha.");
    const c = await staffCase(q.id);
    const d = await db.notificationDelivery.findFirstOrThrow({ where: { entityType: "support_case", entityId: c.id, template: "staff_conversation" } });
    expect(d.status).toBe("failed");
    const novo = `fila-novo${++n}@exemplo.com`; await customer(novo);
    await db.quote.update({ where: { id: q.id }, data: { email: novo } });
    setEmailSenderForTests(okSender);
    expect(await deliver(d.id, { force: true })).toBe("sent");
    const [m] = notices(novo);
    expect(m.text).toContain(`/orcamento?numero=${q.number}`);
    expect(m.text).not.toContain("/minha-conta/suporte/");
  });
});

describe("M-3 — freios contra golpe em nome da Infinity", () => {
  it("só o e-mail já ligado à entidade: a entrada recusa destinatário digitado — nada gravado, nada enviado", async () => {
    const q = await quote();
    for (const extra of [{ to: "golpe@exemplo.com" }, { email: "golpe@exemplo.com" }, { recipient: "golpe@exemplo.com" }])
      await expect(S.sendStaffConversationMessage(atendimento, { kind: "quote", id: q.id }, { message: "Oi", k: k(), ...extra })).rejects.toThrow();
    expect(await db.supportCase.count({ where: { quoteId: q.id } })).toBe(0);
    expect(sent.filter((m) => m.to === "golpe@exemplo.com")).toHaveLength(0);
  });

  it("limite de conversas NOVAS por pessoa em 24 h (contado no banco): acima dele, recusa com motivo, audita e não grava nem envia; conversa já aberta continua", async () => {
    const aberta = await quote(); await send(aberta.id, "Conversa aberta antes do limite.");
    const max = supportConfig.staffConversation.limits.newPerUserDay;
    const ja = await db.auditLog.count({ where: { action: "support.case.started_by_staff", actorId: atendimento.id, createdAt: { gte: new Date(Date.now() - 24 * HOUR) } } });
    await openedInWindow(atendimento.id, max - ja);
    await openedInWindow(atendimento.id, 5, 25 * HOUR);                    // fora da janela: não conta
    const q = await quote();
    await expect(send(q.id, "Mais uma conversa nova.")).rejects.toThrow(/limite diário de conversas novas/i);
    expect(await db.supportCase.count({ where: { quoteId: q.id } })).toBe(0);
    expect(notices(q.email)).toHaveLength(0);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "support.staff_conversation.limit_reached", entityId: q.id } });
    expect(a).toMatchObject({ actorId: atendimento.id, entityType: "quote", after: { limit: "new_per_user", max } });
    await expect(send(aberta.id, "A conversa que já existia continua.")).resolves.toMatchObject({ created: false });
  });

  it("limite GLOBAL de conversas novas da loja em 24 h: outra pessoa também é recusada", async () => {
    const outra = await staffUser("atendimento", `bia${++n}@exemplo.com`, "Bia Atendente");
    const max = supportConfig.staffConversation.limits.newGlobalDay;
    const ja = await db.auditLog.count({ where: { action: "support.case.started_by_staff", createdAt: { gte: new Date(Date.now() - 24 * HOUR) } } });
    await openedInWindow(randomUUID(), max - ja);
    const q = await quote();
    await expect(S.sendStaffConversationMessage(outra, { kind: "quote", id: q.id }, { message: "Oi", k: k() })).rejects.toThrow(/limite diário de conversas novas da loja/i);
    expect(await db.auditLog.findFirst({ where: { action: "support.staff_conversation.limit_reached", entityId: q.id, after: { path: ["limit"], equals: "new_global" } } })).not.toBeNull();
  });

  it("limite de mensagens da equipe por conversa em 24 h (pelo bloco e pela resposta no Atendimento); mensagens antigas e do cliente não contam", async () => {
    const q = await quote(); await send(q.id, "Primeira.");
    const c = await staffCase(q.id);
    const max = supportConfig.staffConversation.limits.staffMessagesPerCaseDay;
    const row = (agoMs: number, authorType: "staff" | "customer") => ({ caseId: c.id, authorType, authorUserId: authorType === "staff" ? atendimento.id : null, visibility: "public" as const,
      body: "simulada", clientKey: randomUUID(), createdAt: new Date(Date.now() - agoMs) });
    await db.supportMessage.createMany({ data: [...Array.from({ length: max - 1 }, () => row(HOUR, "staff")), row(25 * HOUR, "staff"), row(HOUR, "customer"), row(HOUR, "customer")] });
    await expect(send(q.id, "Passou do limite.")).rejects.toThrow(/mensagens da equipe por dia nesta conversa/i);
    await expect(S.staffReply(atendimento, { caseId: c.id, message: "Pelo Atendimento também.", k: k() })).rejects.toThrow(/mensagens da equipe por dia nesta conversa/i);
    expect(await db.supportMessage.count({ where: { caseId: c.id, body: { in: ["Passou do limite.", "Pelo Atendimento também."] } } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "support.staff_conversation.limit_reached", entityId: q.id, after: { path: ["limit"], equals: "per_case_day" } } })).toBe(2);
  });

  it("auditoria: abrir e escrever ficam registrados com quem, o vínculo e o destino MASCARADO — nunca o texto", async () => {
    const q = await quote();
    await send(q.id, "SEGREDO-AUDIT: texto que não pode ir para a auditoria.");
    const c = await staffCase(q.id);
    const rows = await db.auditLog.findMany({ where: { entityId: c.id, action: { in: ["support.case.started_by_staff", "support.staff_message"] } } });
    expect(rows.map((r) => r.action).sort()).toEqual(["support.case.started_by_staff", "support.staff_message"]);
    for (const r of rows) {
      expect(r.actorId).toBe(atendimento.id);
      expect(r.after).toMatchObject({ link: "quote", to: maskEmail(q.email) });
      expect(JSON.stringify(r)).not.toContain("SEGREDO-AUDIT");
      expect(JSON.stringify(r)).not.toContain(q.email);
    }
  });
});
