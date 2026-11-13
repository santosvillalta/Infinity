/**
 * AVALIAÇÕES (PR 3 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.3, §5, §6, §7, §11), banco `_test`.
 * Só quem comprou COM A CONTA e recebeu (fonte única da entrega); uma por pessoa por produto; publica na hora (D-5); a equipe responde e só
 * pode ocultar o TEXTO com motivo da lista — a nota SEMPRE conta e nunca é mudada pela equipe (serviço + trigger); média igual na página e
 * no Google; convite único; o cliente edita/apaga a própria; exclusão da conta, cópia dos dados e guarda.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser, withPerms } from "./helpers/stage26";
import * as R from "@/modules/product-feedback/reviews.service";
import * as Inv from "@/modules/product-feedback/review-invites.service";
import { publicReviews, reviewSummary } from "@/modules/product-feedback/product-feedback.public-repo";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { REMOVED_TEXT } from "@/lib/anonymized-email";
import { executeAnonymization } from "@/modules/privacy/privacy-anonymize.service";
import { buildPrivacyExport } from "@/modules/privacy/privacy-export.service";
import { runRetention } from "@/modules/privacy/privacy-retention.service";
import { productJsonLd, type PublicProductForSeo } from "@/modules/seo/seo.service";
import { getPublicProductPage } from "@/modules/catalog/catalog.service";
import { PRODUCT_REVIEWS_SETTING, REVIEW_INVITES_SETTING, REVIEW_INVITES_SINCE_SETTING, productReviews as cfg, REVIEW_ANON_NAME } from "@config/product-feedback";
import type { SessionUser } from "@/modules/auth/rbac";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JsonLd } from "@/components/store/json-ld";
const { createElement } = React;
(globalThis as unknown as { React: typeof React }).React = React;

let agent: SessionUser; let slug = "";
const mail = new RecordingSender();
let n = 0;
const buyer = async (name = "Marcos Teixeira") => { const email = `comprador.av${++n}@exemplo.com`; const id = await customer(email); return { id, email, name }; };
/** pedido entregue pela conta; o checkout grava o nome do pedido no cadastro, então o nome da pessoa volta a ser o dela depois */
const delivered = async (b: { id: string; email: string; name: string }) => { const o = await orderFor(b.id, b.email, "delivered"); await db.customer.update({ where: { id: b.id }, data: { name: b.name } }); return o; };
const review = (customerId: string, extra: Record<string, unknown> = {}) =>
  R.createReview(customerId, { productSlug: slug, rating: 5, body: "Chegou bem embalada e funcionou de primeira.", createKey: randomUUID(), ...extra });
const byNumber = (num: string) => db.productReview.findUniqueOrThrow({ where: { number: BigInt(num) } });
const setFlag = (v: boolean) => db.setting.upsert({ where: { key: PRODUCT_REVIEWS_SETTING },
  create: { key: PRODUCT_REVIEWS_SETTING, value: v, type: "boolean", group: "storefront", label: "x" }, update: { value: v } });
/** R-218: o convite tem interruptor próprio (ligado "há muito tempo": os pedidos de teste são posteriores) */
const invitesOn = async () => { for (const [key, value, type] of [[REVIEW_INVITES_SETTING, true, "boolean"], [REVIEW_INVITES_SINCE_SETTING, new Date(Date.now() - 400 * 86_400_000).toISOString(), "string"]] as const)
  await db.setting.upsert({ where: { key }, create: { key, value, type, group: "storefront", label: "x" }, update: { value } }); };
