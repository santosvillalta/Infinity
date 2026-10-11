/**
 * Revisão independente do trilho do orçamento (10/10/2026) — correções com prova:
 *  A1 conversão em pedido lia itens/preços FORA da transação e sem trava: edição concorrente gerava pedido ≠ orçamento;
 *  A2 pedido de orçamento PÚBLICO sem limite (inundação do painel e texto plantado na lista do e-mail de outra pessoa) —
 *     cota de CRIAÇÃO (só pedido válido conta) + teto de TENTATIVAS (custo de validar; revisão de f2d9caa);
 *  A4 permissão em cookie: entrada forjada com prazo maior escondia a permissão válida (deduplicava antes da assinatura);
 *  A5 ações do painel aceitavam requisição sem o estado visto (`from`) — agora falham fechadas.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { customerAccount } from "@config/customer-account";
import { quoteRequestRate } from "@config/quotes";
import { ISSUE_CODES } from "@config/maintenance";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import * as Q from "@/modules/quotes/quotes.service";
import { addQuoteGrant, grantMatches } from "@/modules/quotes/quote-access";
import { seenQuoteStatus } from "@/modules/quotes/quote-admin-input";
import { requestPublicMaintenance } from "@/modules/quotes/maintenance.service";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000007f1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pixId = ""; let off100 = "";
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
const endereco = (email: string) => ({ name: "Cliente Revisão", email, phone: "11988887777",
  address: { zip: "01310-100", street: "Rua Exemplo", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
/** registros de "recusado por limite" do pedido público para este e-mail (o registro guarda só o hash curto) */
const recusas = async (email: string) => {
  const fp = createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 16);
  return (await db.auditLog.findMany({ where: { action: "quote.request.rate_limited" } })).filter((r) => (r.after as { emailSha256?: string } | null)?.emailSha256 === fp);
};
/** sessões esperando uma trava que ESTA sessão (pid) segura — não conta espera de nenhum outro processo no banco */
const blockedBy = async (pid: number) => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)[0]!.n;

