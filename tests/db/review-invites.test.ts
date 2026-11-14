/**
 * CONVITE PARA AVALIAR POR E-MAIL (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md), banco `_test`.
 * Elegibilidade (cancelado, estornado, devolução, não pago, retirada, sem data de entrega), interruptor e "só depois de ligar", idempotência e teto,
 * descadastro, e-mail com os produtos e um link por produto, avaliar pelo link (com e sem conta): vencido, adulterado, de outro pedido, reusado.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser } from "./helpers/stage26";
import * as R from "@/modules/product-feedback/reviews.service";
import * as I from "@/modules/product-feedback/review-invites.service";
import { readFileSync } from "node:fs";
import { emailOptOutHash, legacyEmailOptOutHash, signInviteToken, signOptOutToken } from "@/modules/product-feedback/review-invite-token";
import * as OptOutRoute from "@/app/api/avaliar/descadastro/[token]/route";
import { reviewSummary } from "@/modules/product-feedback/product-feedback.public-repo";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import { publicBaseUrl } from "@/modules/notifications/email-layout";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { PRODUCT_REVIEWS_SETTING, REVIEW_INVITES_SETTING, REVIEW_INVITES_SINCE_SETTING } from "@config/product-feedback";
import type { SessionUser } from "@/modules/auth/rbac";

const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY);
const mail = new RecordingSender();
let slug = ""; let n = 0; let owner: SessionUser; let agent: SessionUser;
const setting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: typeof value === "boolean" ? "boolean" : "string", group: "storefront", label: "x" }, update: { value: value as never } });
/** tudo ligado, com o interruptor ligado há muito tempo (os pedidos de teste são "depois de ligar") */
const allOn = async (sinceDaysAgo = 400) => { await setting(PRODUCT_REVIEWS_SETTING, true); await setting(REVIEW_INVITES_SETTING, true); await setting(REVIEW_INVITES_SINCE_SETTING, ago(sinceDaysAgo).toISOString()); };
const buyer = async () => { const email = `comprador.conv${++n}@exemplo.com`; const id = await customer(email); return { id, email }; };
/** pedido já pelo fluxo real; `delivered`: dias desde a entrega (null = sem data de entrega), `shipped`: dias desde o envio */
async function order(b: { id: string; email: string }, o: { state?: "shipped" | "delivered"; delivered?: number | null; shipped?: number; guest?: boolean } = {}) {
  const r = await orderFor(b.id, b.email, o.state ?? "delivered");
  const deliveredAt = o.delivered === undefined ? ago(8) : o.delivered === null ? null : ago(o.delivered);
  const shippedAt = ago(o.shipped ?? (o.delivered ?? 12) + 3);
  await db.order.update({ where: { id: r.orderId }, data: { deliveredAt, shippedAt, placedWithoutAccount: !!o.guest } });
  await db.shipment.updateMany({ where: { orderId: r.orderId }, data: { deliveredAt, postedAt: shippedAt } });
  return r;
}
const invites = () => mail.sent.filter((m) => /Como foi sua compra/.test(m.subject));
const tokenOf = (m: { text: string }) => /\/avaliar\/(?!nao-quero)([A-Za-z0-9._-]+)/.exec(m.text)![1]!;
const links = (m: { text: string }) => new Set(m.text.match(/\/avaliar\/(?!nao-quero)[A-Za-z0-9._-]+/g));
const run = (now = new Date(), batch = 50) => I.sendReviewInvites(now, batch);
const slugOf = async () => (await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { slug: true } })).slug;