const jsonLd = async () => productJsonLd((await getPublicProductPage(slug)) as unknown as PublicProductForSeo, null, null, await R.reviewsForJsonLd(slug)) as Record<string, unknown>;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  slug = (await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { slug: true } })).slug;
  agent = await staffUser("atendimento", "at.aval@x.test", "Ana Atendimento");
}, 180_000);
beforeEach(async () => { mail.sent = []; mail.fail = false; setEmailSenderForTests(mail); await setFlag(true); await db.productReview.deleteMany({}); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("PR 3 — quem pode avaliar", () => {
  it("interruptor desligado: não aceita avaliação, a loja e o Google não mostram nada", async () => {
    const b = await buyer(); await delivered(b);
    await review(b.id);
    await setFlag(false);
    await expect(review((await buyer()).id)).rejects.toMatchObject({ code: "validation" });
    expect((await reviewSummary(slug)).count).toBe(0);
    expect((await jsonLd()).aggregateRating).toBeUndefined();
  });

  it("só com o pedido ENTREGUE da própria conta: enviado (sem entrega) não; pedido de outra pessoa não; entregue sim", async () => {
    const a = await buyer(); await orderFor(a.id, a.email, "shipped");
    await expect(review(a.id)).rejects.toMatchObject({ code: "validation" });
    const other = await buyer(); await delivered(other);
    await expect(review(a.id)).rejects.toMatchObject({ code: "validation" });       // o pedido entregue é de OUTRA pessoa
    const r = await review(other.id);
    expect(await byNumber(r.number)).toMatchObject({ customerId: other.id, rating: 5, status: "published", displayName: "Marcos T." });
  });

  it("pedido feito SEM conta (mesmo e-mail) não dá direito; entrega há mais de 365 dias não; estornado depois de entregue pode (D-6)", async () => {
    const a = await buyer(); const o = await delivered(a);
    await db.order.update({ where: { id: o.orderId }, data: { placedWithoutAccount: true } });
    await expect(review(a.id)).rejects.toMatchObject({ code: "validation" });
    await db.order.update({ where: { id: o.orderId }, data: { placedWithoutAccount: false, deliveredAt: new Date(Date.now() - (cfg.windowDays + 5) * 86_400_000) } });
    await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: new Date(Date.now() - (cfg.windowDays + 5) * 86_400_000) } });
    await expect(review(a.id)).rejects.toMatchObject({ code: "validation" });
    const b = await buyer(); const ob = await delivered(b);
    await db.order.update({ where: { id: ob.orderId }, data: { status: "refunded" } });
    expect((await review(b.id)).created).toBe(true);
  });

  it("uma por pessoa por produto (mesmo comprando duas vezes); clique duplo = a mesma; produto/nota/campos extras do navegador recusados", async () => {
    const a = await buyer(); await delivered(a); await delivered(a);
    const createKey = randomUUID();
    const [r1, r2] = await Promise.all([review(a.id, { createKey }), review(a.id, { createKey })]);
    expect(r1.number).toBe(r2.number);
    await expect(review(a.id)).rejects.toMatchObject({ code: "validation" });
    await expect(review(a.id, { rating: 6 })).rejects.toBeInstanceOf(ZodError);
    await expect(review(a.id, { productId: ctx.productId })).rejects.toBeInstanceOf(ZodError);
    await expect(review(a.id, { status: "published" })).rejects.toBeInstanceOf(ZodError);
    expect(await db.productReview.count({ where: { customerId: a.id } })).toBe(1);
  });

  it("texto com telefone/link/palavrão recusado no envio; nome escolhido 'Cliente da Infinity'; nota sem texto aceita", async () => {
    const a = await buyer(); await delivered(a);
    await expect(review(a.id, { body: "Ótimo! Me chama no 11 98765-4321" })).rejects.toMatchObject({ code: "validation", field: "body" });
    const r = await review(a.id, { body: "", anonymous: "1", rating: 4 });
    expect(await byNumber(r.number)).toMatchObject({ body: null, displayName: REVIEW_ANON_NAME, rating: 4 });
  });

  it("limite de escritas por dia contado no BANCO", async () => {
    const a = await buyer(); await delivered(a);
    const r = await review(a.id); let row = await byNumber(r.number);
    for (let i = 1; i < cfg.rate.writesPerDayDb; i++) { R.resetReviewLimitersForTests(a.id); await R.editMyReview(a.id, { number: r.number, rating: (i % 5) + 1, body: "Editada.", version: row.version }); row = await byNumber(r.number); }
    R.resetReviewLimitersForTests(a.id);
    await expect(R.editMyReview(a.id, { number: r.number, rating: 3, body: "Mais uma.", version: row.version })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("PR 3 — loja, Google e a equipe", () => {
  it("resumo: média, total e barras; a loja devolve só os campos públicos; a média é a MESMA nos dados do Google", async () => {
    for (const rating of [5, 5, 4, 1]) { const b = await buyer(); await delivered(b); await review(b.id, { rating }); }
    const s = await reviewSummary(slug);
    expect(s).toMatchObject({ count: 4, average: 3.8, distribution: { 5: 2, 4: 1, 3: 0, 2: 0, 1: 1 } });
    const p = await publicReviews(slug);
    expect(Object.keys(p.items[0]!).sort()).toEqual(["body", "createdAt", "displayName", "edited", "hiddenReason", "rating", "reply", "replyAt"]);
    expect(JSON.stringify(p)).not.toMatch(/comprador\.av|customerId|orderId/);
    const ld = await jsonLd();
    expect(ld.aggregateRating).toMatchObject({ "@type": "AggregateRating", ratingValue: "3.8", ratingCount: 4, reviewCount: 4, bestRating: 5, worstRating: 1 });
    expect((ld.review as unknown[]).length).toBe(4);
    expect((await publicReviews(slug, { stars: 1 })).items.every((i) => i.rating === 1)).toBe(true);
  });

  it("sem avaliação: resumo vazio e NADA nos dados do Google (nunca nota inventada)", async () => {
    expect(await reviewSummary(slug)).toMatchObject({ count: 0, average: null });
    const ld = await jsonLd();
    expect(ld.aggregateRating).toBeUndefined(); expect(ld.review).toBeUndefined();
  });

  it("equipe: responde (só com a permissão); a resposta aparece; edição do cliente depois da resposta fica marcada", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { rating: 2, body: "Veio com firmware diferente." });
    let row = await byNumber(r.number);
    await expect(R.replyToReview(withPerms(["support.read"]), { id: row.id, reply: "Obrigado.", version: row.version })).rejects.toThrow();
    await R.replyToReview(agent, { id: row.id, reply: "Mandamos o passo a passo pelo atendimento.", version: row.version });
    row = await byNumber(r.number);
    R.resetReviewLimitersForTests(a.id);
    await R.editMyReview(a.id, { number: r.number, rating: 4, body: "Resolvido com a ajuda da equipe.", version: row.version });
    const item = (await publicReviews(slug)).items.find((i) => i.reply === "Mandamos o passo a passo pelo atendimento.");
    expect(item).toMatchObject({ rating: 4, edited: true, body: "Resolvido com a ajuda da equipe." });
  });

  it("ocultar SÓ o texto: só com motivo da lista; a nota continua na média; o cliente recebe o motivo sem o texto; dá para mostrar de novo", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { rating: 1, body: "Péssimo, me liga no fixo da firma." });
    let row = await byNumber(r.number);
    await expect(R.hideReviewText(agent, { id: row.id, reason: "nota_baixa", version: row.version })).rejects.toBeInstanceOf(ZodError);
    await R.hideReviewText(agent, { id: row.id, reason: "personal_data", version: row.version });
    const item = (await publicReviews(slug)).items[0]!;
    expect(item).toMatchObject({ rating: 1, body: null, hiddenReason: "dado pessoal" });
    expect((await reviewSummary(slug)).count).toBe(1);
    const m = mail.sent.filter((x) => x.to === a.email && /avaliação/.test(x.subject));   // os e-mails do pedido também vão para a pessoa
    expect(m).toHaveLength(1);
    expect(m[0].text).toContain("dado pessoal"); expect(m[0].text).not.toContain("fixo da firma");
    row = await byNumber(r.number);
    await R.showReviewText(agent, { id: row.id, version: row.version });
    expect((await publicReviews(slug)).items[0]!.body).toBe("Péssimo, me liga no fixo da firma.");
  });

  it("r175 M-1: texto oculto CONTINUA oculto quando o cliente edita (mesmo trocando o texto) até a equipe mostrar; a equipe fica sabendo", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { rating: 2, body: "Fala com o João da loja do centro." });
    let row = await byNumber(r.number);
    await R.hideReviewText(agent, { id: row.id, reason: "off_topic", version: row.version });
    expect(await R.hiddenTextEditedCount()).toBe(0);
    // só a nota (mesmo texto): continua oculto e NÃO acende o aviso da equipe (nada novo para conferir)
    row = await byNumber(r.number); R.resetReviewLimitersForTests(a.id);
    await R.editMyReview(a.id, { number: r.number, rating: 1, body: "Fala com o João da loja do centro.", version: row.version });
    expect(await R.hiddenTextEditedCount()).toBe(0);
    expect((await R.listReviewsForStaff(agent, { ver: "texto-oculto" })).items.find((i) => i.id === row.id)).toMatchObject({ editedAfterHidden: false });
    row = await byNumber(r.number); R.resetReviewLimitersForTests(a.id);
    await R.editMyReview(a.id, { number: r.number, rating: 3, body: "Fala com o João da loja do centro. Atualizei.", version: row.version });
    expect(await byNumber(r.number)).toMatchObject({ rating: 3, textHiddenReason: "off_topic" });
    expect((await publicReviews(slug)).items[0]).toMatchObject({ rating: 3, body: null });                      // a nota editada vale na hora
    const log = await db.auditLog.findFirst({ where: { action: "product_review.edited", entityId: row.id }, orderBy: { createdAt: "desc" } });
    expect(log?.after).toMatchObject({ textChangedWhileHidden: true });
    expect(JSON.stringify(log?.after)).not.toContain("João");                                                    // auditoria sem o texto
    expect(await R.hiddenTextEditedCount()).toBe(1);
    const item = (await R.listReviewsForStaff(agent, { ver: "texto-oculto" })).items.find((i) => i.id === row.id)!;
    expect(item).toMatchObject({ editedAfterHidden: true, body: "Fala com o João da loja do centro. Atualizei." });
    // "Manter oculto…": a equipe conferiu e ocultou de novo → o aviso apaga e o cliente recebe o motivo outra vez
    const before = mail.sent.length;
    row = await byNumber(r.number);
    await R.hideReviewText(agent, { id: row.id, reason: "off_topic", version: row.version });
    expect(await R.hiddenTextEditedCount()).toBe(0);
    expect(mail.sent.slice(before).filter((x) => x.to === a.email && /ocultado/.test(x.subject))).toHaveLength(1);
    row = await byNumber(r.number);
    await R.showReviewText(agent, { id: row.id, version: row.version });
    expect((await publicReviews(slug)).items[0]).toMatchObject({ body: "Fala com o João da loja do centro. Atualizei.", hiddenReason: null });
    expect(await R.hiddenTextEditedCount()).toBe(0);
  });

  it("r175 M-2: nome exibido passa pela checagem do texto público; caiu em alguma regra = 'Cliente da Infinity' (loja e Google)", async () => {
    expect(R.reviewDisplayName("Caralho Silva", false)).toBe(REVIEW_ANON_NAME);
    expect(R.reviewDisplayName("Ana Maria da Silva", false)).toBe("Ana S.");
    const a = await buyer("Porra Souza"); await delivered(a); const r = await review(a.id);
    expect((await byNumber(r.number)).displayName).toBe(REVIEW_ANON_NAME);
  });

  it("dados do Google: sem nome não entra na lista de avaliações (conta na média); depois de ocultar, o texto não vai e a nota fica", async () => {
    const a = await buyer(); await delivered(a); const ra = await review(a.id, { rating: 4, body: "Texto com nome escolhido." });
    const b = await buyer(); await delivered(b); await review(b.id, { rating: 2, body: "Texto sem nome.", anonymous: "1" });
    const c = await buyer(); await delivered(c); await review(c.id, { rating: 5, body: "" });                        // só a nota
    let ld = await jsonLd();
    // B-4 r176: ratingCount = todas as notas; reviewCount = avaliações com texto VISÍVEL
    expect(ld.aggregateRating).toMatchObject({ ratingCount: 3, reviewCount: 2 });
    expect((ld.review as { author: { name: string } }[]).map((x) => x.author.name)).toEqual(["Marcos T."]);
    const row = await byNumber(ra.number);
    await R.hideReviewText(agent, { id: row.id, reason: "off_topic", version: row.version });
    ld = await jsonLd();
    expect(ld.aggregateRating).toMatchObject({ ratingCount: 3, reviewCount: 1, ratingValue: "3.7" });
    // nenhum texto visível: reviewCount some (nunca 0); ratingCount continua
    const rb = await db.productReview.findFirstOrThrow({ where: { customerId: b.id } });
    await R.hideReviewText(agent, { id: rb.id, reason: "off_topic", version: rb.version });
    ld = await jsonLd();
    expect(ld.aggregateRating).toMatchObject({ ratingCount: 3 });
    expect(ld.aggregateRating).not.toHaveProperty("reviewCount");
    expect(ld.review).toBeUndefined();
    expect(JSON.stringify(ld)).not.toContain("Texto com nome escolhido");
  });

  it("dados do Google: texto com </script> não escapa do bloco JSON-LD", async () => {
    const a = await buyer(); await delivered(a);
    await review(a.id, { body: "Bom </script><script>alert(1)</script> produto" });
    const html = renderToStaticMarkup(createElement(JsonLd, { data: await jsonLd() }));
    expect(html.match(/<\/script>/gi)).toHaveLength(1);
    expect(html).not.toMatch(/<script>alert/i);
    // o componente sozinho, com o texto cru (sem a limpeza do serviço de SEO): o "<" vira <
    const raw = renderToStaticMarkup(createElement(JsonLd, { data: { reviewBody: "</script><script>alert(1)</script>" } }));
    expect(raw.match(/<\/script>/gi)).toHaveLength(1);
  });

  it("a NOTA nunca muda fora da edição do próprio cliente: o banco recusa (trigger); não há ação da equipe que apague avaliação", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { rating: 1 });
    await expect(db.productReview.update({ where: { number: BigInt(r.number) }, data: { rating: 5 } })).rejects.toThrow(/só muda pela edição do próprio cliente/);
    expect(Object.keys(R).filter((k) => /delete|destroy|createFor|setRating/i.test(k))).toEqual([]);
  });

  it("duas pessoas da equipe ao mesmo tempo: a segunda (versão antiga) é recusada", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id); const row = await byNumber(r.number);
    await R.replyToReview(agent, { id: row.id, reply: "Primeira.", version: row.version });
    await expect(R.replyToReview(agent, { id: row.id, reply: "Segunda.", version: row.version })).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("PR 3 — o cliente, o convite e a LGPD", () => {
  it("o cliente apaga a PRÓPRIA (sai da média; pode avaliar de novo); de outra pessoa = não encontrada", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id); const b = await buyer();
    await expect(R.removeMyReview(b.id, r.number)).rejects.toMatchObject({ code: "not_found" });
    await expect(R.editMyReview(b.id, { number: r.number, rating: 1, body: "x", version: 1 })).rejects.toMatchObject({ code: "not_found" });
    await R.removeMyReview(a.id, r.number);
    expect(await byNumber(r.number)).toMatchObject({ status: "removed", body: REMOVED_TEXT });
    expect((await reviewSummary(slug)).count).toBe(0);
    R.resetReviewLimitersForTests(a.id);
    expect((await review(a.id)).created).toBe(true);
  });

  it("produtos para avaliar: só os recebidos com a conta e ainda sem avaliação", async () => {
    const a = await buyer(); await delivered(a);
    expect((await R.reviewableProducts(a.id)).map((p) => p.productSlug)).toEqual([slug]);
    await review(a.id);
    expect(await R.reviewableProducts(a.id)).toEqual([]);
  });

  it("convite: UM por pedido, 7 dias depois da entrega; não repete; não vai a quem já avaliou; nada com o interruptor desligado", async () => {
    const a = await buyer(); const o = await delivered(a); const b = await buyer(); const ob = await delivered(b);
    const old = new Date(Date.now() - (cfg.inviteAfterDays + 1) * 86_400_000);
    for (const id of [o.orderId, ob.orderId]) { await db.order.update({ where: { id }, data: { deliveredAt: old } }); await db.shipment.updateMany({ where: { orderId: id }, data: { deliveredAt: old } }); }
    await review(b.id);
    await invitesOn(); await setFlag(false); await Inv.sendReviewInvites(new Date());
    expect(mail.sent.filter((m) => /avali/i.test(m.subject))).toHaveLength(0);
    await setFlag(true); await Inv.sendReviewInvites(new Date()); await Inv.sendReviewInvites(new Date());
    const inv = mail.sent.filter((m) => /Como foi sua compra/.test(m.subject));
    expect(inv.map((m) => m.to)).toEqual([a.email]);
  });

  it("convite: pedidos já convidados não travam a fila — os mais novos também recebem (lote de 1, 6 pedidos)", async () => {
    const old = new Date(Date.now() - (cfg.inviteAfterDays + 1) * 86_400_000);
    await invitesOn(); const emails: string[] = [];
    for (let i = 0; i < 6; i++) {
      const b = await buyer(); const o = await delivered(b); emails.push(b.email);
      await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: old } }); await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: old } });
    }
    for (let i = 0; i < 20 && (await Inv.sendReviewInvites(new Date(), 1)).invited; i++);
    const to = new Set(mail.sent.filter((m) => /Como foi sua compra/.test(m.subject)).map((m) => m.to));
    expect(emails.filter((e) => !to.has(e))).toEqual([]);
  });

  it("exclusão da conta: a avaliação fica SEM vínculo, como 'Cliente da Infinity', e continua na média (D-8); cópia dos dados inclui", async () => {
    const a = await buyer("Paula Souza"); const o = await delivered(a); const r = await review(a.id, { rating: 3 });
    // B-5 r175: a resposta da loja cita o nome da pessoa — na exclusão, o nome sai da resposta
    const rr = await byNumber(r.number);
    await R.replyToReview(agent, { id: rr.id, reply: "Obrigado, Paula Souza! PAULA, qualquer coisa chame o atendimento. Dona Souza, até mais.", version: rr.version });
    // a exclusão espera o prazo de arrependimento depois da entrega (regra da LGPD L3): entrega há 30 dias
    const old = new Date(Date.now() - 30 * 86_400_000);
    await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: old } }); await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: old } });
    const e = await buildPrivacyExport(a.email, new Date(), { view: "account" });
    expect(((e!.arquivo as unknown as { avaliacoes: { nota: number }[] }).avaliacoes)[0]).toMatchObject({ nota: 3 });
    // B-2 da revisão do #180: o operador vê quantas respostas perderam o nome; o sobrenome sozinho ("Dona Souza") também sai
    expect(await executeAnonymization({ email: a.email, operador: "Teste PR3", pedido: "PR3-1", identidade: "codigo-no-email-cadastrado" })).toMatchObject({ status: "done", counts: { respostasSemNome: 1 } });
    expect(await byNumber(r.number)).toMatchObject({ customerId: null, orderId: null, displayName: REVIEW_ANON_NAME, rating: 3, status: "published" });
    expect((await byNumber(r.number)).replyBody).toBe("Obrigado, cliente! cliente, qualquer coisa chame o atendimento. Dona cliente, até mais.");
    expect((await reviewSummary(slug)).count).toBe(1);
  });

  it("guarda (§6): texto OCULTO sai 24 meses depois de ocultado; o visível e a nota ficam", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { body: "Texto que será ocultado." });
    const b = await buyer(); await delivered(b); const r2 = await review(b.id, { body: "Texto visível que fica." });
    const row = await byNumber(r.number);
    await R.hideReviewText(agent, { id: row.id, reason: "off_topic", version: row.version });
    await db.productReview.update({ where: { id: row.id }, data: { textHiddenAt: new Date(Date.now() - 800 * 86_400_000), updatedAt: new Date() } });
    const prev = process.env.PRIVACY_RETENTION; process.env.PRIVACY_RETENTION = "on";
    try { await runRetention({}); } finally { process.env.PRIVACY_RETENTION = prev; }
    expect(await byNumber(r.number)).toMatchObject({ body: REMOVED_TEXT, rating: 5 });
    expect((await byNumber(r2.number)).body).toBe("Texto visível que fica.");
  });
});

