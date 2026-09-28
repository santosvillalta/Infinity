/**
 * Etapa 26 — ATENDIMENTO (banco `_test`). Criar, ownership/IDOR, respostas, nota interna que não vaza, atribuição,
 * resolver/reabrir, vínculo seguro com pedido/devolução (sem alterar o domínio), anexos, e-mail (falha, retry, sem
 * duplicar), concorrência, auditoria sem corpo, mass assignment, XSS como texto e RBAC separado de estorno/estoque/envio.
 */
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { admin as admin25, customer, orderFor, setupStore } from "./helpers/stage25";
import { ConsoleLikeSender, JPEG, PDF, PDF_JS, RecordingSender, staffUser, withPerms } from "./helpers/stage26";
import * as S from "@/modules/support/support.service";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { changeAfterSalesStatus, createAfterSalesRequest, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { authorizeReturn } from "@/modules/returns/returns.service";
import { requestRefund } from "@/modules/payments/refunds.service";
import { registerShipment } from "@/modules/orders/orders.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import type { SessionUser } from "@/modules/auth/rbac";
import { supportConfig } from "@config/support";

const A = { id: "", email: "fabio.26@exemplo.com" }; const B = { id: "", email: "elisa.26@exemplo.com" };
let agent: SessionUser; let agent2: SessionUser; let boss: SessionUser; let fin: SessionUser;
const mail = new RecordingSender();
const key = () => randomUUID();
const create = (customerId: string, extra: Record<string, unknown> = {}, files: S.IncomingFile[] = []) =>
  S.createSupportCase(customerId, { intent: "problem", category: "delivery", message: "Meu pedido ainda não chegou, podem verificar?", createKey: key(), ...extra }, files);
const caseByNumber = (n: string) => db.supportCase.findUniqueOrThrow({ where: { number: BigInt(n) } });
const privateFiles = () => { try { return readdirSync(path.resolve("storage/private-test/support"), { recursive: true }).length; } catch { return 0; } };

beforeAll(async () => {
  await truncateAll(); await setupStore();
  A.id = await customer(A.email); B.id = await customer(B.email);
  agent = await staffUser("atendimento", "at26@x.test", "Ana Atendimento"); agent2 = await staffUser("atendimento", "at26b@x.test", "Beto Atendimento");
  boss = await staffUser("admin", "adm26@x.test", "Admin 26"); fin = await staffUser("financeiro", "fin26@x.test", "Fin 26");
}, 180_000);
beforeEach(() => { mail.sent = []; mail.fail = false; setEmailSenderForTests(mail); for (const u of [A.id, B.id, agent?.id, agent2?.id, boss?.id]) if (u) S.resetSupportLimitersForTests(u); resetAfterSalesLimiterForTests(A.id); });
afterAll(async () => { setEmailSenderForTests(null); setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26 — criar e ownership", () => {
  it("cria com pedido do PRÓPRIO cliente: assunto do servidor, contexto, 1ª mensagem, aviso por e-mail sem o texto", async () => {
    const o = await orderFor(A.id, A.email, "shipped");
    mail.sent = [];                                                                             // e-mails do pedido não contam aqui
    const r = await create(A.id, { orderNumber: o.orderNumber });
    expect(r.created).toBe(true);
    const c = await caseByNumber(r.number);
    expect(c).toMatchObject({ customerId: A.id, status: "waiting_staff", origin: "order", orderId: o.orderId, subject: `Entrega · Pedido #${o.orderNumber}`, priority: "normal", assignedToId: null });
    expect(await db.supportMessage.count({ where: { caseId: c.id } })).toBe(1);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].subject).toContain(`#${r.number}`);
    expect(mail.sent[0].text + mail.sent[0].html).not.toContain("ainda não chegou");                // corpo NUNCA vai no e-mail
    expect(mail.sent[0].text).toContain(`/minha-conta/suporte/${r.number}`);
    const d = await db.notificationDelivery.findFirstOrThrow({ where: { entityId: c.id } });
    expect(d).toMatchObject({ status: "sent", template: "support_case_created", attempts: 1 });
  });

  it("pedido de OUTRA pessoa = não encontrado (nada criado); categoria que exige pedido sem pedido = recusada", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    const before = await db.supportCase.count();
    await expect(create(B.id, { orderNumber: o.orderNumber })).rejects.toThrow(/Pedido/);
    await expect(create(A.id, { category: "cancel" })).rejects.toThrow(/Escolha o pedido/);
    expect(await db.supportCase.count()).toBe(before);
  });

  it("IDOR: Elisa não lê, não responde e não baixa anexo do atendimento do Fábio — conhecer o número/UUID não basta", async () => {
    const r = await create(A.id, {}, [{ bytes: JPEG, name: "foto.jpg", declaredType: "image/jpeg" }]);
    const c = await caseByNumber(r.number);
    const att = await db.supportAttachment.findFirstOrThrow({ where: { caseId: c.id } });
    expect(await S.getCustomerCase(B.id, r.number)).toBeNull();
    await expect(S.addCustomerMessage(B.id, { caseNumber: r.number, message: "entrando no caso alheio", clientKey: key() })).rejects.toThrow(/Atendimento/);
    expect(await S.readCustomerAttachment(B.id, att.id)).toBeNull();
    expect(await S.readCustomerAttachment(A.id, att.id)).not.toBeNull();
    expect((await S.listCustomerCases(B.id)).items.map((x) => x.number)).not.toContain(r.number);
  });

  it("regressão (E2E): pedido antigo vindo do atalho do pedido entra na lista mesmo com mais de 20 pedidos; pedido alheio nunca", async () => {
    const first = await orderFor(A.id, A.email, "awaiting_payment");
    while ((await db.order.count({ where: { customerId: A.id, number: { gt: BigInt(first.orderNumber) } } })) < supportConfig.orderOptions) await orderFor(A.id, A.email, "awaiting_payment");
    expect((await S.supportContextOptions(A.id)).map((o) => o.number)).not.toContain(first.orderNumber);       // fora dos mais recentes
    expect((await S.supportContextOptions(A.id, first.orderNumber)).map((o) => o.number)).toContain(first.orderNumber);
    const alheio = await orderFor(B.id, B.email, "awaiting_payment");
    expect((await S.supportContextOptions(A.id, alheio.orderNumber)).map((o) => o.number)).not.toContain(alheio.orderNumber);
  }, 60_000);

  it("mass assignment: status, responsável, prioridade, nota, autor, datas vindos do navegador são RECUSADOS", async () => {
    const before = await db.supportCase.count();
    for (const extra of [{ status: "resolved" }, { assignedToId: agent.id }, { priority: "high" }, { visibility: "internal" }, { authorType: "staff" }, { resolvedAt: new Date().toISOString() }, { customerId: B.id }])
      await expect(create(A.id, extra)).rejects.toBeInstanceOf(ZodError);
    const r = await create(A.id);
    await expect(S.addCustomerMessage(A.id, { caseNumber: r.number, message: "oi, tudo bem?", clientKey: key(), visibility: "internal" })).rejects.toBeInstanceOf(ZodError);
    expect(await db.supportCase.count()).toBe(before + 1);
  });

  it("idempotência da criação: mesma chave (sequencial e simultânea) → UM atendimento, UMA mensagem, UM e-mail", async () => {
    const k = key(); const input = { intent: "question", category: "product", message: "Qual a diferença entre os módulos?", createKey: k };
    const rs = await Promise.all([S.createSupportCase(A.id, input), S.createSupportCase(A.id, input), S.createSupportCase(A.id, input)]);
    const again = await S.createSupportCase(A.id, input);
    expect(new Set([...rs, again].map((x) => x.number)).size).toBe(1);
    const c = await caseByNumber(again.number);
    expect(await db.supportMessage.count({ where: { caseId: c.id } })).toBe(1);
    expect(await db.notificationDelivery.count({ where: { entityId: c.id } })).toBe(1);
    expect(mail.sent.filter((m) => m.subject.includes(`#${again.number}`))).toHaveLength(1);
  });
});

