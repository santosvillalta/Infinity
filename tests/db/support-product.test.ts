/**
 * "Tire sua dúvida sobre este produto" (PR 1 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.1), banco `_test`.
 * Conversa particular do Atendimento LIGADA AO PRODUTO: produto resolvido no servidor pelo slug (só publicado), nunca id do
 * navegador; origem própria com CHECK no banco; idempotência; IDOR; aviso ao dono SEM o texto, uma vez por conversa.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser } from "./helpers/stage26";
import * as S from "@/modules/support/support.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import type { SessionUser } from "@/modules/auth/rbac";

const OWNER = "dono.duvida@exemplo.com";
const A = { id: "", email: "ana.produto@exemplo.com" }; const B = { id: "", email: "bruno.produto@exemplo.com" };
let agent: SessionUser;
let slug = "";
const mail = new RecordingSender();
const BODY = "Essa peça serve no meu painel P5 com controlador X?";
const ask = (customerId: string, extra: Record<string, unknown> = {}) =>
  S.createSupportCase(customerId, { intent: "question", category: "product", productSlug: slug, message: BODY, createKey: randomUUID(), ...extra });
const caseByNumber = (n: string) => db.supportCase.findUniqueOrThrow({ where: { number: BigInt(n) } });
const ownerMails = () => mail.sent.filter((m) => m.to === OWNER);
const setOwner = (email: string) => db.setting.upsert({ where: { key: OWNER_SETTINGS.email },
  create: { key: OWNER_SETTINGS.email, value: email, type: "string", group: "notifications", label: "x" }, update: { value: email } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  slug = (await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { slug: true } })).slug;
  A.id = await customer(A.email); B.id = await customer(B.email);
  agent = await staffUser("atendimento", "at.produto@x.test", "Ana Atendimento");
}, 180_000);
beforeEach(async () => { mail.sent = []; mail.fail = false; setEmailSenderForTests(mail); for (const u of [A.id, B.id]) S.resetSupportLimitersForTests(u); await setOwner(OWNER);
  await db.product.update({ where: { id: ctx.productId }, data: { status: "active", deletedAt: null } }); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("PR 1 — dúvida ligada ao produto", () => {
  it("cria pelo SLUG de produto publicado: origem 'product', produto gravado pelo servidor, assunto e tipo do servidor, sem pedido", async () => {
    const r = await ask(A.id);
    expect(r.created).toBe(true);
    const c = await caseByNumber(r.number);
    const p = await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { name: true } });
    expect(c).toMatchObject({ customerId: A.id, origin: "product", productId: ctx.productId, category: "product", intent: "question", orderId: null, status: "waiting_staff",
      subject: `Dúvida sobre ${p.name}` });
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: c.id, action: "support.case.created" } });
    expect(JSON.stringify(audit.after)).not.toContain("painel P5");                                 // auditoria sem o corpo
    expect(audit.after).toMatchObject({ origin: "product", hasProduct: true });
  });

  it("assunto e tipo vêm do servidor: o que o navegador mandar em category/intent é ignorado quando há produto", async () => {
    const r = await ask(A.id, { category: "payment", intent: "complaint" });
    expect(await caseByNumber(r.number)).toMatchObject({ category: "product", intent: "question", origin: "product" });
  });

  it("produto em rascunho, excluído ou slug inexistente → mesma recusa (NotFound) e nada é criado", async () => {
    const before = await db.supportCase.count();
    await db.product.update({ where: { id: ctx.productId }, data: { status: "draft" } });
    await expect(ask(A.id)).rejects.toMatchObject({ code: "not_found" });
    await db.product.update({ where: { id: ctx.productId }, data: { status: "active", deletedAt: new Date() } });
    await expect(ask(A.id)).rejects.toMatchObject({ code: "not_found" });
    await db.product.update({ where: { id: ctx.productId }, data: { deletedAt: null } });
    await expect(ask(A.id, { productSlug: "nao-existe" })).rejects.toMatchObject({ code: "not_found" });
    await expect(ask(A.id, { productSlug: "../admin" })).rejects.toBeInstanceOf(ZodError);
    expect(await db.supportCase.count()).toBe(before);
  });

  it("id do produto vindo do navegador é recusado (.strict()); produto + pedido juntos é recusado", async () => {
    await expect(ask(A.id, { productId: ctx.productId })).rejects.toBeInstanceOf(ZodError);
    const o = await orderFor(A.id, A.email, "paid");
    await expect(ask(A.id, { orderNumber: o.orderNumber })).rejects.toMatchObject({ code: "validation" });
  });

  it("clique duplo / resposta perdida: a mesma chave devolve a mesma conversa e o dono recebe UM aviso", async () => {
    const createKey = randomUUID();
    const [r1, r2] = await Promise.all([ask(A.id, { createKey }), ask(A.id, { createKey })]);
    expect(r1.number).toBe(r2.number);
    expect(await db.supportCase.count({ where: { customerId: A.id, createKey } })).toBe(1);
    const again = await ask(A.id, { createKey });
    expect(again).toEqual({ number: r1.number, created: false });
    expect(ownerMails()).toHaveLength(1);
  });

  it("aviso ao dono: nome e código do produto + link do painel; NUNCA o texto da dúvida nem dado do cliente", async () => {
    const r = await ask(B.id);
    const [m, ...rest] = ownerMails();
    expect(rest).toHaveLength(0);
    const c = await caseByNumber(r.number);
    expect(m.subject).toContain("Nova dúvida sobre um produto");
    expect(m.text).toContain(`/admin/atendimento/${r.number}`);
    expect(m.text).toContain("PIX-P39-OUT");
    for (const secret of [BODY, "painel P5", B.email, "Cliente Teste"]) expect(`${m.text}${m.html}`, secret).not.toContain(secret);
    expect(await db.notificationDelivery.count({ where: { eventKey: `owner.product_doubt:${c.id}`, status: "sent" } })).toBe(1);
    // o cliente continua recebendo a confirmação de abertura (sem o texto), como em qualquer conversa
    expect(mail.sent.filter((x) => x.to === B.email)).toHaveLength(1);
  });

  it("sem e-mail de avisos configurado → nenhum aviso ao dono (a conversa é criada igual)", async () => {
    await setOwner("");
    const r = await ask(A.id);
    expect(r.created).toBe(true);
    expect(ownerMails()).toHaveLength(0);
  });

  it("cliente vê o produto na conversa; outra pessoa não vê a conversa (IDOR); produto despublicado depois → sem link para a loja", async () => {
    const r = await ask(A.id);
    const mine = await S.getCustomerCase(A.id, r.number);
    expect(mine?.product).toMatchObject({ name: expect.any(String), slug, sku: "PIX-P39-OUT" });
    expect(await S.getCustomerCase(B.id, r.number)).toBeNull();
    await db.product.update({ where: { id: ctx.productId }, data: { status: "draft" } });
    const later = await S.getCustomerCase(A.id, r.number);
    expect(later?.product).toMatchObject({ slug: null });
    expect(later?.product?.name).toBeTruthy();
    await db.product.update({ where: { id: ctx.productId }, data: { status: "active" } });
  });

  it("painel: o detalhe traz o produto (nome, código, situação, id para o painel) sem custo nem estoque", async () => {
    const r = await ask(A.id);
    const c = await S.getSupportCaseForStaff(agent, r.number);
    expect(c.origin).toBe("product");
    expect(c.product).toMatchObject({ id: ctx.productId, sku: "PIX-P39-OUT", published: true, slug });
    expect(Object.keys(c.product ?? {}).sort()).toEqual(["id", "name", "published", "sku", "slug", "thumb"]);
    const q = await S.listSupportQueue(agent, { status: "waiting_staff" });
    expect(q.items.find((i) => i.number === r.number)?.subject).toMatch(/^Dúvida sobre /);           // a fila mostra o produto pelo assunto
  });

  it("banco: CHECK liga origem 'product' ↔ produto, e proíbe pedido na dúvida de produto", async () => {
    const base = { id: randomUUID(), customerId: A.id, category: "product", subject: "x", createKey: randomUUID() };
    await expect(db.supportCase.create({ data: { ...base, origin: "product" } })).rejects.toThrow(/support_cases_product_chk/);
    await expect(db.supportCase.create({ data: { ...base, id: randomUUID(), createKey: randomUUID(), origin: "account", productId: ctx.productId } })).rejects.toThrow(/support_cases_product_chk/);
    const o = await orderFor(B.id, B.email, "paid");
    await expect(db.supportCase.create({ data: { ...base, id: randomUUID(), createKey: randomUUID(), origin: "product", productId: ctx.productId, orderId: o.orderId } })).rejects.toThrow(/support_cases_product_chk/);
  });

  it("nome de produto longo: assunto cortado pelo servidor (≤ 160, CHECK do banco)", async () => {
    await db.product.update({ where: { id: ctx.productId }, data: { name: "Peça ".repeat(60).trim() } });
    const r = await ask(A.id);
    const c = await caseByNumber(r.number);
    expect(c.subject.length).toBeLessThanOrEqual(160);
    expect(c.subject.startsWith("Dúvida sobre Peça")).toBe(true);
  });
});