describe("Acompanhamento — baixas das revisões r175 e r176", () => {
  it("B-1 r175: sem compra, quem martela o envio é barrado pela rajada ANTES das consultas da prova de compra", async () => {
    const a = await buyer();
    const msgs: string[] = [];
    for (let i = 0; i <= cfg.rate.perHour.max; i++) msgs.push(await review(a.id).then(() => "ok", (e: Error) => e.message));
    expect(msgs.slice(0, cfg.rate.perHour.max).every((m) => /Só quem comprou/.test(m))).toBe(true);
    expect(msgs[cfg.rate.perHour.max]).toMatch(/Muitas tentativas/);
  });

  it("B-1 r176 + M-2 r180: cliente APAGA o texto oculto → sem motivo pendurado na loja/conta/painel; ESCREVER de novo continua oculto e avisa a equipe", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { rating: 2, body: "Fala com o Zé do balcão." });
    let row = await byNumber(r.number);
    await R.hideReviewText(agent, { id: row.id, reason: "off_topic", version: row.version });
    row = await byNumber(r.number); R.resetReviewLimitersForTests(a.id);
    await R.editMyReview(a.id, { number: r.number, rating: 2, body: "", version: row.version });
    // o ocultar CONTINUA no banco (só a equipe desfaz); a leitura não mostra motivo de um texto que não existe
    expect(await byNumber(r.number)).toMatchObject({ body: null, textHiddenReason: "off_topic" });
    expect(await R.hiddenTextEditedCount()).toBe(0);
    expect((await publicReviews(slug)).items[0]).toMatchObject({ body: null, hiddenReason: null, rating: 2 });
    expect((await R.listMyReviews(a.id))[0]).toMatchObject({ body: null, hiddenReason: null });
    expect((await R.listReviewsForStaff(agent, {})).items.find((i) => i.id === row.id)).toMatchObject({ hiddenReason: null, editedAfterHidden: false });
    expect((await R.listReviewsForStaff(agent, { ver: "texto-oculto" })).items.some((i) => i.id === row.id)).toBe(false);
    const log = await db.auditLog.findFirst({ where: { action: "product_review.edited", entityId: row.id }, orderBy: { createdAt: "desc" } });
    expect(log?.after).toMatchObject({ textRemovedWhileHidden: true });
    // o atalho da r180: apagar e escrever de novo NÃO põe o texto no ar — fica oculto e acende o aviso
    row = await byNumber(r.number); R.resetReviewLimitersForTests(a.id);
    await R.editMyReview(a.id, { number: r.number, rating: 2, body: "Agora escrevo outra coisa.", version: row.version });
    expect((await publicReviews(slug)).items[0]).toMatchObject({ body: null, hiddenReason: "assunto fora do produto" });
    expect(await R.hiddenTextEditedCount()).toBe(1);
  });

  it("B-3 r176 (conferido): a hora do ocultar e a da auditoria vêm do MESMO relógio (o do app) — o aviso compara as duas sem desvio", async () => {
    const a = await buyer(); await delivered(a); const r = await review(a.id, { body: "Texto para ocultar." });
    const row = await byNumber(r.number);
    const t0 = Date.now();
    await R.hideReviewText(agent, { id: row.id, reason: "off_topic", version: row.version });
    const t1 = Date.now();
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "product_review.text_hidden", entityId: row.id } });
    const hiddenAt = (await byNumber(r.number)).textHiddenAt!.getTime();
    // as duas dentro da janela medida pelo relógio do app, e a auditoria (gravada depois) nunca antes do ocultar. B-1 da revisão do #180: com
    // banco e app na mesma máquina, um `now()` do banco também passaria aqui — a prova de fato é o código (`audit()` não passa `createdAt`; o
    // schema usa `@default(now())`, que o Prisma preenche no processo do app). Este teste pega a quebra óbvia (ordem/janela), não a sutil.
    for (const t of [hiddenAt, log.createdAt.getTime()]) { expect(t).toBeGreaterThanOrEqual(t0); expect(t).toBeLessThanOrEqual(t1); }
    expect(log.createdAt.getTime()).toBeGreaterThanOrEqual(hiddenAt);
  });

  it("B-4 r175: avaliação apagada pelo cliente perde conta, pedido e nome 90 dias depois (guarda); a recente e a publicada ficam", async () => {
    const a = await buyer(); await delivered(a); const r1 = await review(a.id); await R.removeMyReview(a.id, r1.number);
    const b = await buyer(); await delivered(b); const r2 = await review(b.id); await R.removeMyReview(b.id, r2.number);
    const c = await buyer(); await delivered(c); const r3 = await review(c.id);
    await db.productReview.update({ where: { number: BigInt(r1.number) }, data: { updatedAt: new Date(Date.now() - 120 * 86_400_000) } });
    const prev = process.env.PRIVACY_RETENTION; process.env.PRIVACY_RETENTION = "on";
    try { await runRetention({}); } finally { process.env.PRIVACY_RETENTION = prev; }
    expect(await byNumber(r1.number)).toMatchObject({ customerId: null, orderId: null, displayName: REVIEW_ANON_NAME, status: "removed" });
    expect(await byNumber(r2.number)).toMatchObject({ customerId: b.id, status: "removed" });
    expect(await byNumber(r3.number)).toMatchObject({ customerId: c.id, status: "published" });
  });

  it("B-9 r175 (a): produto despublicado — loja, resumo e Google não mostram as avaliações dele", async () => {
    const a = await buyer(); await delivered(a); await review(a.id, { body: "Visível enquanto o produto está à venda." });
    expect((await reviewSummary(slug)).count).toBe(1);
    await db.product.update({ where: { id: ctx.productId }, data: { status: "draft" } });
    try {
      expect((await reviewSummary(slug)).count).toBe(0);
      expect((await publicReviews(slug)).items).toEqual([]);
      expect(await R.reviewsForJsonLd(slug)).toBeNull();
    } finally { await db.product.update({ where: { id: ctx.productId }, data: { status: "active" } }); }
  });

  it("B-9 r175 (d): nome exibido — primeiro nome + inicial, só letras, limite de tamanho, vazio vira 'Cliente da Infinity'", () => {
    expect(R.reviewDisplayName("Ana", false)).toBe("Ana");
    expect(R.reviewDisplayName("ana maria da silva", false)).toBe("ana S.");
    expect(R.reviewDisplayName("João2 <b>Pé</b> ana@x.com", false)).not.toMatch(/[<>@0-9]/);
    expect(R.reviewDisplayName("", false)).toBe(REVIEW_ANON_NAME);
    expect(R.reviewDisplayName("1234 5678", false)).toBe(REVIEW_ANON_NAME);
    expect(R.reviewDisplayName("A".repeat(80) + " Souza", false).length).toBeLessThanOrEqual(33);
    expect(R.reviewDisplayName("Marcos Teixeira", true)).toBe(REVIEW_ANON_NAME);
  });

  it("B-9 r175 (e, f) + R-218: convite não vai a conta excluída; pedido feito sem conta AGORA recebe (link com token, R-218); o e-mail não leva nome, e-mail nem texto", async () => {
    await invitesOn();
    const old = new Date(Date.now() - (cfg.inviteAfterDays + 1) * 86_400_000);
    const setOld = async (orderId: string) => { await db.order.update({ where: { id: orderId }, data: { deliveredAt: old } }); await db.shipment.updateMany({ where: { orderId }, data: { deliveredAt: old } }); };
    const ok = await buyer("Bianca Moreira"); await setOld((await delivered(ok)).orderId);
    const gone = await buyer(); await setOld((await delivered(gone)).orderId); await db.customer.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    const guest = await buyer(); const og = await delivered(guest); await setOld(og.orderId); await db.order.update({ where: { id: og.orderId }, data: { placedWithoutAccount: true } });
    for (let i = 0; i < 20 && (await Inv.sendReviewInvites(new Date(), 50)).invited; i++);
    const inv = mail.sent.filter((m) => /Como foi sua compra/.test(m.subject));
    expect(inv.some((m) => m.to === ok.email)).toBe(true);
    expect(inv.some((m) => m.to === gone.email)).toBe(false);
    expect(inv.some((m) => m.to === guest.email)).toBe(true);                                  // R-218 (antes: nunca — R-87 vale para AVALIAR PELA CONTA, não para o convite)
    const m = inv.find((x) => x.to === ok.email)!;
    expect(`${m.subject} ${m.text} ${m.html ?? ""}`).not.toMatch(/Bianca|Moreira|comprador\.av/);
  });
});