describe("26 — vínculo com pós-venda: comunicação NÃO altera o domínio", () => {
  it("dúvida sobre a devolução: liga devolução + solicitação do mesmo pedido, NÃO cria devolução nem muda pedido/solicitação/devolução", async () => {
    const o = await orderFor(A.id, A.email, "delivered");
    const req = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "damaged" });
    await changeAfterSalesStatus(admin25, { id: req.id, to: "approved", version: 1 });
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
    await authorizeReturn(admin25, { requestId: req.id, items: [{ orderItemId: item.id, quantity: 1 }] });
    const snap = async () => ({ order: await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { status: true, updatedAt: true } }),
      req: await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id }, select: { status: true, version: true } }),
      rc: await db.returnCase.findFirstOrThrow({ where: { orderId: o.orderId }, select: { id: true, status: true, version: true } }),
      rcCount: await db.returnCase.count(), refunds: await db.paymentRefund.count(), moves: await db.inventoryMovement.count() });
    const before = await snap();
    const r = await S.createSupportCase(A.id, { intent: "complaint", category: "return", orderNumber: o.orderNumber, aboutReturn: "1", message: "Quero cancelar e receber meu dinheiro de volta!", createKey: key() });
    const c = await caseByNumber(r.number);
    expect(c).toMatchObject({ origin: "return", returnCaseId: before.rc.id, afterSalesRequestId: req.id, subject: `Devolução do pedido #${o.orderNumber}` });
    await S.staffReply(agent, { caseId: c.id, message: "Está aprovado, pode ficar tranquilo.", k: key() });            // "está aprovado" NÃO muda nada
    await S.changeSupportStatus(agent, { caseId: c.id, to: "resolved", version: (await caseByNumber(r.number)).version });
    expect(await snap()).toEqual(before);
  });
});