beforeAll(async () => {
  await truncateAll(); await setupStore(); slug = await slugOf();
  owner = await staffUser("admin", "dono.conv@x.test", "Dono Conv"); agent = await staffUser("atendimento", "at.conv@x.test", "Ana Atendimento");
}, 180_000);
beforeEach(async () => {
  mail.sent = []; mail.fail = false; setEmailSenderForTests(mail);
  await allOn();
  await db.productReviewInviteUse.deleteMany({}); await db.productReview.deleteMany({}); await db.reviewInviteOptout.deleteMany({});
  await db.notificationDelivery.deleteMany({}); await db.auditLog.deleteMany({ where: { action: { startsWith: "review_invite." } } });
  await db.order.updateMany({ data: { status: "cancelled" } });                              // pedidos de testes anteriores ficam fora (cancelado nunca é convidado)
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("interruptor (decisão 5) — tudo desligado por padrão", () => {
  it("avaliações ligadas, convite DESLIGADO (o padrão): nada sai, mesmo com entrega elegível", async () => {
    const a = await buyer(); await order(a);
    await setting(REVIEW_INVITES_SETTING, false);
    expect(await run()).toMatchObject({ invited: 0 }); expect(invites()).toHaveLength(0);
    await db.setting.delete({ where: { key: REVIEW_INVITES_SETTING } });                       // sem a chave = desligado
    expect(await run()).toMatchObject({ invited: 0 });
  });
  it("convite ligado, AVALIAÇÕES desligadas: nada sai", async () => {
    const a = await buyer(); await order(a);
    await setting(PRODUCT_REVIEWS_SETTING, false);
    expect(await run()).toMatchObject({ invited: 0 }); expect(invites()).toHaveLength(0);
  });
  it("ligado mas sem a data de ligar ('since' ausente ou ilegível): lado seguro, nada sai", async () => {
    const a = await buyer(); await order(a);
    await db.setting.delete({ where: { key: REVIEW_INVITES_SINCE_SETTING } });
    expect(await run()).toMatchObject({ invited: 0 });
    await setting(REVIEW_INVITES_SINCE_SETTING, "lixo");
    expect(await run()).toMatchObject({ invited: 0 });
  });
  it("só quem tem 'settings.write' liga; ligar grava a hora de agora e audita; ligar de novo renova a hora; desligar mantém o registro", async () => {
    await expect(I.setReviewInvitesEnabled(agent, true)).rejects.toThrow(/Permissão necessária/);
    await setting(REVIEW_INVITES_SETTING, false);                                              // desligado → ligar renova a hora
    const t0 = Date.now(); await I.setReviewInvitesEnabled(owner, true);
    const st = await I.reviewInvitesState();
    expect(st.on).toBe(true); expect(st.since!.getTime()).toBeGreaterThanOrEqual(t0 - 1000);
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: REVIEW_INVITES_SETTING } })).toBe(1);
    await I.setReviewInvitesEnabled(owner, false);
    expect((await I.reviewInvitesState()).on).toBe(false);
    await new Promise((r) => setTimeout(r, 20)); await I.setReviewInvitesEnabled(owner, true);
    expect((await I.reviewInvitesState()).since!.getTime()).toBeGreaterThan(st.since!.getTime());
  });
  it("pedidos ANTIGOS não recebem em massa quando o dono liga: só os entregues depois de ligar", async () => {
    const velho = await buyer(); await order(velho, { delivered: 20 });                       // entregue há 20 dias (antes de ligar)
    const novo = await buyer(); await order(novo, { delivered: 8 });                          // entregue há 8 dias
    await setting(REVIEW_INVITES_SINCE_SETTING, ago(10).toISOString());                       // o dono ligou há 10 dias
    await run();
    expect(invites().map((m) => m.to)).toEqual([novo.email]);
  });
});

