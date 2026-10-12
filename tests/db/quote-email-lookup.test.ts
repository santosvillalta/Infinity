/**
 * SEC-01B — consulta de orçamentos SÓ pelo e-mail: código `quote_list` → sessão de consulta (banco, revogável, com prazo)
 * → lista dos orçamentos cujo e-mail ATUAL é o da sessão. Mantém o que o SEC-01 garante (resposta neutra, emissão em
 * segundo plano, 5 tentativas, uso único, um código ativo por escopo, caminho uniforme e durável, IDOR, interruptor) e
 * a compatibilidade com a permissão por orçamento e os códigos `quote_access` do SEC-01. Banco `_test`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { customerAccount } from "@config/customer-account";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Q from "@/modules/quotes/quotes.service";
import { addQuoteGrant } from "@/modules/quotes/quote-access";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000005e4", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const sent: EmailMessage[] = [];
const flush = async () => { await Auth.settleQuoteCodeIssuesForTests(); await new Promise((r) => setTimeout(r, 30)); };
const codes = (to: string) => sent.filter((m) => m.to === to && /código/.test(m.subject)).map((m) => /\b(\d{6})\b/.exec(m.text)![1]!);
const lastCode = (to: string) => codes(to).at(-1) ?? null;
const other = (c: string) => (c === "000000" ? "111111" : "000000");
let off100 = ""; let seq = 0;
const ip = () => `203.0.114.${(seq++ % 250) + 1}`;

async function quote(email: string, status: "sent" | "new_" = "sent") {
  const r = await Q.requestQuote({ name: "Cliente Lista", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
  if (status === "sent") {
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 0, validUntil: new Date(Date.now() + 5 * 86_400_000) });   // R-73(e)
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  }
  return { id: r.quoteId, numero: r.quoteNumber };
}
async function session(email: string) {
  Auth.resetCustomerAuthLimitsForTests("_", email);
  expect(await Auth.requestQuoteListCode({ email }, { ip: null })).toEqual({ status: "sent" }); await flush();
  const v = await Auth.verifyQuoteListCode({ email, code: lastCode(email) }, { ip: null });
  if (!v.ok) throw new Error("código não validou");
  return v.token;
}
const viewer = async (token: string) => ({ viewerEmail: await Auth.resolveQuoteViewerSession(token) });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix.id, { url: "/uploads/x.jpg", alt: "x" });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 1000 });
  await setProductStatus(admin, pix.id, "active");
});
beforeEach(() => { sent.length = 0; });
afterEach(() => { env.QUOTE_PUBLIC_ACCESS = "open"; });
afterAll(async () => { setEmailSenderForTests(null); await db.$disconnect(); });

describe("SEC-01B — código só pelo e-mail", () => {
  it("resposta neutra: e-mail com e sem orçamento recebem a MESMA resposta; só quem tem orçamento recebe e-mail", async () => {
    await quote("tem.orcamento@exemplo.com");
    await flush(); sent.length = 0;                                   // B-10: o envio já mandou o aviso "pronto"; aqui contam só os códigos
    Auth.resetCustomerAuthLimitsForTests("_", "tem.orcamento@exemplo.com"); Auth.resetCustomerAuthLimitsForTests("_", "sem.orcamento@exemplo.com");
    const a = await Auth.requestQuoteListCode({ email: "tem.orcamento@exemplo.com" }, { ip: null });
    const b = await Auth.requestQuoteListCode({ email: "sem.orcamento@exemplo.com" }, { ip: null });
    expect(a).toEqual(b); expect(a).toEqual({ status: "sent" });
    await flush();
    expect(sent.map((m) => m.to)).toEqual(["tem.orcamento@exemplo.com"]);
    expect(sent[0]!.subject).not.toMatch(/\d{6}/);
    expect(sent[0]!.text).toMatch(/ver seus orçamentos/);
    expect(await db.customerAccessCode.count({ where: { email: "sem.orcamento@exemplo.com" } })).toBe(0);
    expect(await Auth.requestQuoteListCode({ email: "não é e-mail" }, { ip: null })).toEqual({ status: "invalid" });
  });

  it("código certo → sessão que lista TODOS os orçamentos do e-mail, e só os dele (sem e-mail, notas ou custo)", async () => {
    const a1 = await quote("lista@exemplo.com"); const a2 = await quote("lista@exemplo.com", "new_"); const outro = await quote("outra.pessoa@exemplo.com");
    const token = await session("lista@exemplo.com");
    const lista = await Q.listCustomerQuotes(await viewer(token));
    expect(lista.map((q) => q.id).sort()).toEqual([a1.id, a2.id].sort());
    expect(lista.map((q) => q.id)).not.toContain(outro.id);
    const json = JSON.stringify(lista);
    for (const k of ["email", "lista@exemplo.com", "adminNotes", "customerId", "unitCost"]) expect(json).not.toContain(k);
    // a sessão grava só o SHA-256 do token
    const row = await db.quoteViewerSession.findFirstOrThrow({ where: { email: "lista@exemplo.com" } });
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/); expect(row.tokenHash).not.toContain(token);
  });

  it("código errado, expirado, consumido (replay) e esgotado (5 tentativas) não abrem; só o último código vale", async () => {
    await quote("codigo.lista@exemplo.com"); const e = "codigo.lista@exemplo.com";
    Auth.resetCustomerAuthLimitsForTests("_", e);
    await Auth.requestQuoteListCode({ email: e }, { ip: null }); await flush(); const c1 = lastCode(e)!;
    expect((await Auth.verifyQuoteListCode({ email: e, code: other(c1) }, { ip: null })).ok).toBe(false);
    expect((await Auth.verifyQuoteListCode({ email: e, code: c1 }, { ip: null })).ok).toBe(true);
    expect((await Auth.verifyQuoteListCode({ email: e, code: c1 }, { ip: null })).ok).toBe(false);          // uso único
    await Auth.requestQuoteListCode({ email: e }, { ip: null }); await flush(); const velho = lastCode(e)!;
    await Auth.requestQuoteListCode({ email: e }, { ip: null }); await flush(); const novo = lastCode(e)!;
    if (velho !== novo) expect((await Auth.verifyQuoteListCode({ email: e, code: velho }, { ip: null })).ok).toBe(false);
    expect(await db.customerAccessCode.count({ where: { email: e, purpose: "quote_list", consumedAt: null } })).toBe(1);
    for (let k = 0; k < customerAccount.code.maxAttempts; k++) expect((await Auth.verifyQuoteListCode({ email: e, code: other(novo) }, { ip: null })).ok).toBe(false);
    expect((await Auth.verifyQuoteListCode({ email: e, code: novo }, { ip: null })).ok).toBe(false);       // esgotado
    Auth.resetCustomerAuthLimitsForTests("_", e);
    await Auth.requestQuoteListCode({ email: e }, { ip: null }); await flush();
    await db.customerAccessCode.updateMany({ where: { email: e, purpose: "quote_list", consumedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await Auth.verifyQuoteListCode({ email: e, code: lastCode(e) }, { ip: null })).ok).toBe(false); // expirado
  });

  it("código de um e-mail não vale para outro; código de ORÇAMENTO (quote_access) não abre a lista e vice-versa", async () => {
    const q = await quote("dono.lista@exemplo.com"); await quote("intruso.lista@exemplo.com");
    Auth.resetCustomerAuthLimitsForTests("_", "dono.lista@exemplo.com");
    await Auth.requestQuoteListCode({ email: "dono.lista@exemplo.com" }, { ip: null }); await flush();
    const c = lastCode("dono.lista@exemplo.com")!;
    expect((await Auth.verifyQuoteListCode({ email: "intruso.lista@exemplo.com", code: c }, { ip: null })).ok).toBe(false);
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "dono.lista@exemplo.com", code: c }, { ip: null })).ok).toBe(false);
    Auth.resetCustomerAuthLimitsForTests("_", "dono.lista@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "dono.lista@exemplo.com" }, { ip: null }); await flush();
    expect((await Auth.verifyQuoteListCode({ email: "dono.lista@exemplo.com", code: lastCode("dono.lista@exemplo.com") }, { ip: null })).ok).toBe(false);
  });

  it("emissões concorrentes deixam 1 código ativo; limites por e-mail e por IP valem (compartilhados com pedido/orçamento)", async () => {
    const e = "concorrente.lista@exemplo.com"; await quote(e); Auth.resetCustomerAuthLimitsForTests("_", e);
    await Promise.all([1, 2, 3].map(() => Auth.requestQuoteListCode({ email: e }, { ip: null }))); await flush();
    expect(await db.customerAccessCode.count({ where: { email: e, purpose: "quote_list", consumedAt: null } })).toBe(1);
    expect(await Auth.requestQuoteListCode({ email: e }, { ip: null })).toEqual({ status: "limited" });
    const i = ip(); Auth.resetCustomerAuthLimitsForTests(i);
    for (let k = 0; k < customerAccount.rate.requestPerIp.max; k++) await Auth.requestQuoteListCode({ email: `varre.lista${k}@exemplo.com` }, { ip: i });
    expect(await Auth.requestQuoteListCode({ email: "mais.lista@exemplo.com" }, { ip: i })).toEqual({ status: "limited" });
    const j = ip(); Auth.resetCustomerAuthLimitsForTests(j);
    for (let k = 0; k < customerAccount.rate.verifyPerIp.max; k++) await Auth.verifyQuoteListCode({ email: `x${k}@exemplo.com`, code: "123456" }, { ip: j });
    expect(await Auth.verifyQuoteListCode({ email: e, code: "123456" }, { ip: j })).toEqual({ ok: false, reason: "limited" });
    await flush();
  });
});

describe("SEC-01B — sessão de consulta: autorização, revogação, IDOR", () => {
  it("responder pela sessão: aceita o próprio (auditoria via email); orçamento de OUTRO e-mail = inexistente", async () => {
    const meu = await quote("responde@exemplo.com"); const alheio = await quote("alheio@exemplo.com");
    const acc = await viewer(await session("responde@exemplo.com"));
    expect(await Q.respondToQuote({ quoteId: meu.id, accept: true, seenValues: await seen(meu.id) }, acc, { ip: ip() })).toEqual({ status: "accepted", changed: true });
    expect((await db.auditLog.findFirstOrThrow({ where: { entityId: meu.id, action: "quote.status.accepted" } })).after).toMatchObject({ via: "email" });
    await expect(Q.respondToQuote({ quoteId: alheio.id, accept: true, seenValues: await seen(alheio.id) }, acc, { ip: ip() })).rejects.toThrow(/não encontrado/);
    expect(await Q.findCustomerQuote({ quoteNumber: alheio.numero }, acc)).toBeNull();
    expect((await db.quote.findUniqueOrThrow({ where: { id: alheio.id } })).status).toBe("sent");
  });

  it("sair revoga no servidor; sessão expirada, token inválido ou adulterado não valem", async () => {
    await quote("sair@exemplo.com"); const token = await session("sair@exemplo.com");
    expect(await Auth.resolveQuoteViewerSession(token)).toBe("sair@exemplo.com");
    await Auth.revokeQuoteViewerSession(token);
    expect(await Auth.resolveQuoteViewerSession(token)).toBeNull();
    expect(await Q.listCustomerQuotes(await viewer(token))).toEqual([]);
    const t2 = await session("sair@exemplo.com");
    await db.quoteViewerSession.updateMany({ where: { email: "sair@exemplo.com", revokedAt: null }, data: { createdAt: new Date(Date.now() - 5000), expiresAt: new Date(Date.now() - 1000) } });
    expect(await Auth.resolveQuoteViewerSession(t2)).toBeNull();
    for (const t of [null, undefined, "", "curto", `${t2}x`, "é".repeat(50), "a".repeat(500)]) expect(await Auth.resolveQuoteViewerSession(t as string)).toBeNull();
  });

  it("trocar o e-mail do orçamento tira o orçamento da sessão antiga (lista, ver e responder)", async () => {
    const q = await quote("antes@exemplo.com"); const acc = await viewer(await session("antes@exemplo.com"));
    await db.quote.update({ where: { id: q.id }, data: { email: "depois@exemplo.com" } });
    expect((await Q.listCustomerQuotes(acc)).map((x) => x.id)).not.toContain(q.id);
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, acc, { ip: ip() })).rejects.toThrow(/não encontrado/);
  });

  it("conta com e-mail comprovado lista sem código; interruptor fechado esvazia tudo e recusa código e sessão", async () => {
    const q = await quote("conta.lista@exemplo.com"); const token = await session("conta.lista@exemplo.com");
    expect((await Q.listCustomerQuotes({ customerEmail: "Conta.Lista@exemplo.com" })).map((x) => x.id)).toContain(q.id);
    expect(await Q.listCustomerQuotes({})).toEqual([]);
    env.QUOTE_PUBLIC_ACCESS = "closed";
    expect(await Q.listCustomerQuotes({ customerEmail: "conta.lista@exemplo.com" })).toEqual([]);
    expect(await Auth.resolveQuoteViewerSession(token)).toBeNull();
    expect(await Auth.requestQuoteListCode({ email: "conta.lista@exemplo.com" }, { ip: null })).toEqual({ status: "closed" });
    expect(await Auth.verifyQuoteListCode({ email: "conta.lista@exemplo.com", code: "123456" }, { ip: null })).toEqual({ ok: false, reason: "closed" });
  });

  it("validação durável e uniforme: a marca transitória não acumula; consumo e sessão na mesma transação", async () => {
    await quote("duravel.lista@exemplo.com"); await session("duravel.lista@exemplo.com");
    await Auth.verifyQuoteListCode({ email: "ninguem.lista@exemplo.com", code: "123456" }, { ip: null });
    expect(await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM access_code_verify_marks`).toEqual([{ n: 0 }]);
    const used = await db.customerAccessCode.findFirstOrThrow({ where: { email: "duravel.lista@exemplo.com", purpose: "quote_list" }, orderBy: { createdAt: "desc" } });
    expect(used.consumedAt).not.toBeNull();
    expect(await db.quoteViewerSession.count({ where: { email: "duravel.lista@exemplo.com" } })).toBe(1);
  });
});

describe("SEC-01B — compatibilidade com o SEC-01", () => {
  it("permissão por orçamento emitida antes (cookie assinado) continua valendo até expirar", async () => {
    const q = await quote("legado@exemplo.com");
    const grant = addQuoteGrant("", q.id, "legado@exemplo.com");
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, { grantCookie: grant })).toMatchObject({ status: "sent" });
    expect(await Q.respondToQuote({ quoteId: q.id, accept: false }, { grantCookie: grant }, { ip: ip() })).toMatchObject({ status: "rejected" });
    expect(await Q.listCustomerQuotes({ grantCookie: grant })).toEqual([]);   // a permissão antiga não vira lista
  });
  it("código quote_access pendente (fluxo antigo) ainda valida no serviço do SEC-01", async () => {
    const q = await quote("pendente@exemplo.com"); Auth.resetCustomerAuthLimitsForTests("_", "pendente@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "pendente@exemplo.com" }, { ip: null }); await flush();
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "pendente@exemplo.com", code: lastCode("pendente@exemplo.com") }, { ip: null })).ok).toBe(true);
  });
  it("banco: quote_list nunca tem pedido nem orçamento (CHECKs)", async () => {
    const q = await quote("check.lista@exemplo.com");
    const base = { email: "check.lista@exemplo.com", purpose: "quote_list", codeHash: "0".repeat(64), expiresAt: new Date(Date.now() + 60_000) };
    await expect(db.customerAccessCode.create({ data: { ...base, quoteId: q.id } })).rejects.toThrow();
    await expect(db.quoteViewerSession.create({ data: { email: "MAIUSCULA@exemplo.com", tokenHash: "a".repeat(64), expiresAt: new Date(Date.now() + 60_000) } })).rejects.toThrow();
  });
});