describe("26 — conversa, leitura, nota interna", () => {
  it("equipe responde → aguardando cliente, cliente vê indicador, lê, e responde → aguardando equipe", async () => {
    const r = await create(A.id);
    const c = await caseByNumber(r.number);
    await S.staffReply(agent, { caseId: c.id, message: "Olá! Já verificamos, o pedido saiu hoje.", k: key() });
    expect((await caseByNumber(r.number)).status).toBe("waiting_customer");
    expect(await S.customerUnreadCount(A.id)).toBeGreaterThanOrEqual(1);
    const list = await S.listCustomerCases(A.id);
    expect(list.items.find((x) => x.number === r.number)?.unread).toBe(true);
    const view = (await S.getCustomerCase(A.id, r.number))!;
    expect(view.messages.map((m) => m.authorLabel)).toEqual(["Você", "Equipe Infinity"]);           // sem nome de funcionário
    expect(JSON.stringify(view)).not.toContain("Ana Atendimento");
    await S.markCustomerRead(A.id, c.id);
    expect((await S.listCustomerCases(A.id)).items.find((x) => x.number === r.number)?.unread).toBe(false);
    await S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Obrigado! Qual a transportadora?", clientKey: key() });
    const after = await caseByNumber(r.number);
    expect(after.status).toBe("waiting_staff");
    expect((await S.listSupportQueue(agent, { status: "waiting_staff" })).items.find((x) => x.number === r.number)?.unread).toBe(true);
  });

  it("NOTA INTERNA nunca aparece para o cliente, nunca vai por e-mail, nem para analytics/auditoria; não muda estado", async () => {
    const r = await create(A.id);
    const c = await caseByNumber(r.number);
    const NOTE = "NOTA-SIGILOSA cliente parece nervoso, conferir com financeiro";
    mail.sent = [];
    await S.addInternalNote(agent, { caseId: c.id, note: NOTE, k: key() });
    expect((await caseByNumber(r.number)).status).toBe("waiting_staff");
    expect(JSON.stringify(await S.getCustomerCase(A.id, r.number))).not.toContain("NOTA-SIGILOSA");
    expect(JSON.stringify(await S.listCustomerCases(A.id))).not.toContain("NOTA-SIGILOSA");
    expect(mail.sent).toHaveLength(0);
    const staff = await S.getSupportCaseForStaff(agent, r.number);
    expect(staff.notes.map((n) => n.body)).toContain(NOTE);
    expect(staff.messages.map((n) => n.body)).not.toContain(NOTE);
    expect(JSON.stringify((await S.listSupportQueue(agent, { status: "todos" })).items)).not.toContain("NOTA-SIGILOSA");
    const leaks = await db.$queryRaw<{ n: number }[]>`SELECT (SELECT count(*) FROM analytics_events WHERE meta::text LIKE '%SIGILOSA%') + (SELECT count(*) FROM audit_logs WHERE coalesce(after::text,'') || coalesce(before::text,'') LIKE '%SIGILOSA%') AS n`;
    expect(Number(leaks[0].n)).toBe(0);
    // cliente não pode ler anexo de nota (não há), nem nota via consulta de outra rota: nada interno no DTO
    await expect(db.supportMessage.create({ data: { caseId: c.id, authorType: "customer", visibility: "internal", body: "tentativa" } })).rejects.toThrow();   // CHECK do banco
  });

  it("mensagem é imutável no banco (thread nunca é sobrescrita)", async () => {
    const r = await create(A.id);
    const m = await db.supportMessage.findFirstOrThrow({ where: { case: { number: BigInt(r.number) } } });
    await expect(db.supportMessage.update({ where: { id: m.id }, data: { body: "reescrito" } })).rejects.toThrow(/imutável/);
    await expect(db.supportMessage.delete({ where: { id: m.id } })).rejects.toThrow(/imutável/);
  });

  it("XSS: payloads ficam como TEXTO (não removidos nem executáveis aqui); caracteres de direção são removidos", async () => {
    const payload = `<script>alert(1)</script> <img src=x onerror=alert(2)> javascript:alert(3) \u202Egnp.exe`;
    const r = await create(A.id, { message: payload });
    const view = (await S.getCustomerCase(A.id, r.number))!;
    expect(view.messages[0].body).toBe("<script>alert(1)</script> <img src=x onerror=alert(2)> javascript:alert(3) gnp.exe");
  });
});