describe("elegibilidade (decisão 1)", () => {
  it("7 dias depois da entrega: 6 dias não, 8 dias sim", async () => {
    const a = await buyer(); await order(a, { delivered: 6 }); const b = await buyer(); await order(b, { delivered: 8 });
    await run(); expect(invites().map((m) => m.to)).toEqual([b.email]);
  });
  it.each([
    ["cancelado", async (id: string) => { await db.order.update({ where: { id }, data: { status: "cancelled" } }); }],
    ["estornado", async (id: string) => { await db.order.update({ where: { id }, data: { status: "refunded" } }); }],
    ["não pago", async (id: string) => { await db.order.update({ where: { id }, data: { status: "awaiting_payment", deliveredAt: null, shippedAt: null } }); await db.shipment.updateMany({ where: { orderId: id }, data: { deliveredAt: null, postedAt: null } }); }],
    ["com devolução aprovada", async (id: string) => { const o = await db.order.findUniqueOrThrow({ where: { id } }); await db.afterSalesRequest.create({ data: { orderId: id, customerId: o.customerId, type: "return", status: "approved", reason: "changed_mind" } }); }],
    ["com cancelamento pedido", async (id: string) => { const o = await db.order.findUniqueOrThrow({ where: { id } }); await db.afterSalesRequest.create({ data: { orderId: id, customerId: o.customerId, type: "cancel", status: "open", reason: "changed_mind" } }); }],
    ["com estorno em andamento", async (id: string) => { const p = await db.payment.findFirstOrThrow({ where: { orderId: id } }); await db.paymentRefund.create({ data: { orderId: id, paymentId: p.id, amountCents: 100, status: "unknown", mode: "gateway", reason: "cancellation", idempotencyKey: randomUUID() } }); }],
  ])("pedido %s nunca recebe", async (_n, mutate) => {
    const a = await buyer(); const o = await order(a); await mutate(o.orderId);
    expect(await run()).toMatchObject({ invited: 0 }); expect(invites()).toHaveLength(0);
  });
  it("devolução RECUSADA não impede", async () => {
    const a = await buyer(); const o = await order(a);
    await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: a.id, type: "return", status: "rejected", reason: "changed_mind" } });
    expect(await run()).toMatchObject({ invited: 1 });
  });
  it("retirada na loja: conta a partir da hora da retirada (7 dias depois), sem envio", async () => {
    const a = await buyer(); const o = await order(a, { delivered: 8 });
    await db.shipment.deleteMany({ where: { orderId: o.orderId } });
    await db.pickupHandoff.create({ data: { orderId: o.orderId, status: "collected", collectedAt: ago(8), collectedByUserId: agent.id, termsAcceptedAt: ago(9) } });
    const b = await buyer(); const ob = await order(b, { delivered: 3 });
    await db.shipment.deleteMany({ where: { orderId: ob.orderId } });
    await db.pickupHandoff.create({ data: { orderId: ob.orderId, status: "collected", collectedAt: ago(3), collectedByUserId: agent.id, termsAcceptedAt: ago(4) } });
    await run(); expect(invites().map((m) => m.to)).toEqual([a.email]);
    expect(invites()[0]!.text).toMatch(/retirou/i);
  });
  it("sem data de entrega: 10 dias depois do envio (9 não, 11 sim) e o e-mail NÃO diz 'entregue'", async () => {
    const a = await buyer(); await order(a, { state: "shipped", delivered: null, shipped: 9 });
    const b = await buyer(); await order(b, { state: "shipped", delivered: null, shipped: 11 });
    await run(); expect(invites().map((m) => m.to)).toEqual([b.email]);
    expect(invites()[0]!.text).not.toMatch(/foi entregue/i);
  });
  it("só até 30 dias depois do dia marcado (job parado não convida compra antiga)", async () => {
    const a = await buyer(); await order(a, { delivered: 40 }); await run(); expect(invites()).toHaveLength(0);
  });
  it("só a pessoa de conta não excluída; e-mail anonimizado nunca", async () => {
    const a = await buyer(); await order(a); await db.customer.update({ where: { id: a.id }, data: { deletedAt: new Date() } });
    expect(await run()).toMatchObject({ invited: 0 });
  });
  it("quem já avaliou todos os produtos do pedido não recebe", async () => {
    const a = await buyer(); const o = await order(a);
    await db.productReview.create({ data: { id: randomUUID(), productId: ctx.productId, customerId: a.id, orderId: o.orderId, deliveredAt: ago(8), rating: 5, displayName: "X", createKey: randomUUID(), createdAt: new Date(), updatedAt: new Date() } });
    expect(await run()).toMatchObject({ invited: 0 });
  });
});

