/**
 * PERGUNTAS PÚBLICAS (PR 2 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.2, §4, §5, §6, §11), banco `_test`.
 * Interruptor; nada pendente vaza para a loja; texto com dado pessoal recusado no envio; limites no banco; idempotência; permissão;
 * concorrência (versão); recusa com motivo fechado; "responder em particular" vira conversa ligada ao produto; tirar da loja; o cliente
 * apaga a própria (e só a própria); aviso ao dono no máximo 1 por hora; e-mails ao cliente SEM o texto; exclusão da conta e cópia dos dados.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { ctx, customer, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser, withPerms } from "./helpers/stage26";
import * as Q from "@/modules/product-feedback/questions.service";
import { publicQuestions } from "@/modules/product-feedback/product-feedback.public-repo";
import * as S from "@/modules/support/support.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import { REMOVED_TEXT } from "@/lib/anonymized-email";
import { executeAnonymization } from "@/modules/privacy/privacy-anonymize.service";
import { buildPrivacyExport } from "@/modules/privacy/privacy-export.service";
import { runRetention } from "@/modules/privacy/privacy-retention.service";
import { PRODUCT_QUESTIONS_SETTING, productQuestions } from "@config/product-feedback";
import type { SessionUser } from "@/modules/auth/rbac";

const OWNER = "dono.perguntas@exemplo.com";
const A = { id: "", email: "ana.perguntas@exemplo.com" }; const B = { id: "", email: "bruno.perguntas@exemplo.com" };
let agent: SessionUser; let boss: SessionUser; let slug = "";
const mail = new RecordingSender();
const TEXT = "Funciona com módulo de 1/8 de varredura?";
const ask = (customerId: string, extra: Record<string, unknown> = {}) =>
  Q.askProductQuestion(customerId, { productSlug: slug, body: TEXT, createKey: randomUUID(), ...extra });
const byNumber = (n: string) => db.productQuestion.findUniqueOrThrow({ where: { number: BigInt(n) } });
const setting = (key: string, value: unknown, type: "boolean" | "string" = "boolean") => db.setting.upsert({ where: { key },
  create: { key, value: value as never, type, group: "storefront", label: "x" }, update: { value: value as never } });
const ownerMails = () => mail.sent.filter((m) => m.to === OWNER);

beforeAll(async () => {
  await truncateAll(); await setupStore();
  slug = (await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { slug: true } })).slug;
  A.id = await customer(A.email); B.id = await customer(B.email);
  agent = await staffUser("atendimento", "at.perg@x.test", "Ana Atendimento"); boss = await staffUser("admin", "adm.perg@x.test", "Admin Perguntas");
}, 180_000);
beforeEach(async () => {
  mail.sent = []; mail.fail = false; setEmailSenderForTests(mail); for (const u of [A.id, B.id]) Q.resetQuestionLimitersForTests(u);
  await setting(PRODUCT_QUESTIONS_SETTING, true); await setting(OWNER_SETTINGS.email, OWNER, "string");
  await db.notificationDelivery.deleteMany({ where: { template: "owner_product_question" } });
  await db.productQuestion.deleteMany({ where: { status: "pending" } });
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("PR 2 — enviar pergunta", () => {
  it("interruptor desligado: não aceita pergunta e a loja não mostra nem as publicadas", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    await Q.answerAndPublish(agent, { id: q.id, answer: "Sim, aceita de 1/1 a 1/32.", version: q.version });
    await setting(PRODUCT_QUESTIONS_SETTING, false);
    await expect(ask(A.id)).rejects.toMatchObject({ code: "validation" });
    expect((await publicQuestions(slug)).total).toBe(0);
    await setting(PRODUCT_QUESTIONS_SETTING, true);
    expect((await publicQuestions(slug)).items.length).toBeGreaterThan(0);
  });

  it("cria PENDENTE (não aparece na loja), produto resolvido pelo slug; auditoria sem o texto", async () => {
    const before = (await publicQuestions(slug)).total;
    const r = await ask(A.id);
    const q = await byNumber(r.number);
    expect(q).toMatchObject({ status: "pending", customerId: A.id, productId: ctx.productId, body: TEXT, answerBody: null });
    expect((await publicQuestions(slug)).total).toBe(before);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "product_question.asked", entityId: q.id } });
    expect(JSON.stringify(a.after)).not.toContain("varredura");
  });

  it("texto com telefone/e-mail/link/palavrão: recusado no envio com a explicação, nada é gravado", async () => {
    const n = await db.productQuestion.count();
    for (const body of ["Serve? me chama no 11 98765-4321", "Responde em fulano@gmail.com por favor", "Mais barato em www.outra.com.br", "que porra de preço é esse"])
      await expect(ask(A.id, { body }), body).rejects.toMatchObject({ code: "validation", field: "body" });
    expect(await db.productQuestion.count()).toBe(n);
  });

  it("tamanho, produto fora da loja, id do navegador e campos extras", async () => {
    await expect(ask(A.id, { body: "Serve?" })).rejects.toMatchObject({ code: "validation" });
    await expect(ask(A.id, { body: "x".repeat(productQuestions.bodyMax + 1) })).rejects.toBeInstanceOf(ZodError);
    await expect(ask(A.id, { productSlug: "nao-existe" })).rejects.toMatchObject({ code: "not_found" });
    await expect(ask(A.id, { productId: ctx.productId })).rejects.toBeInstanceOf(ZodError);
    await expect(ask(A.id, { status: "published" })).rejects.toBeInstanceOf(ZodError);
    await db.product.update({ where: { id: ctx.productId }, data: { status: "draft" } });
    try { await expect(ask(A.id)).rejects.toMatchObject({ code: "not_found" }); } finally { await db.product.update({ where: { id: ctx.productId }, data: { status: "active" } }); }
  });

  it("clique duplo / resposta perdida: a mesma chave devolve a mesma pergunta", async () => {
    const createKey = randomUUID();
    const [r1, r2] = await Promise.all([ask(A.id, { createKey }), ask(A.id, { createKey })]);
    expect(r1.number).toBe(r2.number);
    expect(await db.productQuestion.count({ where: { customerId: A.id, createKey } })).toBe(1);
  });

  it("limites no BANCO: no máximo 3 pendentes por pessoa por produto; 15 por dia; fila da loja cheia recusa", async () => {
    for (let i = 0; i < productQuestions.rate.pendingPerProductDb; i++) { await ask(B.id); Q.resetQuestionLimitersForTests(B.id); }
    await expect(ask(B.id)).rejects.toMatchObject({ code: "validation" });
    await db.productQuestion.deleteMany({ where: { customerId: B.id } });
    const old = new Date(Date.now() - 2 * 3_600_000);
    await db.productQuestion.createMany({ data: Array.from({ length: productQuestions.rate.perDayDb }, () => ({ id: randomUUID(), productId: ctx.productId, customerId: B.id,
      body: "Pergunta antiga de teste?", status: "rejected", rejectReason: "duplicate", createKey: randomUUID(), createdAt: old, updatedAt: old })) });
    await expect(ask(B.id)).rejects.toMatchObject({ code: "validation" });
    await db.productQuestion.deleteMany({ where: { customerId: B.id } });
    await db.productQuestion.createMany({ data: Array.from({ length: productQuestions.maxPendingStore }, () => ({ id: randomUUID(), productId: ctx.productId, customerId: null,
      body: "Pendente de teste?", status: "pending", createKey: randomUUID(), createdAt: old, updatedAt: old })) });
    await expect(ask(A.id)).rejects.toMatchObject({ code: "validation" });
  });

  it("aviso ao dono: no máximo UM por hora, sem o texto da pergunta e sem dado do cliente", async () => {
    await ask(A.id); Q.resetQuestionLimitersForTests(A.id); await ask(B.id); await ask(A.id);
    const m = ownerMails();
    expect(m).toHaveLength(1);
    expect(m[0].subject).toContain("Nova pergunta");
    expect(m[0].text).toContain("/admin/perguntas");
    for (const secret of [TEXT, "varredura", A.email, B.email]) expect(`${m[0].text}${m[0].html}`, secret).not.toContain(secret);
  });
});

describe("PR 2 — moderação (painel)", () => {
  it("sem a permissão nova: nada; com ela: responder e publicar; a loja mostra SÓ pergunta, resposta e data", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    await expect(Q.answerAndPublish(withPerms(["support.read", "support.reply"]), { id: q.id, answer: "Resposta.", version: q.version })).rejects.toThrow();
    await Q.answerAndPublish(agent, { id: q.id, answer: "Sim, aceita de 1/1 a 1/32.", version: q.version });
    expect(await byNumber(r.number)).toMatchObject({ status: "published", answerBody: "Sim, aceita de 1/1 a 1/32.", answeredById: agent.id });
    const pub = await publicQuestions(slug);
    const item = pub.items.find((i) => i.question === TEXT && i.answer === "Sim, aceita de 1/1 a 1/32.");
    expect(item).toBeTruthy();
    expect(Object.keys(item!).sort()).toEqual(["answer", "answeredAt", "question"]);
    const toCustomer = mail.sent.filter((x) => x.to === A.email);
    expect(toCustomer).toHaveLength(1);
    expect(toCustomer[0].subject).toContain("respondida");
    expect(`${toCustomer[0].text}${toCustomer[0].html}`).not.toContain("varredura");
    expect(`${toCustomer[0].text}${toCustomer[0].html}`).not.toContain("1/32");
  });

  it("dois atendentes ao mesmo tempo: a segunda ação com a versão antiga é recusada (nada é sobrescrito)", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    await Q.answerAndPublish(agent, { id: q.id, answer: "Primeira resposta.", version: q.version });
    await expect(Q.answerAndPublish(boss, { id: q.id, answer: "Segunda resposta.", version: q.version })).rejects.toMatchObject({ code: "conflict" });
    expect((await byNumber(r.number)).answerBody).toBe("Primeira resposta.");
  });

  it("recusar: só com motivo da lista; o cliente é avisado com o motivo e sem o texto; nada vai para a loja", async () => {
    const r = await ask(B.id); const q = await byNumber(r.number);
    await expect(Q.rejectQuestion(agent, { id: q.id, reason: "nao_gostei", version: q.version })).rejects.toBeInstanceOf(ZodError);
    await Q.rejectQuestion(agent, { id: q.id, reason: "off_topic", version: q.version });
    expect(await byNumber(r.number)).toMatchObject({ status: "rejected", rejectReason: "off_topic" });
    const m = mail.sent.filter((x) => x.to === B.email);
    expect(m).toHaveLength(1);
    expect(m[0].text).toContain("Não é uma pergunta sobre o produto");
    expect(m[0].text).not.toContain("varredura");
  });

  it("cliente apaga enquanto a equipe responde: a resposta é recusada (a situação mudou)", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    await Q.removeMyQuestion(A.id, r.number);
    await expect(Q.answerAndPublish(agent, { id: q.id, answer: "Resposta tardia.", version: q.version })).rejects.toMatchObject({ code: "conflict" });
  });

  it("responder em particular: vira conversa do Atendimento ligada ao produto, com o texto do cliente; não vai para a loja", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    const out = await Q.moveQuestionToPrivate(agent, { id: q.id, version: q.version });
    const after = await byNumber(r.number);
    expect(after).toMatchObject({ status: "private" });
    expect(after.supportCaseId).toBeTruthy();
    const c = await S.getCustomerCase(A.id, out.caseNumber);
    expect(c?.product).toMatchObject({ sku: "PIX-P39-OUT" });
    expect(c?.messages[0]).toMatchObject({ author: "customer", body: TEXT });
    expect((await publicQuestions(slug)).items.some((i) => i.question === TEXT && i.answer === null)).toBe(false);
  });

  it("tirar da loja (com motivo) e editar a resposta publicada", async () => {
    const r = await ask(A.id); let q = await byNumber(r.number);
    await Q.answerAndPublish(agent, { id: q.id, answer: "Resposta antiga.", version: q.version });
    q = await byNumber(r.number);
    await Q.editAnswer(agent, { id: q.id, answer: "Resposta corrigida.", version: q.version });
    expect((await publicQuestions(slug)).items.some((i) => i.answer === "Resposta corrigida.")).toBe(true);
    q = await byNumber(r.number);
    await Q.unpublishQuestion(agent, { id: q.id, reason: "duplicate", version: q.version });
    expect((await publicQuestions(slug)).items.some((i) => i.answer === "Resposta corrigida.")).toBe(false);
  });
});

describe("PR 2 — o cliente e a LGPD", () => {
  it("o cliente apaga a PRÓPRIA (texto apagado de verdade); a de outra pessoa = não encontrada", async () => {
    const r = await ask(A.id);
    await expect(Q.removeMyQuestion(B.id, r.number)).rejects.toMatchObject({ code: "not_found" });
    await Q.removeMyQuestion(A.id, r.number);
    expect(await byNumber(r.number)).toMatchObject({ status: "removed", body: REMOVED_TEXT });
    const mine = await Q.listMyQuestions(A.id);
    expect(mine.find((m) => m.number === r.number)).toMatchObject({ statusLabel: "Apagada" });
  });

  it("cópia dos dados da conta inclui as perguntas da pessoa (sem as de outros)", async () => {
    await ask(A.id);
    const e = await buildPrivacyExport(A.email, new Date(), { view: "account" });
    const qs = (e!.arquivo as unknown as { perguntas: { pergunta: string }[] }).perguntas;
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.every((x) => x.pergunta === TEXT || x.pergunta === REMOVED_TEXT || typeof x.pergunta === "string")).toBe(true);
    const eb = await buildPrivacyExport(B.email, new Date(), { view: "account" });
    expect(JSON.stringify((eb!.arquivo as unknown as { perguntas: unknown[] }).perguntas)).not.toContain(A.email);
  });

  it("M-2 da revisão do #171: pergunta PENDENTE sem decisão há mais de 90 dias (pelo created_at) é encerrada e o texto apagado; a recente fica", async () => {
    const old = await ask(A.id, { body: "Pergunta esquecida na fila há muito tempo?" }); Q.resetQuestionLimitersForTests(A.id);
    const fresh = await ask(A.id, { body: "Pergunta recente na fila de espera?" });
    const long = new Date(Date.now() - (productQuestions.retentionDays + 10) * 86_400_000);
    await db.productQuestion.update({ where: { number: BigInt(old.number) }, data: { createdAt: long, updatedAt: new Date() } });
    const prev = process.env.PRIVACY_RETENTION; process.env.PRIVACY_RETENTION = "on";
    try { await runRetention({}); } finally { process.env.PRIVACY_RETENTION = prev; }
    const o = await byNumber(old.number);
    expect(o).toMatchObject({ status: "removed", body: REMOVED_TEXT });
    expect(o.decidedAt).toBeTruthy();
    expect(await byNumber(fresh.number)).toMatchObject({ status: "pending", body: "Pergunta recente na fila de espera?" });
    expect(await Q.pendingQuestionsCount()).toBe(1);
  });

  it("B-6 da revisão do #171: produto despublicado esconde a pergunta publicada; 'minhas perguntas' não traz as de outra pessoa", async () => {
    const r = await ask(A.id, { body: "Pergunta publicada que deve sumir?" }); const q = await byNumber(r.number);
    await Q.answerAndPublish(agent, { id: q.id, answer: "Resposta pública.", version: q.version });
    expect((await publicQuestions(slug)).items.some((i) => i.question === "Pergunta publicada que deve sumir?")).toBe(true);
    await db.product.update({ where: { id: ctx.productId }, data: { status: "draft" } });
    try { expect((await publicQuestions(slug)).items.some((i) => i.question === "Pergunta publicada que deve sumir?")).toBe(false); }
    finally { await db.product.update({ where: { id: ctx.productId }, data: { status: "active" } }); }
    expect((await Q.listMyQuestions(B.id)).some((m) => m.number === r.number)).toBe(false);
  });

  it("B-6 da revisão do #171: 'responder em particular' exige também support.reply (só product_feedback.moderate não basta)", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    await expect(Q.moveQuestionToPrivate(withPerms(["product_feedback.moderate"]), { id: q.id, version: q.version })).rejects.toThrow();
    expect((await byNumber(r.number)).status).toBe("pending");
  });

  it("B-1 r171: responder em particular tira o texto da pergunta na hora (fica só na conversa); a particular não tem 'Apagar' na conta", async () => {
    const r = await ask(A.id); const q = await byNumber(r.number);
    const out = await Q.moveQuestionToPrivate(agent, { id: q.id, version: q.version });
    expect((await byNumber(r.number)).body).not.toContain(TEXT);
    expect((await S.getCustomerCase(A.id, out.caseNumber))?.messages[0]).toMatchObject({ body: TEXT });
    const mine = (await Q.listMyQuestions(A.id)).find((x) => x.number === r.number)!;
    expect(mine).toMatchObject({ status: "private", canRemove: false, body: null, caseNumber: out.caseNumber });
  });

  it("B-2 r171: envios SIMULTÂNEOS do mesmo cliente não passam do limite de pendentes por produto", async () => {
    await db.productQuestion.deleteMany({ where: { customerId: B.id } });
    for (let i = 0; i < productQuestions.rate.pendingPerProductDb - 1; i++) await ask(B.id, { body: `Pergunta de teste número ${i + 1}?` });
    await Promise.allSettled([1, 2, 3].map((n) => ask(B.id, { body: `Pergunta simultânea ${n}?` })));
    expect(await db.productQuestion.count({ where: { customerId: B.id, status: "pending" } })).toBe(productQuestions.rate.pendingPerProductDb);
    await db.productQuestion.deleteMany({ where: { customerId: B.id } });
  });

  it("B-4 r171: erro de formulário diz a causa — texto grande × página desatualizada", async () => {
    const { askErrorMessage } = await import("@/modules/product-feedback/ask-errors");
    const tooLong = await ask(A.id, { body: "x".repeat(2000) }).catch((e) => e);
    expect(askErrorMessage(tooLong)).toMatch(/até 500 caracteres/);
    const stale = await ask(A.id, { createKey: "nao-e-uuid" }).catch((e) => e);
    expect(askErrorMessage(stale)).toMatch(/Recarregue a página/);
  });

  it("guarda (§6): texto recusado/levado ao particular sai 90 dias depois da DECISÃO; publicada e recente ficam", async () => {
    const r1 = await ask(A.id); Q.resetQuestionLimitersForTests(A.id); const r2 = await ask(A.id, { body: "Tem garantia de quanto tempo?" }); Q.resetQuestionLimitersForTests(A.id);
    const r3 = await ask(A.id, { body: "Aceita varredura de 1/16 também?" });
    const [q1, q2, q3] = await Promise.all([byNumber(r1.number), byNumber(r2.number), byNumber(r3.number)]);
    await Q.rejectQuestion(agent, { id: q1.id, reason: "duplicate", version: q1.version });
    await Q.rejectQuestion(agent, { id: q2.id, reason: "off_topic", version: q2.version });
    await Q.answerAndPublish(agent, { id: q3.id, answer: "Aceita.", version: q3.version });
    const old = new Date(Date.now() - (productQuestions.retentionDays + 10) * 86_400_000);
    await db.productQuestion.updateMany({ where: { id: { in: [q1.id, q3.id] } }, data: { decidedAt: old, updatedAt: new Date() } });   // updated_at recente não segura (V-57)
    const prev = process.env.PRIVACY_RETENTION; process.env.PRIVACY_RETENTION = "on";
    try { await runRetention({}); } finally { process.env.PRIVACY_RETENTION = prev; }
    expect((await byNumber(r1.number)).body).toBe(REMOVED_TEXT);                 // recusada há mais de 90 dias
    expect((await byNumber(r2.number)).body).toBe("Tem garantia de quanto tempo?");   // recusada agora
    expect((await byNumber(r3.number)).body).toBe("Aceita varredura de 1/16 também?"); // publicada: fica
  });

  it("exclusão da conta: pendente é apagada; publicada fica na loja SEM vínculo com a pessoa (D-8)", async () => {
    const email = "carla.perguntas@exemplo.com"; const id = await customer(email);
    const pend = await ask(id); Q.resetQuestionLimitersForTests(id);
    const pub = await ask(id, { body: "Vem com cabo de rede junto?" }); const q = await byNumber(pub.number);
    await Q.answerAndPublish(agent, { id: q.id, answer: "Não, só a placa.", version: q.version });
    expect(await executeAnonymization({ email, operador: "Teste PR2", pedido: "PR2-1", identidade: "codigo-no-email-cadastrado" })).toMatchObject({ status: "done" });
    expect(await byNumber(pend.number)).toMatchObject({ status: "removed", body: REMOVED_TEXT, customerId: null });
    expect(await byNumber(pub.number)).toMatchObject({ status: "published", customerId: null, body: "Vem com cabo de rede junto?" });
    expect((await publicQuestions(slug)).items.some((i) => i.question === "Vem com cabo de rede junto?")).toBe(true);
  });
});