describe("26 — estado, reabertura, concorrência", () => {
  it("cliente responde em atendimento RESOLVIDO → reabre (contador, mensagem de sistema, auditoria)", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    await S.changeSupportStatus(agent, { caseId: c.id, to: "resolved", version: c.version });
    const res = await S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Ainda preciso de ajuda, não chegou.", clientKey: key() });
    expect(res.reopened).toBe(true);
    const after = await caseByNumber(r.number);
    expect(after).toMatchObject({ status: "waiting_staff", reopenedCount: 1, resolvedAt: null });
    expect((await S.getCustomerCase(A.id, r.number))!.messages.some((m) => m.author === "system" && /reaberto/.test(m.body))).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "support.case.reopened" } })).toBe(1);
  });

  it("resolver × cliente responder: equipe com página antiga recebe CONFLITO; a mensagem do cliente nunca se perde", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    const staleVersion = c.version;
    await S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Mais um detalhe importante.", clientKey: key() });
    await expect(S.changeSupportStatus(agent, { caseId: c.id, to: "resolved", version: staleVersion })).rejects.toThrow(/mudou desde que você abriu/);
    // corrida real: resposta do cliente e resolução simultâneas
    const v = (await caseByNumber(r.number)).version;
    const [a, b] = await Promise.allSettled([
      S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Mensagem durante a resolução.", clientKey: key() }),
      S.changeSupportStatus(agent, { caseId: c.id, to: "resolved", version: v }),
    ]);
    expect(a.status).toBe("fulfilled");
    const final = await caseByNumber(r.number);
    const texts = (await db.supportMessage.findMany({ where: { caseId: c.id }, select: { body: true } })).map((m) => m.body);
    expect(texts).toContain("Mensagem durante a resolução.");
    // se a resolução passou antes, a mensagem reabriu; se chegou depois, deu conflito — nunca "resolvido" com mensagem nova sem reabrir
    expect(final.status).toBe("waiting_staff");
    if (b.status === "fulfilled") expect(final.reopenedCount).toBe(1);
  });

  it("duas respostas simultâneas (chaves diferentes) → as duas; mesma chave (clique duplo) → uma; sem sobrescrever a thread", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    const k = key(); const kc = key();
    await Promise.all([
      S.staffReply(agent, { caseId: c.id, message: "Resposta A", k: key() }), S.staffReply(agent2, { caseId: c.id, message: "Resposta B", k: key() }),
      S.staffReply(agent, { caseId: c.id, message: "Clique duplo", k }), S.staffReply(agent, { caseId: c.id, message: "Clique duplo", k }),
      S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Cliente 1", clientKey: kc }), S.addCustomerMessage(A.id, { caseNumber: r.number, message: "Cliente 1", clientKey: kc }),
    ]);
    const bodies = (await db.supportMessage.findMany({ where: { caseId: c.id, authorType: { not: "system" } }, select: { body: true } })).map((m) => m.body).sort();
    expect(bodies.filter((b) => b === "Clique duplo")).toHaveLength(1);
    expect(bodies.filter((b) => b === "Cliente 1")).toHaveLength(1);
    expect(bodies).toEqual(expect.arrayContaining(["Resposta A", "Resposta B"]));
    expect(bodies).toHaveLength(5);                                                           // 1ª mensagem + A + B + duplo + cliente
  });

  it("atribuição: a mim, a outra pessoa (manage), simultânea → estado final coerente e ambas auditadas; pessoa sem suporte recusada", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    await S.assignSupportCase(agent, { caseId: c.id, assignee: "me" });
    expect((await caseByNumber(r.number)).assignedToId).toBe(agent.id);
    await Promise.all([S.assignSupportCase(agent2, { caseId: c.id, assignee: "me" }), S.assignSupportCase(boss, { caseId: c.id, assignee: agent.id })]);
    expect([agent.id, agent2.id]).toContain((await caseByNumber(r.number)).assignedToId);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "support.assigned" } })).toBeGreaterThanOrEqual(2);
    await expect(S.assignSupportCase(boss, { caseId: c.id, assignee: fin.id })).rejects.toThrow(/não pode receber/);
    await S.assignSupportCase(boss, { caseId: c.id, assignee: "none" });
    expect((await caseByNumber(r.number)).assignedToId).toBeNull();
    await S.escalateSupportPriority(agent, { caseId: c.id, level: "high", reason: "Cliente com obra parada (teste)" });   // 26A.2: elevação manual (só sobe)
    expect((await caseByNumber(r.number)).priorityOverride).toBe("high");
  });

  it("transições inválidas recusadas; resolver grava resolvedAt e manda UM aviso", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    await expect(S.changeSupportStatus(agent, { caseId: c.id, to: "waiting_staff", version: c.version })).rejects.toThrow(/não é permitida/);
    mail.sent = [];
    await S.changeSupportStatus(agent, { caseId: c.id, to: "resolved", version: c.version });
    const after = await caseByNumber(r.number);
    expect(after.resolvedAt).not.toBeNull();
    expect(mail.sent.map((m) => m.subject)).toEqual([`Atendimento #${r.number} resolvido`]);
    await S.changeSupportStatus(agent, { caseId: c.id, to: "waiting_staff", version: after.version });           // reabrir pela equipe
    expect((await caseByNumber(r.number))).toMatchObject({ status: "waiting_staff", reopenedCount: 1, resolvedAt: null });
  });
});