describe("idempotência, teto e auditoria (decisão 5)", () => {
  it("rodar de novo e rodar duas vezes ao mesmo tempo: UM e-mail por pedido", async () => {
    const a = await buyer(); await order(a);
    await Promise.all([run(), run(), run()]); await run();
    expect(invites()).toHaveLength(1);
    expect(await db.notificationDelivery.count({ where: { template: "review_invite" } })).toBe(1);
  });
  it("resposta perdida (provedor fora): a fila tenta de novo, sem duplicar e sem marcar como enviado", async () => {
    const a = await buyer(); await order(a); mail.fail = true;
    await run(); expect(invites()).toHaveLength(0);
    expect((await db.notificationDelivery.findFirstOrThrow({ where: { template: "review_invite" } })).status).not.toBe("sent");
    mail.fail = false; await run();                                                          // o job não cria outro
    await retryDeliveries(new Date(Date.now() + 3 * 3600_000));
    expect(invites()).toHaveLength(1);
    await retryDeliveries(new Date(Date.now() + 6 * 3600_000)); expect(invites()).toHaveLength(1);
  });
  it("teto por rodada: 5 pedidos, lote de 2 → 2 por rodada, nenhum duplicado, todos no fim", async () => {
    const emails: string[] = [];
    for (let i = 0; i < 5; i++) { const b = await buyer(); emails.push(b.email); await order(b); }
    expect((await run(new Date(), 2)).invited).toBe(2); expect(invites()).toHaveLength(2);
    expect((await run(new Date(), 2)).invited).toBe(2); expect((await run(new Date(), 2)).invited).toBe(1);
    expect(new Set(invites().map((m) => m.to))).toEqual(new Set(emails)); expect(invites()).toHaveLength(5);
  });
  it("auditoria: cada convite enfileirado registra `review_invite.queued` (sem e-mail nem texto)", async () => {
    const a = await buyer(); const o = await order(a); await run();
    const logs = await db.auditLog.findMany({ where: { action: "review_invite.queued" } });
    expect(logs).toHaveLength(1); expect(logs[0]).toMatchObject({ entityType: "order", entityId: o.orderId });
    expect(JSON.stringify(logs[0])).not.toContain(a.email);
  });
});

describe("conferência na hora do envio (o pedido muda depois de enfileirar)", () => {
  it("cancelado/estornado depois de enfileirar: não envia", async () => {
    const a = await buyer(); const o = await order(a); mail.fail = true; await run(); mail.fail = false;
    await db.order.update({ where: { id: o.orderId }, data: { status: "refunded" } });
    await retryDeliveries(new Date(Date.now() + 3 * 3600_000)); expect(invites()).toHaveLength(0);
  });
  it("devolução aberta, descadastro ou interruptor desligado depois de enfileirar: não envia", async () => {
    const a = await buyer(); const o = await order(a); const b = await buyer(); await order(b); const c = await buyer(); await order(c);
    mail.fail = true; await run(); mail.fail = false;
    await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: a.id, type: "return", status: "open", reason: "changed_mind" } });
    await db.reviewInviteOptout.create({ data: { emailHash: emailOptOutHash(b.email), createdAt: new Date() } });
    await setting(REVIEW_INVITES_SETTING, false);
    await retryDeliveries(new Date(Date.now() + 3 * 3600_000)); expect(invites()).toHaveLength(0);
  });
});