/** orçamento só de catálogo, precificado, enviado e ACEITO (o aceite em si é coberto pelas suítes do SEC-01) */
async function aceito(email: string) {
  const r = await Q.requestQuote({ name: "Cliente Revisão", email, phone: "(11) 98888-7777", items: [{ offerId: off100, quantity: 2 }], idempotencyKey: crypto.randomUUID() });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
  await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 0, validUntil: futuro() }, { expectedFrom: "in_progress" });
  await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
  await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, { customerEmail: email }, { ip: `rf-${r.quoteId}` });   // R-102: grava a foto do aceite
  return r.quoteId;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  pixId = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pixId, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pixId }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pixId, { url: "/uploads/x.jpg", alt: "x" });
  await updateProduct(admin, pixId, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pixId, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pixId, "active");
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("A1 — conversão em pedido trava o orçamento e lê os itens dentro da transação", () => {
  it("edição de preço concorrente: o pedido nunca sai com valores diferentes do orçamento", async () => {
    const quoteId = await aceito("a1@exemplo.com");
    const item = (await db.quoteItem.findFirstOrThrow({ where: { quoteId } }));
    // segura a linha do PRODUTO: a conversão para esperando o estoque (depois de ler o orçamento)
    let locked!: () => void; const isLocked = new Promise<void>((r) => (locked = r));
    let release!: () => void; const mayRelease = new Promise<void>((r) => (release = r));
    let holderPid = 0;
    const holder = db.$transaction(async (tx) => {
      holderPid = (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid;
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${pixId}::uuid FOR UPDATE`; locked(); await mayRelease;
    }, { timeout: 20_000 });
    await isLocked;
    const conv = Q.convertQuoteToOrder(admin, quoteId, endereco("a1@exemplo.com")).then((v) => ({ ok: true as const, v }), (e: Error) => ({ ok: false as const, e }));
    for (let k = 0; k < 250 && (await blockedBy(holderPid)) === 0; k++) await new Promise((r) => setTimeout(r, 20));
    expect(await blockedBy(holderPid), "a conversão precisa estar esperando a trava do produto").toBeGreaterThan(0);
    // outro atendente, com a tela ATUALIZADA ("aceito"), baixa o preço para 1 centavo enquanto a conversão espera
    const edit = Q.updateQuoteItem(admin, item.id, { unitPriceCents: 1 }, { expectedFrom: "accepted" }).then(() => "editou", (e: Error) => `recusada: ${e.message}`);
    const settled = await Promise.race([edit.then(() => true), new Promise<false>((r) => setTimeout(() => r(false), 800))]);
    release(); await holder;
    const r = await conv; const e = await edit;
    expect(r.ok, r.ok ? "" : String((r as { e: Error }).e)).toBe(true);
    const order = await db.order.findUniqueOrThrow({ where: { quoteId }, include: { items: true } });
    const quote = await db.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { items: true } });
    // a verdade financeira coincide: pedido = orçamento (itens e total)
    expect(order.items.map((i) => i.unitPriceCents)).toEqual(quote.items.map((i) => i.unitPriceCents));
    expect(order.totalCents).toBe(quote.totalCents);
    // a edição esperou a conversão (não terminou antes) e, ao seguir, encontrou o orçamento já convertido
    expect(settled).toBe(false);
    expect(e).toMatch(/^recusada/);
    expect(quote.status).toBe("converted");
  });

  it("converter de novo (clique duplo / outra aba) devolve o MESMO pedido", async () => {
    const quoteId = await aceito("a1b@exemplo.com");
    const [x, y] = await Promise.all([Q.convertQuoteToOrder(admin, quoteId, endereco("a1b@exemplo.com")), Q.convertQuoteToOrder(admin, quoteId, endereco("a1b@exemplo.com"))]);
    expect(x.orderId).toBe(y.orderId);
    expect(await db.order.count({ where: { quoteId } })).toBe(1);
  });
});

describe("A2 — pedido de orçamento público tem limite por e-mail e por IP confiável", () => {
  it("por e-mail: passa até o limite, depois recusa; outro e-mail segue livre", () => {
    Q.resetPublicQuoteRequestLimitsForTests(null, "vitima@exemplo.com"); Q.resetPublicQuoteRequestLimitsForTests(null, "outra@exemplo.com");
    const max = quoteRequestRate.perEmail.max;
    for (let i = 0; i < max; i++) expect(Q.allowPublicQuoteRequest("Vitima@Exemplo.com ", null)).toBe(true);
    expect(Q.allowPublicQuoteRequest("vitima@exemplo.com", null)).toBe(false);          // normalizado: mesma caixa
    expect(Q.allowPublicQuoteRequest("outra@exemplo.com", null)).toBe(true);
  });
  it("por IP: muitos e-mails diferentes do mesmo IP param no limite do IP", () => {
    Q.resetPublicQuoteRequestLimitsForTests("203.0.113.9"); Q.resetPublicQuoteRequestLimitsForTests("203.0.113.10");
    const max = quoteRequestRate.perIp.max;
    for (let i = 0; i < max; i++) expect(Q.allowPublicQuoteRequest(`x${i}@exemplo.com`, "203.0.113.9")).toBe(true);
    expect(Q.allowPublicQuoteRequest("mais.um@exemplo.com", "203.0.113.9")).toBe(false);
    expect(Q.allowPublicQuoteRequest("mais.um@exemplo.com", "203.0.113.10")).toBe(true);
  });
  it("pedido pela loja: reenvio do mesmo pedido e formulário inválido não gastam a cota de criação; acima do limite nada é gravado", async () => {
    const email = "cota@exemplo.com"; Q.resetPublicQuoteRequestLimitsForTests(null, email);
    const pedido = (idempotencyKey: string = crypto.randomUUID()) => ({ name: "Cliente Cota", email, phone: "(11) 98888-7777", items: [{ offerId: off100, quantity: 1 }], idempotencyKey });
    const key = crypto.randomUUID();
    const first = await Q.requestPublicQuote(pedido(key), { ip: null });
    for (let i = 0; i < 3; i++) expect((await Q.requestPublicQuote(pedido(key), { ip: null })).quoteId).toBe(first.quoteId);   // reenvio
    for (let i = 0; i < 3; i++) await expect(Q.requestPublicQuote({ ...pedido(), phone: "1" }, { ip: null })).rejects.toThrow();  // inválido
    for (let i = 1; i < quoteRequestRate.perEmail.max; i++) await Q.requestPublicQuote(pedido(), { ip: null });
    expect(await db.quote.count({ where: { email } })).toBe(quoteRequestRate.perEmail.max);
    await expect(Q.requestPublicQuote(pedido(), { ip: null })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    expect(await db.quote.count({ where: { email } })).toBe(quoteRequestRate.perEmail.max);
  });
  it("foto recusada e produto indisponível NÃO gastam a cota de criação; esgotada, a recusa diz o tempo real e o reenvio do mesmo pedido ainda devolve o número", async () => {
    const email = "cota.validacao@exemplo.com"; Q.resetPublicQuoteRequestLimitsForTests(null, email);
    const max = quoteRequestRate.perEmail.max;
    const invalidos = max + 1;                         // mais recusas que a cota: se contassem na criação, as gravações abaixo parariam
    expect(invalidos + max + 2, "o roteiro cabe no teto de TENTATIVAS por e-mail").toBeLessThanOrEqual(quoteRequestRate.attemptsPerEmail.max);
    const manutencao = (photos: { bytes: Buffer }[], idempotencyKey: string = crypto.randomUUID()) =>
      requestPublicMaintenance({ issues: [ISSUE_CODES[0]], contact: { name: "Cliente Cota", phone: "11988887777", email }, idempotencyKey }, photos, { ip: null });
    for (let i = 0; i < Math.ceil(invalidos / 2); i++) await expect(manutencao([{ bytes: Buffer.from("<svg onload=alert(1)>") }])).rejects.toThrow(/não é uma imagem válida/);
    for (let i = 0; i < Math.floor(invalidos / 2); i++)
      await expect(Q.requestPublicQuote({ name: "Cliente Cota", email, phone: "(11) 98888-7777", items: [{ offerId: crypto.randomUUID(), quantity: 1 }], idempotencyKey: crypto.randomUUID() }, { ip: null }))
        .rejects.toThrow(/não está mais disponível/);
    const first = crypto.randomUUID();
    const criado = await manutencao([], first);
    expect(criado.reused).toBe(false);                                                // a cota de criação continua inteira
    for (let i = 1; i < max; i++) expect((await manutencao([])).reused).toBe(false);
    const err = await manutencao([]).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Q.QuoteRateLimitedError);
    expect((err as Error).message).toMatch(/Tente de novo em \d+ min/);              // janela de 1 h: nunca "alguns minutos"
    // resposta perdida com a cota cheia: o reenvio do MESMO pedido devolve o número, sem gravar de novo
    expect(await manutencao([], first)).toMatchObject({ reused: true, quoteNumber: criado.quoteNumber });
    expect(await db.quote.count({ where: { email } })).toBe(max);
    // a recusa por cota de criação ficou registrada uma vez (a equipe enxerga), sem o e-mail em claro
    const r = await recusas(email);
    expect(r).toHaveLength(1);
    expect(r[0]!.after).toMatchObject({ limit: "criacao", by: "email" });
    expect(JSON.stringify(r[0])).not.toContain(email);
  });
  it("TENTATIVAS têm teto por IP: envio que falha na validação conta; esgotadas, a recusa vem antes da validação", async () => {
    const ip = "203.0.113.77"; Q.resetPublicQuoteRequestLimitsForTests(ip); Q.resetPublicQuoteRequestLimitsForTests("203.0.113.78");
    const max = quoteRequestRate.attemptsPerIp.max;
    // item sem descrição no FIM: o servidor consulta o produto válido e só então recusa — é esse custo que o teto limita
    const invalido = (i: number) => ({ name: "Cliente Custo", email: `custo.ip${i}@exemplo.com`, phone: "(11) 98888-7777",
      items: [{ offerId: off100, quantity: 1 }, { description: "x", quantity: 1 }], idempotencyKey: crypto.randomUUID() });
    for (let i = 0; i < max; i++) await expect(Q.requestPublicQuote(invalido(i), { ip })).rejects.toThrow(/Descreva o item desejado/);
    const err = await Q.requestPublicQuote(invalido(max), { ip }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Q.QuoteRateLimitedError);                            // a mensagem do limite, não a do item: nem validou
    expect((err as Error).message).toMatch(/Tente de novo em \d+ min/);
    await expect(Q.requestPublicQuote(invalido(max + 1), { ip: "203.0.113.78" })).rejects.toThrow(/Descreva o item desejado/);  // outra origem segue livre
    expect(await db.quote.count({ where: { email: { startsWith: "custo.ip" } } })).toBe(0);
    // mais recusas do mesmo IP: o registro continua ÚNICO na janela (o atacante não enche a auditoria)
    for (let i = 0; i < 3; i++) await expect(Q.requestPublicQuote(invalido(max + 2 + i), { ip })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    const porIp = await db.auditLog.findMany({ where: { action: "quote.request.rate_limited", ip } });
    expect(porIp).toHaveLength(1);
    expect(porIp[0]!.after).toMatchObject({ limit: "tentativas", by: "ip" });
  });
  it("TENTATIVAS têm teto por e-mail: esgotadas, nem o reenvio de um pedido já gravado passa; a recusa fica registrada uma vez", async () => {
    const email = "custo.email@exemplo.com"; Q.resetPublicQuoteRequestLimitsForTests(null, email);
    const max = quoteRequestRate.attemptsPerEmail.max;
    const pedido = (items: object[], idempotencyKey: string = crypto.randomUUID()) => ({ name: "Cliente Custo", email, phone: "(11) 98888-7777", items, idempotencyKey });
    const key = crypto.randomUUID();
    expect((await Q.requestPublicQuote(pedido([{ offerId: off100, quantity: 1 }], key), { ip: null })).reused).toBe(false);   // tentativa 1
    for (let i = 1; i < max; i++) await expect(Q.requestPublicQuote(pedido([{ description: "x", quantity: 1 }]), { ip: null })).rejects.toThrow(/Descreva o item desejado/);
    // esgotadas: o reenvio (que devolveria o número) é recusado — a recusa vem antes da consulta de reenvio ao banco
    await expect(Q.requestPublicQuote(pedido([{ offerId: off100, quantity: 1 }], key), { ip: null })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    expect(await db.quote.count({ where: { email } })).toBe(1);
    // quem tranca o e-mail de outra pessoa deixa rastro: 1 registro por janela, sem o e-mail em claro
    await expect(Q.requestPublicQuote(pedido([{ description: "x", quantity: 1 }]), { ip: null })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    const r = await recusas(email);
    expect(r).toHaveLength(1);
    expect(r[0]!.after).toMatchObject({ limit: "tentativas", by: "email" });
    expect(JSON.stringify(r[0])).not.toContain(email);
  });
  it("manutenção pela loja conta na MESMA cota (é um orçamento)", async () => {
    const email = "cota.manutencao@exemplo.com"; Q.resetPublicQuoteRequestLimitsForTests(null, email);
    for (let i = 0; i < quoteRequestRate.perEmail.max; i++) expect(Q.allowPublicQuoteRequest(email, null)).toBe(true);
    const pedido = { issues: [ISSUE_CODES[0]], contact: { name: "Cliente Cota", phone: "11988887777", email }, idempotencyKey: crypto.randomUUID() };
    await expect(requestPublicMaintenance(pedido, [], { ip: null })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    expect(await db.quote.count({ where: { email } })).toBe(0);
  });
});

describe("A4 — permissão de orçamento em cookie: entrada forjada não esconde a válida", () => {
  it("válida continua valendo ao lado de uma forjada com prazo maior; forjada sozinha não vale", () => {
    const quote = { id: crypto.randomUUID(), email: "dono@exemplo.com" };
    const valid = addQuoteGrant(undefined, quote.id, quote.email);
    const [, exp] = valid.split(".");
    const forged = `${quote.id}.${Number(exp) + 10}.${"x".repeat(43)}`;
    expect(grantMatches(`${forged},${valid}`, quote)).toBe(true);
    expect(grantMatches(`${valid},${forged}`, quote)).toBe(true);
    expect(grantMatches(forged, quote)).toBe(false);
    expect(grantMatches(valid, { ...quote, email: "outro@exemplo.com" })).toBe(false);   // troca de destinatário revoga
    expect(addQuoteGrant(`${forged},${valid}`, crypto.randomUUID(), "x@exemplo.com").split(",").length).toBeLessThanOrEqual(customerAccount.quoteAccess.maxQuotes);
  });
});

describe("A5 — ação do painel sem o estado visto falha fechada", () => {
  it("sem `from` → conflito (recarregar); com `from` → repassa o estado visto", () => {
    const fd = new FormData();
    expect(() => seenQuoteStatus(fd)).toThrow(/Recarregue/);
    fd.set("from", "accepted");
    expect(seenQuoteStatus(fd)).toEqual({ expectedFrom: "accepted" });
    fd.set("from", "status_inventado");
    expect(() => seenQuoteStatus(fd)).toThrow(/Recarregue/);
  });
});