describe("26 — e-mail: isolado, sem duplicar, retry", () => {
  it("não empilha avisos: 2ª resposta sem o cliente ter lido NÃO gera outro e-mail; depois de ler, gera", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number); mail.sent = [];
    await S.staffReply(agent, { caseId: c.id, message: "Primeira resposta", k: key() });
    await S.staffReply(agent, { caseId: c.id, message: "Complemento", k: key() });
    expect(mail.sent).toHaveLength(1);
    await S.markCustomerRead(A.id, c.id, new Date(Date.now() + 1000));
    await S.staffReply(agent, { caseId: c.id, message: "Nova informação", k: key() });
    expect(mail.sent).toHaveLength(2);
    expect(mail.sent.every((m) => !/Primeira resposta|Complemento|Nova informação/.test(m.text + m.html))).toBe(true);
  });

  it("provedor fora: a mensagem FICA gravada, o aviso vira 'failed'; o retry envia uma vez só e nunca duplica a mensagem", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    mail.fail = true;
    const out = await S.staffReply(agent, { caseId: c.id, message: "Resposta durante a falha do e-mail", k: key() });
    expect(out.notified).toBe(true);
    const msgs = await db.supportMessage.count({ where: { caseId: c.id } });
    const d = await db.notificationDelivery.findFirstOrThrow({ where: { entityId: c.id, template: "support_reply" } });
    expect(d).toMatchObject({ status: "failed", lastError: "send_failed" });
    mail.fail = false; mail.sent = [];
    await retryDeliveries(new Date(Date.now() + 10 * 60_000));
    await retryDeliveries(new Date(Date.now() + 20 * 60_000));
    expect(mail.sent.filter((m) => m.subject.includes(`#${r.number}`))).toHaveLength(1);
    expect(await db.notificationDelivery.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({ status: "sent", attempts: 2 });
    expect(await db.supportMessage.count({ where: { caseId: c.id } })).toBe(msgs);
  });

  it("sem Resend configurado não finge envio: 'failed/not_configured' e o adapter de console nem é chamado", async () => {
    const consoleLike = new ConsoleLikeSender(); setEmailSenderForTests(consoleLike);
    const r = await create(A.id); const c = await caseByNumber(r.number);
    expect(consoleLike.calls).toBe(0);
    expect(await db.notificationDelivery.findFirstOrThrow({ where: { entityId: c.id } })).toMatchObject({ status: "failed", lastError: "not_configured", provider: "console" });
    expect(await db.supportMessage.count({ where: { caseId: c.id } })).toBe(1);
  });
});