describe("o e-mail (decisão 2)", () => {
  it("lista os produtos do pedido, UM botão 'Avaliar' por produto com link próprio, nome da loja dos Dados da empresa e o link de descadastro", async () => {
    await setting("store.name", "Loja do Teste LED");
    const a = await buyer(); const o = await order(a);
    const outro = await db.product.create({ data: { sku: "OUTRO-CONV", name: "Painel Outro Modelo", slug: "painel-outro-modelo", status: "active", needsReview: false } as never });
    await db.orderItem.create({ data: { orderId: o.orderId, productId: outro.id, skuSnapshot: "OUTRO-CONV", nameSnapshot: "Painel Outro Modelo", packQtySnapshot: 1, quantity: 1, baseUnits: 1, unitPriceCents: 1000, totalCents: 1000 } });
    await run();
    const m = invites()[0]!;
    expect(m.html).toContain("Painel Outro Modelo"); expect((m.html.match(/>Avaliar</g) ?? []).length).toBe(2);
    expect(links(m).size).toBe(2);
    expect(m.html + m.text).toContain("Loja do Teste LED");
    expect(m.text).toMatch(/\/avaliar\/nao-quero\/[A-Za-z0-9._-]+/);
    expect(m.text).not.toMatch(/avalia[çc][ãa]o foi|texto da sua avalia/i);                 // nunca texto de avaliação (R-120)
  });
  it("não lista produto já avaliado pela pessoa nem produto fora do ar", async () => {
    const a = await buyer(); const o = await order(a);
    const out = await db.product.create({ data: { sku: "RASC-CONV", name: "Produto Rascunho", slug: "produto-rascunho", status: "draft", needsReview: false } as never });
    await db.orderItem.create({ data: { orderId: o.orderId, productId: out.id, skuSnapshot: "RASC", nameSnapshot: "Produto Rascunho", packQtySnapshot: 1, quantity: 1, baseUnits: 1, unitPriceCents: 1000, totalCents: 1000 } });
    await run(); expect(invites()[0]!.html).not.toContain("Produto Rascunho");
    expect(links(invites()[0]!).size).toBe(1);
  });
});

describe("descadastro (decisão 4)", () => {
  it("1 clique: grava só o HMAC do e-mail, vale para TODOS os pedidos da pessoa e para os envios futuros; repetir é inofensivo", async () => {
    const a = await buyer(); const o1 = await order(a); await order(a);
    expect(await I.optOutReviewInvites(signOptOutToken(o1.orderId))).toBe(true);
    expect(await I.optOutReviewInvites(signOptOutToken(o1.orderId))).toBe(true);
    const rows = await db.reviewInviteOptout.findMany();
    expect(rows).toHaveLength(1); expect(rows[0]!.emailHash).toBe(emailOptOutHash(a.email)); expect(JSON.stringify(rows)).not.toContain(a.email);
    expect(await run()).toMatchObject({ invited: 0 }); expect(invites()).toHaveLength(0);
    expect(await db.auditLog.count({ where: { action: "review_invite.optout" } })).toBeGreaterThanOrEqual(1);
  });
  it("link adulterado, de pedido inexistente ou lixo: resposta igual e NADA gravado", async () => {
    const a = await buyer(); const o = await order(a);
    const t = signOptOutToken(o.orderId);
    for (const bad of [t.replace(o.orderId, randomUUID()), `${t}x`, "", "lixo", signOptOutToken(randomUUID())])
      expect(await I.optOutReviewInvites(bad)).toBe(false);
    expect(await db.reviewInviteOptout.count()).toBe(0);
  });
  it("o descadastro não derruba o link de avaliar que a pessoa já recebeu (só para de mandar e-mails)", async () => {
    const a = await buyer(); const o = await order(a, { guest: true }); await run();
    const tk = tokenOf(invites()[0]!);
    await I.optOutReviewInvites(signOptOutToken(o.orderId));
    expect((await I.createReviewByInvite(tk, { rating: 4, createKey: randomUUID() })).created).toBe(true);
  });
});

