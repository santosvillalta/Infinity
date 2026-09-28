/**
 * Etapa 26A.2 — ATENDIMENTO CONVERSACIONAL (banco `_test`): tipo da conversa, relógio da equipe (`waiting_since`),
 * motor de prioridade na fila, elevação manual (só sobe, com motivo, auditada), manipulação pelo cliente recusada,
 * texto da mensagem sem efeito na prioridade e regras no BANCO (CHECK do relógio e do motivo).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser, withPerms } from "./helpers/stage26";
import * as S from "@/modules/support/support.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";

const A = { id: "", email: "fabio.26a@exemplo.com" };
let agent: SessionUser; let boss: SessionUser;
const mail = new RecordingSender();
const key = () => randomUUID();
const create = (extra: Record<string, unknown> = {}) => S.createSupportCase(A.id, { intent: "question", category: "product", message: "Tenho uma dúvida sobre o módulo.", createKey: key(), ...extra });
const caseOf = (n: string) => db.supportCase.findUniqueOrThrow({ where: { number: BigInt(n) } });
const setWait = (n: string, hoursAgo: number) => db.supportCase.update({ where: { number: BigInt(n) }, data: { waitingSince: new Date(Date.now() - hoursAgo * 3_600_000) } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  A.id = await customer(A.email);
  agent = await staffUser("atendimento", "at26a2@x.test", "Ana 26A"); boss = await staffUser("admin", "adm26a2@x.test", "Admin 26A");
}, 180_000);
beforeEach(() => { mail.sent = []; setEmailSenderForTests(mail); for (const u of [A.id, agent?.id, boss?.id]) if (u) S.resetSupportLimitersForTests(u); });
afterAll(async () => { setEmailSenderForTests(null); setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26A.2 — tipo e relógio", () => {
  it("conversa nova grava o tipo e começa o relógio; tipo é obrigatório e só aceita os 3 valores", async () => {
    const r = await create({ intent: "complaint" });
    const c = await caseOf(r.number);
    expect(c.intent).toBe("complaint");
    expect(c.status).toBe("waiting_staff");
    expect(c.waitingSince).not.toBeNull();
    await expect(S.createSupportCase(A.id, { category: "product", message: "sem tipo nenhum", createKey: key() })).rejects.toBeInstanceOf(ZodError);
    await expect(create({ intent: "urgent" })).rejects.toBeInstanceOf(ZodError);
  });
  it("equipe responde → relógio PARA; cliente responde → recomeça DA resposta dele; nova msg do cliente sem resposta NÃO zera", async () => {
    const r = await create(); const id = (await caseOf(r.number)).id;
    await setWait(r.number, 30);
    const antes = (await caseOf(r.number)).waitingSince!;
    await S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Alguma novidade? (sem resposta ainda)", clientKey: key() });
    expect((await caseOf(r.number)).waitingSince!.getTime()).toBe(antes.getTime());           // continua devendo desde antes
    await S.staffReply(agent, { caseId: id, message: "Olá! Verificando.", k: key() });
    const resp = await caseOf(r.number);
    expect([resp.status, resp.waitingSince]).toEqual(["waiting_customer", null]);
    const t0 = Date.now();
    await S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Obrigado, fico no aguardo.", clientKey: key() });
    const volta = await caseOf(r.number);
    expect(volta.status).toBe("waiting_staff");
    expect(volta.waitingSince!.getTime()).toBeGreaterThanOrEqual(t0 - 5);                     // recomeçou agora (não 30 h)
  });
  it("mudança manual: aguardando equipe liga o relógio; resolvido desliga e encerra a elevação (auditado)", async () => {
    const r = await create(); let c = await caseOf(r.number);
    await S.escalateSupportPriority(agent, { caseId: c.id, level: "high", reason: "Cliente com obra parada" });
    c = await caseOf(r.number);
    await S.changeSupportStatus(agent, { caseId: c.id, to: "resolved", version: c.version });
    c = await caseOf(r.number);
    expect([c.waitingSince, c.priorityOverride, c.priorityOverrideReason]).toEqual([null, null, null]);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "support.priority.override_removed" } })).toBe(1);
    await S.changeSupportStatus(agent, { caseId: c.id, to: "waiting_staff", version: c.version });
    expect((await caseOf(r.number)).waitingSince).not.toBeNull();
  });
  it("o BANCO recusa relógio incoerente e elevação sem motivo (fail closed além do serviço)", async () => {
    const r = await create();
    await expect(db.supportCase.update({ where: { number: BigInt(r.number) }, data: { status: "waiting_customer" } })).rejects.toThrow(/waiting_since_chk/);
    await expect(db.supportCase.update({ where: { number: BigInt(r.number) }, data: { priorityOverride: "urgent" } })).rejects.toThrow(/override_reason_chk/);
    await expect(db.supportCase.update({ where: { number: BigInt(r.number) }, data: { intent: "urgente" } })).rejects.toThrow(/intent_chk/);
  });
});

describe("26A.2 — prioridade (segurança e fila)", () => {
  it("cliente NÃO manipula prioridade: priority/priorityOverride/waitingSince/nível → recusados (mass assignment)", async () => {
    for (const extra of [{ priority: "high" }, { priorityOverride: "urgent" }, { waitingSince: "2020-01-01" }, { level: "urgent" }, { status: "resolved" }]) {
      await expect(create(extra), JSON.stringify(extra)).rejects.toBeInstanceOf(ZodError);
    }
    const r = await create();
    await expect(S.addCustomerMessage(A.id, { caseNumber: r.number, message: "URGENTE!!!", clientKey: key(), priority: "urgent" })).rejects.toBeInstanceOf(ZodError);
  });
  it("o TEXTO não muda nada: 'URGENTE / PROCESSO / ABSURDO' em maiúsculas dá a mesma prioridade de uma frase calma", async () => {
    const calmo = await create({ message: "Oi, quando puderem, tenho uma dúvida." });
    const gritado = await create({ message: "URGENTE!!! VOU ABRIR PROCESSO, ISSO É UM ABSURDO!!! RESPONDAM AGORA!!!" });
    const q = await S.listSupportQueue(boss, { status: "waiting_staff" });
    const lv = (n: string) => q.items.find((i) => i.number === n)!.priority;
    expect(lv(gritado.number).level).toBe(lv(calmo.number).level);
    expect(lv(gritado.number).reasons).toEqual(lv(calmo.number).reasons);
  });
  it("fila 'Precisa responder' ordenada pelo motor: urgente → alta → atenção → normal; espera desempata; motivos explicados", async () => {
    await db.supportCase.updateMany({ where: { status: "waiting_staff" }, data: { status: "resolved", resolvedAt: new Date(), waitingSince: null } });
    const o = await orderFor(A.id, A.email, "paid");
    const q1 = await create({ intent: "question" });                                          // normal
    const q2 = await create({ intent: "question" }); await setWait(q2.number, 2);            // normal, espera maior
    const rc = await create({ intent: "complaint" });                                        // atenção (tipo)
    const pw = await create({ intent: "problem", category: "delivery" }); await setWait(pw.number, 30);   // alta (espera)
    const ur = await create({ intent: "complaint", category: "refund", orderNumber: o.orderNumber }); await setWait(ur.number, 80);   // urgente
    const q = await S.listSupportQueue(boss, { status: "waiting_staff" });
    expect(q.items.map((i) => i.number)).toEqual([ur.number, pw.number, rc.number, q2.number, q1.number]);
    expect(q.items.map((i) => i.priority.level)).toEqual(["urgent", "high", "attention", "normal", "normal"]);
    expect(q.items[0].priority.reasons).toEqual(["reclamação", "assunto: reembolso", "aguardando a equipe há 3 dias"]);
    expect(await S.supportQueueSummary()).toMatchObject({ waiting: 5, urgent: 1, high: 1 });
    // aguardando cliente há dias NÃO aparece como atraso da equipe
    await S.staffReply(agent, { caseId: (await caseOf(ur.number)).id, message: "Estamos verificando o reembolso.", k: key() });
    const wc = await S.listSupportQueue(boss, { status: "waiting_customer" });
    const it = wc.items.find((i) => i.number === ur.number)!;
    expect([it.priority.level, it.waitingSince]).toEqual(["normal", null]);
  });
  it("elevação manual: só acima do calculado, motivo obrigatório (texto limpo), auditada; papéis sem suporte barrados; remover exige manage", async () => {
    const r = await create({ intent: "complaint" }); const c = await caseOf(r.number);       // calculado: atenção
    await expect(S.escalateSupportPriority(agent, { caseId: c.id, level: "attention", reason: "motivo qualquer" })).rejects.toThrow(/já está neste nível/);
    await expect(S.escalateSupportPriority(agent, { caseId: c.id, level: "high", reason: "ok" })).rejects.toThrow(/motivo/);
    await expect(S.escalateSupportPriority(agent, { caseId: c.id, level: "high", reason: "x", extra: 1 })).rejects.toBeInstanceOf(ZodError);
    await S.escalateSupportPriority(agent, { caseId: c.id, level: "high", reason: "  Cliente\u0000 com\n obra parada  " });
    const after = await caseOf(r.number);
    expect([after.priorityOverride, after.priorityOverrideReason, after.priorityOverrideById]).toEqual(["high", "Cliente com obra parada", agent.id]);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: c.id, action: "support.priority.escalated" } });
    expect(log.after).toMatchObject({ override: "high", reason: "Cliente com obra parada" });
    const q = await S.listSupportQueue(boss, { status: "waiting_staff" });
    expect(q.items.find((i) => i.number === r.number)!.priority).toMatchObject({ level: "high", calculated: "attention", manual: "high" });
    for (const u of [withPerms(["orders.read", "inventory.write"]), withPerms(["finance.read", "refunds.execute"])])
      await expect(S.escalateSupportPriority(u, { caseId: c.id, level: "urgent", reason: "tentando furar" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(S.removeSupportEscalation(withPerms(["support.read", "support.reply"]), { caseId: c.id })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await S.removeSupportEscalation(boss, { caseId: c.id })).toEqual({ changed: true });
    expect((await caseOf(r.number)).priorityOverride).toBeNull();
    const res = await caseOf(r.number);
    await S.changeSupportStatus(agent, { caseId: res.id, to: "resolved", version: res.version });
    await expect(S.escalateSupportPriority(agent, { caseId: res.id, level: "urgent", reason: "depois de resolvido" })).rejects.toThrow(/resolvido/);
  });
  it("concorrência: duas elevações ao mesmo tempo → estado final coerente e as duas auditadas", async () => {
    const r = await create(); const c = await caseOf(r.number);
    await Promise.all([S.escalateSupportPriority(agent, { caseId: c.id, level: "high", reason: "motivo da Ana" }), S.escalateSupportPriority(boss, { caseId: c.id, level: "urgent", reason: "motivo do admin" })]);
    const f = await caseOf(r.number);
    expect(["high", "urgent"]).toContain(f.priorityOverride);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "support.priority.escalated" } })).toBe(2);
  });
  it("cliente vê o tipo e a última mensagem na lista (só da própria conversa, sem nota interna)", async () => {
    const r = await create({ intent: "problem", message: "A tela ficou com uma faixa escura." });
    await S.addInternalNote(agent, { caseId: (await caseOf(r.number)).id, note: "NOTA-SECRETA-26A", k: key() });
    const list = await S.listCustomerCases(A.id);
    const it = list.items.find((i) => i.number === r.number)!;
    expect([it.intentLabel, it.last?.from, it.last?.text]).toEqual(["Problema", "Você", "A tela ficou com uma faixa escura."]);
    expect(JSON.stringify(list)).not.toContain("NOTA-SECRETA-26A");
  });
});