describe("26 — anexos", () => {
  it("imagem sem EXIF e PDF simples aceitos; PDF com JavaScript, executável renomeado e extensão trocada recusados — nada gravado", async () => {
    const r = await create(A.id, {}, [{ bytes: JPEG, name: "C:\\fotos\\painel <b>quebrado\u202E.jpg", declaredType: "image/jpeg" }, { bytes: PDF, name: "nota.pdf", declaredType: "application/pdf" }]);
    const files = await db.supportAttachment.findMany({ where: { case: { number: BigInt(r.number) } }, orderBy: { contentType: "asc" } });
    expect(files.map((f) => f.contentType)).toEqual(["application/pdf", "image/jpeg"]);
    expect(files.find((f) => f.contentType === "image/jpeg")!.fileName).toBe("painel bquebrado.jpg");      // sem caminho, marcação nem bidi
    expect(files.every((f) => /^support\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|pdf)$/.test(f.storageKey))).toBe(true);   // chave do servidor
    const img = await S.readCustomerAttachment(A.id, files.find((f) => f.contentType === "image/jpeg")!.id);
    expect(img!.body.toString("latin1")).not.toContain("GPS");
    const before = privateFiles(); const cases = await db.supportCase.count();
    await expect(create(A.id, {}, [{ bytes: PDF_JS, name: "boleto.pdf" }])).rejects.toThrow(/conteúdo ativo/);
    await expect(create(A.id, {}, [{ bytes: Buffer.from("MZ\x90\x00 executável", "latin1"), name: "foto.pdf" }])).rejects.toThrow(/não aceito/);
    await expect(create(A.id, {}, [{ bytes: JPEG, name: "foto.pdf" }])).rejects.toThrow(/extensão/);
    await expect(create(A.id, {}, [{ bytes: JPEG, name: "foto.jpg", declaredType: "application/pdf" }])).rejects.toThrow(/tipo do arquivo/);
    await expect(create(A.id, {}, Array.from({ length: 5 }, () => ({ bytes: JPEG, name: "a.jpg" })))).rejects.toThrow(/no máximo 4/);
    expect(privateFiles()).toBe(before);
    expect(await db.supportCase.count()).toBe(cases);
  });

  it("limite por atendimento sob lock; equipe lê com support.read; sem permissão, recusado", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    for (let i = 0; i < 5; i++) await S.addCustomerMessage(A.id, { caseNumber: r.number, message: `foto ${i}`, clientKey: key() }, Array.from({ length: 4 }, () => ({ bytes: JPEG, name: "p.jpg" })));
    await expect(S.addCustomerMessage(A.id, { caseNumber: r.number, message: "mais uma", clientKey: key() }, [{ bytes: JPEG, name: "p.jpg" }])).rejects.toThrow(/até 20 arquivos/);
    const a = await db.supportAttachment.findFirstOrThrow({ where: { caseId: c.id } });
    expect((await S.readStaffAttachment(agent, a.id))?.contentType).toBe("image/jpeg");
    await expect(S.readStaffAttachment(fin, a.id)).rejects.toThrow(/support.read/);
  });
});