describe("avaliar pelo link (decisão 3) — quem comprou SEM conta também avalia", () => {
  const go = async (opts: { guest?: boolean } = {}) => { const a = await buyer(); const o = await order(a, { guest: opts.guest ?? true }); await run(); return { a, o, token: tokenOf(invites()[0]!) }; };

  it("pedido sem conta: o link do e-mail cria a avaliação 'Compra verificada' (pedido + data de entrega), publicada na hora, ligada ao cadastro do pedido", async () => {
    const { a, o, token } = await go();
    const view = await I.inviteReviewView(token);
    expect(view).toMatchObject({ state: "ok", orderNumber: String(o.orderNumber) });
    const r = await I.createReviewByInvite(token, { rating: 5, body: "Chegou bem embalada e funcionou de primeira.", createKey: randomUUID() });
    expect(r.created).toBe(true);
    const row = await db.productReview.findUniqueOrThrow({ where: { number: BigInt(r.number) } });
    expect(row).toMatchObject({ customerId: a.id, orderId: o.orderId, productId: ctx.productId, status: "published", rating: 5 });
    expect(row.deliveredAt.getTime()).toBeLessThan(Date.now());
    expect((await reviewSummary(slug)).count).toBe(1);
    expect(await db.productReviewInviteUse.count({ where: { orderId: o.orderId, productId: ctx.productId, reviewId: row.id } })).toBe(1);
  });
  it("pedido COM conta: o mesmo link funciona (e a avaliação aparece na conta); o fluxo antigo (conta) segue valendo", async () => {
    const { a, token } = await go({ guest: false });
    const r = await I.createReviewByInvite(token, { rating: 4, createKey: randomUUID() });
    expect(await R.listMyReviews(a.id)).toHaveLength(1); expect(r.created).toBe(true);
  });
  it("uso ÚNICO: clique duplo (mesma chave) devolve a mesma; outra tentativa com chave nova é recusada; depois de apagar, o link continua gasto", async () => {
    const { a, o, token } = await go(); const createKey = randomUUID();
    const [x, y] = await Promise.all([I.createReviewByInvite(token, { rating: 5, createKey }), I.createReviewByInvite(token, { rating: 5, createKey })]);
    expect(x.number).toBe(y.number);
    await expect(I.createReviewByInvite(token, { rating: 1, createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
    await R.removeMyReview(a.id, x.number);
    await expect(I.createReviewByInvite(token, { rating: 5, createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
    expect(await db.productReview.count({ where: { orderId: o.orderId, status: "published" } })).toBe(0);
    expect(await I.inviteReviewView(token)).toMatchObject({ state: "used" });
  });
  it("corrida: duas abas com chaves diferentes no mesmo link → só uma avaliação", async () => {
    const { o, token } = await go();
    const rs = await Promise.allSettled([I.createReviewByInvite(token, { rating: 5, createKey: randomUUID() }), I.createReviewByInvite(token, { rating: 2, createKey: randomUUID() })]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.productReview.count({ where: { orderId: o.orderId } })).toBe(1);
  });
  it("vencido (31 dias depois): recusado e nada criado", async () => {
    const { token } = await go();
    const later = new Date(Date.now() + 31 * DAY);
    await expect(I.createReviewByInvite(token, { rating: 5, createKey: randomUUID() }, later)).rejects.toMatchObject({ code: "validation" });
    expect(await I.inviteReviewView(token, later)).toMatchObject({ state: "expired" });
    expect(await db.productReview.count()).toBe(0);
  });
  it("adulterado: qualquer byte trocado → 'invalid' (cai no login) e nada criado", async () => {
    const { token } = await go(); const [o, p, e, m] = token.split(".");
    for (const t of [`${o}.${p}.${e}.${m!.slice(0, -1)}${m!.endsWith("A") ? "B" : "A"}`, `${randomUUID()}.${p}.${e}.${m}`, `${o}.${p}.${Number(e) + 1}.${m}`, "lixo", ""]) {
      expect(await I.inviteReviewView(t)).toMatchObject({ state: "invalid" });
      await expect(I.createReviewByInvite(t, { rating: 5, createKey: randomUUID() })).rejects.toBeTruthy();
    }
    expect(await db.productReview.count()).toBe(0);
  });
  it("de OUTRO pedido: token assinado para o pedido B e produto que só o pedido A tem não cria nada; token do pedido A não avalia por B", async () => {
    const { o } = await go(); const b = await buyer(); const ob = await order(b, { guest: true });
    const outro = await db.product.create({ data: { sku: "SO-A", name: "Só do A", slug: "so-do-a", status: "active", needsReview: false } as never });
    await db.orderItem.create({ data: { orderId: o.orderId, productId: outro.id, skuSnapshot: "SO-A", nameSnapshot: "Só do A", packQtySnapshot: 1, quantity: 1, baseUnits: 1, unitPriceCents: 1000, totalCents: 1000 } });
    const forged = signInviteToken(ob.orderId, outro.id, Date.now(), 30);                    // assinatura VÁLIDA, mas o produto não está no pedido B
    expect(await I.inviteReviewView(forged)).toMatchObject({ state: "unavailable" });
    await expect(I.createReviewByInvite(forged, { rating: 5, createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
    expect(await db.productReview.count()).toBe(0);
  });
  it("pedido cancelado/estornado/em devolução DEPOIS do e-mail: o link deixa de valer", async () => {
    for (const mutate of [
      (id: string) => db.order.update({ where: { id }, data: { status: "cancelled" } }),
      (id: string) => db.order.update({ where: { id }, data: { status: "refunded" } }),
      (id: string, c: string) => db.afterSalesRequest.create({ data: { orderId: id, customerId: c, type: "return", status: "open", reason: "changed_mind" } }),
    ]) {
      await db.productReview.deleteMany({}); await db.afterSalesRequest.deleteMany({}); await db.notificationDelivery.deleteMany({}); mail.sent = [];
      const a = await buyer(); const o = await order(a, { guest: true }); await run();
      await mutate(o.orderId, a.id);
      await expect(I.createReviewByInvite(tokenOf(invites()[0]!), { rating: 5, createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
    }
    expect(await db.productReview.count()).toBe(0);
  });
  it("avaliações desligadas: o link não cria nada; convite desligado: o link JÁ enviado continua valendo (só os envios param)", async () => {
    const { token } = await go();
    await setting(REVIEW_INVITES_SETTING, false);
    expect((await I.createReviewByInvite(token, { rating: 5, createKey: randomUUID() })).created).toBe(true);
    const { token: t2 } = await go();
    await setting(PRODUCT_REVIEWS_SETTING, false);
    await expect(I.createReviewByInvite(t2, { rating: 5, createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
  });
  it("moderação segue a regra de hoje: texto com telefone é recusado; nota inválida e campos extras do navegador também; nome 'Cliente da Infinity' vale", async () => {
    const { token } = await go();
    await expect(I.createReviewByInvite(token, { rating: 5, body: "me ligue 11 98765-4321", createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
    await expect(I.createReviewByInvite(token, { rating: 9, createKey: randomUUID() })).rejects.toBeTruthy();
    await expect(I.createReviewByInvite(token, { rating: 5, productId: ctx.productId, createKey: randomUUID() })).rejects.toBeTruthy();
    const r = await I.createReviewByInvite(token, { rating: 5, anonymous: "1", createKey: randomUUID() });
    expect((await db.productReview.findUniqueOrThrow({ where: { number: BigInt(r.number) } })).displayName).toBe("Cliente da Infinity");
    expect(await db.productReviewInviteUse.count()).toBe(1);                                  // as recusas não gastaram o link
  });
  it("o fluxo da conta NÃO mudou: pedido feito sem conta ainda não dá direito pela conta (R-87)", async () => {
    const a = await buyer(); await order(a, { guest: true });
    await expect(R.createReview(a.id, { productSlug: slug, rating: 5, createKey: randomUUID() })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("r230 — M-1: descadastro só por POST (scanner de e-mail não descadastra sozinho)", () => {
  const ctxOf = (token: string) => ({ params: Promise.resolve({ token }) });
  const post = (token: string, body = "List-Unsubscribe=One-Click") => OptOutRoute.POST(new Request("http://localhost:3000/api/avaliar/descadastro/x", { method: "POST", body }), ctxOf(token));

  it("ler (a página) NUNCA grava: ativo → ativo, e só o POST muda para 'feito'; adulterado = inválido", async () => {
    const a = await buyer(); const o = await order(a); const t = signOptOutToken(o.orderId);
    expect(await I.optOutStatus(t)).toBe("active"); expect(await I.optOutStatus(t)).toBe("active");
    expect(await db.reviewInviteOptout.count()).toBe(0);
    expect(await I.optOutReviewInvites(t)).toBe(true);
    expect(await I.optOutStatus(t)).toBe("done");
    expect(await I.optOutStatus(`${t}x`)).toBe("invalid"); expect(await I.optOutStatus("")).toBe("invalid");
  });
  it("a página do descadastro não chama a função que grava (só 'optOutStatus'); quem grava é a ação do botão e a rota POST", () => {
    const page = readFileSync("src/app/(storefront)/avaliar/nao-quero/[token]/page.tsx", "utf8");
    expect(page).not.toMatch(/optOutReviewInvites/); expect(page).toMatch(/optOutStatus/);
    expect(readFileSync("src/app/(storefront)/avaliar/actions.ts", "utf8")).toMatch(/confirmReviewOptOutAction/);
  });
  it("rota do 1 clique (RFC 8058): POST com o corpo do padrão descadastra (200); corpo errado = 400; adulterado = 404 — nada gravado nesses; GET só redireciona e NÃO grava", async () => {
    const a = await buyer(); const o = await order(a); const t = signOptOutToken(o.orderId);
    expect((await post(t, "outra coisa")).status).toBe(400);
    expect((await post(`${t}x`)).status).toBe(404); expect((await post(signOptOutToken(randomUUID()))).status).toBe(404);
    const g = await OptOutRoute.GET(new Request("http://localhost:3000/api/avaliar/descadastro/x"), ctxOf(t));
    expect(g.status).toBe(307); expect(g.headers.get("location")).toContain(`/avaliar/nao-quero/${t}`);
    expect(await db.reviewInviteOptout.count()).toBe(0);
    expect((await post(t)).status).toBe(200); expect((await post(t)).status).toBe(200);          // idempotente
    expect(await db.reviewInviteOptout.count()).toBe(1);
    expect(await run()).toMatchObject({ invited: 0 });
  });
  it("o e-mail traz List-Unsubscribe (endereço da rota POST) e List-Unsubscribe-Post; o link do corpo continua levando à página de confirmação", async () => {
    const a = await buyer(); await order(a); await run();
    const m = invites()[0] as { headers?: Record<string, string>; text: string };
    const base = publicBaseUrl()!;                                              // a mesma base que o código usa (no CI a porta não é a 3000)
    expect(m.headers?.["List-Unsubscribe"]).toBe(`<${base}/api/avaliar/descadastro/${/\/descadastro\/([A-Za-z0-9._-]+)>/.exec(m.headers?.["List-Unsubscribe"] ?? "")?.[1]}>`);
    expect(m.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.text).toMatch(/\/avaliar\/nao-quero\//);
  });
});

describe("r230 — M-2: descadastro não depende do segredo do servidor", () => {
  it("o código gravado é o SHA-256 (sem segredo); a linha ANTIGA (HMAC do #230) continua sendo respeitada", async () => {
    const a = await buyer(); const o = await order(a);
    await I.optOutReviewInvites(signOptOutToken(o.orderId));
    expect((await db.reviewInviteOptout.findMany()).map((r) => r.emailHash)).toEqual([emailOptOutHash(a.email)]);
    await db.reviewInviteOptout.deleteMany({});
    await db.reviewInviteOptout.create({ data: { emailHash: legacyEmailOptOutHash(a.email), createdAt: new Date() } });       // gravada pelo código antigo
    expect(await run()).toMatchObject({ invited: 0 }); expect(invites()).toHaveLength(0);
    expect(await I.optOutStatus(signOptOutToken(o.orderId))).toBe("done");
  });
  it("linha antiga também barra o envio já enfileirado (conferência na hora do envio)", async () => {
    const a = await buyer(); await order(a); mail.fail = true; await run(); mail.fail = false;
    await db.reviewInviteOptout.create({ data: { emailHash: legacyEmailOptOutHash(a.email), createdAt: new Date() } });
    await retryDeliveries(new Date(Date.now() + 3 * 3600_000)); expect(invites()).toHaveLength(0);
  });
});

describe("r230 — B-2: pedido feito SEM conta abre com 'Cliente da Infinity' já marcado (o nome do cadastro pode ser de outra pessoa)", () => {
  it("sem conta: defaultAnonymous = true; com conta: false", async () => {
    for (const guest of [true, false]) {
      mail.sent = []; await db.notificationDelivery.deleteMany({}); await db.order.updateMany({ data: { status: "cancelled" } });
      const a = await buyer(); await order(a, { guest }); await run();
      const v = await I.inviteReviewView(tokenOf(invites()[0]!));
      expect(v).toMatchObject({ state: "ok", defaultAnonymous: guest });
    }
  });
});