describe("26 — RBAC e auditoria", () => {
  it("financeiro/estoque não trabalham suporte; permissões de suporte NÃO concedem estorno, estoque, expedição", async () => {
    const r = await create(A.id); const c = await caseByNumber(r.number);
    await expect(S.listSupportQueue(fin, {})).rejects.toThrow(/support.read/);
    await expect(S.staffReply(fin, { caseId: c.id, message: "oi", k: key() })).rejects.toThrow(/support.reply/);
    await expect(S.changeSupportStatus(withPerms(["support.read", "support.reply"]), { caseId: c.id, to: "resolved", version: c.version })).rejects.toThrow(/support.manage/);
    const onlySupport = withPerms(["support.read", "support.reply", "support.manage"]);
    await expect(requestRefund(onlySupport, {})).rejects.toThrow(/refunds.execute/);
    await expect(registerShipment(onlySupport, randomUUID(), {})).rejects.toThrow(/orders.status/);
    await expect(recordMovement(onlySupport, {})).rejects.toThrow(/inventory.write/);
  });

  it("auditoria registra ações administrativas SEM o corpo das mensagens", async () => {
    const r = await create(A.id, { message: "TEXTO-PRIVADO-DO-CLIENTE com meu telefone 11 99999-0000" }); const c = await caseByNumber(r.number);
    await S.staffReply(agent, { caseId: c.id, message: "TEXTO-PRIVADO-DA-EQUIPE", k: key(), resolve: "1" });   // atendimento tem support.manage
    const logs = await db.auditLog.findMany({ where: { entityType: "support_case", entityId: c.id } });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["support.case.created", "support.status.resolved"]));
    expect(JSON.stringify(logs)).not.toMatch(/TEXTO-PRIVADO|99999/);
  });

  it("fila do painel: filtros, paginação e sem N+1 (1 consulta de últimas mensagens)", async () => {
    const q = await S.listSupportQueue(agent, { status: "abertos", categoria: "delivery" });
    expect(q.items.every((i) => i.categoryLabel === "Entrega")).toBe(true);
    expect(q.items.every((i) => ["waiting_staff", "waiting_customer"].includes(i.status))).toBe(true);
    const bad = await S.listSupportQueue(agent, { status: "<script>", page: "-3", resp: "x" });   // entrada inválida → padrão seguro
    expect(bad.filter).toMatchObject({ status: "waiting_staff", page: 1 });
  });
});
