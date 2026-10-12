/**
 * SEC-01 — acesso público a ORÇAMENTO. Antes: número sequencial + e-mail viam, aceitavam e recusavam sem verificação nem
 * limite. Agora: número + e-mail → código de uso único no e-mail (mesmo mecanismo da consulta de pedido) → permissão
 * assinada e com prazo neste navegador (ou conta com e-mail comprovado) → ver / aceitar / recusar, sempre conferido no
 * servidor, com transição condicional (clique duplo, duas abas, refresh) e auditoria sem dado sensível.
 * Banco `_test`; e-mails capturados por um sender de teste. Nenhum cenário é pulado.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { customerAccount } from "@config/customer-account";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Q from "@/modules/quotes/quotes.service";
import { addQuoteGrant, grantMatches, quoteCookieOptions, QUOTES_COOKIE } from "@/modules/quotes/quote-access";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000005e1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const IP = "198.51.100.61";
const sent: EmailMessage[] = [];
/** a emissão do código e o envio acontecem DEPOIS da resposta (tempo neutro — R1): espera os dois terminarem */
const flush = async () => { await Auth.settleQuoteCodeIssuesForTests(); await new Promise((r) => setTimeout(r, 30)); };
const codesFor = (to: string) => sent.filter((m) => m.to === to && /código/.test(m.subject)).map((m) => /\b(\d{6})\b/.exec(m.text)![1]!);
const lastCode = (to: string) => codesFor(to).at(-1) ?? null;
const other = (c: string) => (c === "000000" ? "111111" : "000000");
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
let off100 = "";
let seq = 0;

/** Orçamento enviado ao cliente (pronto para aceitar/recusar). */
async function quoteSent(email: string) {
  const r = await Q.requestQuote({ name: "Cliente Orc", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 0, validUntil: futuro(), adminNotes: "margem interna 12%" });
  await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  return { id: r.quoteId, numero: r.quoteNumber };
}
/** Fluxo completo de um navegador: pede código, valida, recebe o cookie assinado. Devolve o valor do cookie. */
async function proveAccess(numero: string, email: string, cookie = "", ip = IP) {
  Auth.resetCustomerAuthLimitsForTests(ip, email);
  expect(await Auth.requestQuoteAccessCode({ quoteNumber: numero, email }, { ip })).toEqual({ status: "sent" }); await flush();
  const v = await Auth.verifyQuoteAccessCode({ quoteNumber: numero, email, code: lastCode(email) }, { ip });
  if (!v.ok) throw new Error("código não validou");
  return addQuoteGrant(cookie, v.quoteId, v.recipient);
}
const access = (cookie: string) => ({ grantCookie: cookie });
const ip = () => `203.0.113.${(seq++ % 250) + 1}`;   // IP próprio por cenário: o limite por IP é testado à parte
const status = async (id: string) => (await db.quote.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
const audits = (id: string, action: string) => db.auditLog.count({ where: { entityType: "quote", entityId: id, action } });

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
afterAll(async () => { setEmailSenderForTests(null); await db.$disconnect(); });

describe("SEC-01 — consulta: número + e-mail → código → acesso", () => {
  it("acesso válido: código certo abre o orçamento só neste navegador, sem e-mail nem nota interna", async () => {
    const q = await quoteSent("valido@exemplo.com");
    const cookie = await proveAccess(q.numero, "valido@exemplo.com");
    expect(cookie).not.toContain("valido"); expect(cookie).not.toContain("@");
    const visao = await Q.findCustomerQuote({ quoteNumber: q.numero }, access(cookie));
    expect(visao).toMatchObject({ number: q.numero, status: "sent", totalCents: 9950 });
    const json = JSON.stringify(visao);
    for (const k of ["email", "valido@", "adminNotes", "margem interna", "customerId", "unitCost"]) expect(json).not.toContain(k);
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, {})).toBeNull();   // outro navegador (sem cookie) não vê
  });

  it("número + e-mail (o antigo `?email=`) não abre nada: sem prova, a visão é nula", async () => {
    const q = await quoteSent("semprova@exemplo.com");
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, { grantCookie: "" })).toBeNull();
    // assinatura antiga (número + e-mail) deixou de existir: o segundo argumento é a PROVA, não dados digitados
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero, email: "semprova@exemplo.com" } as never, {})).toBeNull();
  });

  it("enumeração: inexistente, e-mail errado e orçamento de outra pessoa têm a MESMA resposta e nenhum e-mail sai", async () => {
    const q = await quoteSent("dono.orc@exemplo.com");
    await flush(); sent.length = 0;                                   // B-10: o envio já mandou o aviso "pronto"; aqui contam só os códigos
    const i = ip();
    Auth.resetCustomerAuthLimitsForTests(i, "intruso@exemplo.com"); Auth.resetCustomerAuthLimitsForTests(i, "dono.orc@exemplo.com");
    const inexistente = await Auth.requestQuoteAccessCode({ quoteNumber: "999999999", email: "dono.orc@exemplo.com" }, { ip: i });
    const emailErrado = await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "intruso@exemplo.com" }, { ip: i });
    await flush();
    expect(sent).toHaveLength(0);
    const certo = await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "dono.orc@exemplo.com" }, { ip: i });
    expect(inexistente).toEqual(certo); expect(emailErrado).toEqual(certo); expect(certo).toEqual({ status: "sent" });
    await flush();
    expect(sent.map((m) => m.to)).toEqual(["dono.orc@exemplo.com"]);   // só o dono recebe
    expect(sent[0]!.subject).not.toMatch(/\d{6}/);                    // código fora do assunto (log do adapter)
    // validar: inexistente, e-mail errado ou código errado → mesmo "inválido"
    const v1 = await Auth.verifyQuoteAccessCode({ quoteNumber: "999999999", email: "dono.orc@exemplo.com", code: "123456" }, { ip: i });
    const v2 = await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "intruso@exemplo.com", code: lastCode("dono.orc@exemplo.com") }, { ip: i });
    expect(v1).toEqual({ ok: false, reason: "invalid" }); expect(v2).toEqual(v1);
  });

  it("orçamento inexistente: nenhum código emitido, nenhuma linha gravada", async () => {
    const antes = await db.customerAccessCode.count({ where: { purpose: "quote_access" } });
    const i = ip(); Auth.resetCustomerAuthLimitsForTests(i, "fantasma@exemplo.com");
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: "88888888", email: "fantasma@exemplo.com" }, { ip: i })).toEqual({ status: "sent" });
    await flush();
    expect(await db.customerAccessCode.count({ where: { purpose: "quote_access" } })).toBe(antes);
    expect(sent).toHaveLength(0);
  });

  it("e-mail incorreto: o código do dono não vale com outro e-mail, e nada foi emitido para o intruso", async () => {
    const q = await quoteSent("certo.email@exemplo.com");
    const i = ip(); Auth.resetCustomerAuthLimitsForTests(i, "certo.email@exemplo.com"); Auth.resetCustomerAuthLimitsForTests(i, "errado.email@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "errado.email@exemplo.com" }, { ip: i });
    expect(await db.customerAccessCode.count({ where: { quoteId: q.id } })).toBe(0);
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "certo.email@exemplo.com" }, { ip: i }); await flush();
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "errado.email@exemplo.com", code: lastCode("certo.email@exemplo.com") }, { ip: i })).ok).toBe(false);
  });

  it("código incorreto não abre; o certo ainda abre (dentro do limite de tentativas)", async () => {
    const q = await quoteSent("codigo.errado@exemplo.com"); const i = ip();
    Auth.resetCustomerAuthLimitsForTests(i, "codigo.errado@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "codigo.errado@exemplo.com" }, { ip: i }); await flush();
    const certo = lastCode("codigo.errado@exemplo.com")!;
    expect(await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "codigo.errado@exemplo.com", code: other(certo) }, { ip: i })).toEqual({ ok: false, reason: "invalid" });
    expect(await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "codigo.errado@exemplo.com", code: certo }, { ip: i })).toEqual({ ok: true, quoteId: q.id, recipient: "codigo.errado@exemplo.com" });
  });

  it("código expirado não abre", async () => {
    const q = await quoteSent("expira.codigo@exemplo.com"); const i = ip();
    Auth.resetCustomerAuthLimitsForTests(i, "expira.codigo@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "expira.codigo@exemplo.com" }, { ip: i }); await flush();
    await db.customerAccessCode.updateMany({ where: { quoteId: q.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "expira.codigo@exemplo.com", code: lastCode("expira.codigo@exemplo.com") }, { ip: i })).ok).toBe(false);
  });

  it("replay / código reutilizado: uso único (2ª validação falha); pedir outro invalida o anterior", async () => {
    const q = await quoteSent("replay@exemplo.com"); const i = ip();
    Auth.resetCustomerAuthLimitsForTests(i, "replay@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com" }, { ip: i }); await flush();
    const c = lastCode("replay@exemplo.com")!;
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com", code: c }, { ip: i })).ok).toBe(true);
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com", code: c }, { ip: i })).ok).toBe(false);
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com" }, { ip: i }); await flush();
    const velho = lastCode("replay@exemplo.com")!;
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com" }, { ip: i }); await flush();
    const novo = lastCode("replay@exemplo.com")!;
    if (velho !== novo) expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com", code: velho }, { ip: i })).ok).toBe(false);
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com", code: novo }, { ip: i })).ok).toBe(true);
    // concorrência: duas validações simultâneas do MESMO código → só uma passa (FOR UPDATE + consumo)
    Auth.resetCustomerAuthLimitsForTests(i, "replay@exemplo.com");   // o limite por e-mail (3/15 min) já foi usado acima
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com" }, { ip: i })).toEqual({ status: "sent" }); await flush();
    const par = lastCode("replay@exemplo.com")!;
    const rs = await Promise.all([1, 2].map(() => Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "replay@exemplo.com", code: par }, { ip: ip() })));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
  });

  it("excesso de tentativas: 5 erros derrubam o código (nem o certo passa depois)", async () => {
    const q = await quoteSent("forca.bruta@exemplo.com"); const i = ip();
    Auth.resetCustomerAuthLimitsForTests(i, "forca.bruta@exemplo.com");
    await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "forca.bruta@exemplo.com" }, { ip: i }); await flush();
    const certo = lastCode("forca.bruta@exemplo.com")!;
    for (let n = 0; n < customerAccount.code.maxAttempts; n++) expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "forca.bruta@exemplo.com", code: other(certo) }, { ip: i })).ok).toBe(false);
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "forca.bruta@exemplo.com", code: certo }, { ip: i })).ok).toBe(false);
  });

  it("rate limit: pedir código (por e-mail e por IP) e validar (por IP); o dono em outro IP não fica trancado na validação", async () => {
    const q = await quoteSent("limite.orc@exemplo.com"); const i = ip();
    Auth.resetCustomerAuthLimitsForTests(i, "limite.orc@exemplo.com");
    for (let n = 0; n < customerAccount.rate.requestPerEmail.max; n++) expect((await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "limite.orc@exemplo.com" }, { ip: i })).status).toBe("sent");
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "limite.orc@exemplo.com" }, { ip: i })).toEqual({ status: "limited" });
    await flush();
    const codigo = lastCode("limite.orc@exemplo.com")!;
    // por IP (pedir): muitos e-mails diferentes a partir de um IP
    const j = ip(); Auth.resetCustomerAuthLimitsForTests(j);
    for (let n = 0; n < customerAccount.rate.requestPerIp.max; n++) await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: `varre${n}@exemplo.com` }, { ip: j });
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "mais.um@exemplo.com" }, { ip: j })).toEqual({ status: "limited" });
    // por IP (validar): o atacante esgota o SEU IP; o dono, de outro IP, ainda valida o código dele
    const k = ip(); Auth.resetCustomerAuthLimitsForTests(k);
    for (let n = 0; n < customerAccount.rate.verifyPerIp.max; n++) await Auth.verifyQuoteAccessCode({ quoteNumber: "999999999", email: "x@exemplo.com", code: "123456" }, { ip: k });
    expect(await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "limite.orc@exemplo.com", code: codigo }, { ip: k })).toEqual({ ok: false, reason: "limited" });
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "limite.orc@exemplo.com", code: codigo }, { ip: ip() })).ok).toBe(true);
  });
});

describe("SEC-01 — aceitar / recusar só com acesso válido", () => {
  it("accept autorizado: muda para aceito, audita (via código) sem e-mail/IP/código no log", async () => {
    const q = await quoteSent("aceita@exemplo.com");
    const cookie = await proveAccess(q.numero, "aceita@exemplo.com");
    expect(await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() })).toEqual({ status: "accepted", changed: true });
    expect(await status(q.id)).toBe("accepted");
    const log = await db.auditLog.findFirstOrThrow({ where: { entityType: "quote", entityId: q.id, action: "quote.status.accepted" } });
    expect(log).toMatchObject({ actorType: "customer", before: { status: "sent" }, after: { status: "accepted", by: "customer", via: "code" } });
    const json = JSON.stringify(await db.auditLog.findMany({ where: { entityId: q.id } }));
    expect(json).not.toContain("aceita@exemplo.com"); expect(json).not.toContain(cookie.split(".")[2]!);
  });

  it("reject autorizado: muda para recusado e audita", async () => {
    const q = await quoteSent("recusa@exemplo.com");
    const cookie = await proveAccess(q.numero, "recusa@exemplo.com");
    expect(await Q.respondToQuote({ quoteId: q.id, accept: false }, access(cookie), { ip: ip() })).toEqual({ status: "rejected", changed: true });
    expect(await status(q.id)).toBe("rejected");
    expect(await audits(q.id, "quote.status.rejected")).toBe(1);
  });

  it("accept e reject SEM sessão/prova: recusados como inexistente; nada muda, nada é auditado", async () => {
    const q = await quoteSent("sem.sessao@exemplo.com");
    for (const accept of [true, false]) {
      await expect(Q.respondToQuote({ quoteId: q.id, accept }, {}, { ip: ip() })).rejects.toThrow(/não encontrado/);
      await expect(Q.respondToQuote({ quoteId: q.id, accept }, { grantCookie: null, customerEmail: null }, { ip: ip() })).rejects.toThrow(/não encontrado/);
    }
    expect(await status(q.id)).toBe("sent");
    expect(await audits(q.id, "quote.status.accepted") + await audits(q.id, "quote.status.rejected")).toBe(0);
  });

  it("IDOR / orçamento de outra pessoa: a prova do orçamento A não abre nem responde o B (mesmo sabendo o id)", async () => {
    const a = await quoteSent("idor.a@exemplo.com"); const b = await quoteSent("idor.b@exemplo.com");
    const cookieA = await proveAccess(a.numero, "idor.a@exemplo.com");
    expect(await Q.findCustomerQuote({ quoteNumber: b.numero }, access(cookieA))).toBeNull();
    await expect(Q.respondToQuote({ quoteId: b.id, accept: true, seenValues: await seen(b.id) }, access(cookieA), { ip: ip() })).rejects.toThrow(/não encontrado/);
    await expect(Q.respondToQuote({ quoteId: b.id, accept: false }, access(cookieA), { ip: ip() })).rejects.toThrow(/não encontrado/);
    expect(await status(b.id)).toBe("sent");
    // id inexistente e id inválido: a mesma resposta de "sem acesso"
    await expect(Q.respondToQuote({ quoteId: "00000000-0000-4000-8000-000000000000", accept: true, seenValues: await seen("00000000-0000-4000-8000-000000000000") }, access(cookieA), { ip: ip() })).rejects.toThrow(/não encontrado/);
    await expect(Q.respondToQuote({ quoteId: "1 OR 1=1", accept: true, seenValues: await seen("1 OR 1=1") }, access(cookieA), { ip: ip() })).rejects.toThrow(/não encontrado/);
    // conta logada de OUTRO e-mail também não serve
    await expect(Q.respondToQuote({ quoteId: b.id, accept: true, seenValues: await seen(b.id) }, { customerEmail: "idor.a@exemplo.com" }, { ip: ip() })).rejects.toThrow(/não encontrado/);
  });

  it("conta com e-mail comprovado igual ao do orçamento acessa e responde sem código (via conta)", async () => {
    const q = await quoteSent("conta.orc@exemplo.com");
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, { customerEmail: "Conta.Orc@exemplo.com" })).not.toBeNull();
    expect(await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, { customerEmail: "conta.orc@exemplo.com" }, { ip: ip() })).toMatchObject({ status: "accepted" });
    expect((await db.auditLog.findFirstOrThrow({ where: { entityId: q.id, action: "quote.status.accepted" } })).after).toMatchObject({ via: "account" });
  });

  it("clique duplo: duas respostas iguais simultâneas → uma transição, uma auditoria, ambas veem 'aceito'", async () => {
    const q = await quoteSent("duplo@exemplo.com");
    const cookie = await proveAccess(q.numero, "duplo@exemplo.com");
    const rs = await Promise.all([1, 2].map(async () => Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() })));
    expect(rs.map((r) => r.status)).toEqual(["accepted", "accepted"]);
    expect(rs.filter((r) => r.changed)).toHaveLength(1);
    expect(await audits(q.id, "quote.status.accepted")).toBe(1);
  });

  it("duas abas: uma aceita e a outra (ainda vendo 'aguardando') tenta recusar → recusado; estado e auditoria íntegros", async () => {
    const q = await quoteSent("duas.abas@exemplo.com");
    const cookie = await proveAccess(q.numero, "duas.abas@exemplo.com");
    const rs = await Promise.allSettled([Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() }), Q.respondToQuote({ quoteId: q.id, accept: false }, access(cookie), { ip: ip() })]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rs.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: expect.stringMatching(/aguardando sua resposta/) } });
    const final = await status(q.id);
    expect(["accepted", "rejected"]).toContain(final);
    expect(await audits(q.id, "quote.status.accepted") + await audits(q.id, "quote.status.rejected")).toBe(1);
  });

  it("refresh / reenvio do formulário: repetir a mesma resposta não duplica nada; a visão continua aberta no prazo", async () => {
    const q = await quoteSent("refresh@exemplo.com");
    const cookie = await proveAccess(q.numero, "refresh@exemplo.com");
    await Q.respondToQuote({ quoteId: q.id, accept: false }, access(cookie), { ip: ip() });
    expect(await Q.respondToQuote({ quoteId: q.id, accept: false }, access(cookie), { ip: ip() })).toEqual({ status: "rejected", changed: false });
    expect(await audits(q.id, "quote.status.rejected")).toBe(1);
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, access(cookie))).toMatchObject({ status: "rejected" });
  });

  it("estado atual é validado: fora de 'enviado' ou com validade vencida, não responde", async () => {
    const q = await quoteSent("estado@exemplo.com");
    const cookie = await proveAccess(q.numero, "estado@exemplo.com");
    await db.quote.update({ where: { id: q.id }, data: { validUntil: new Date(Date.now() - 1000) } });
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() })).rejects.toThrow(/expirou/);
    await db.quote.update({ where: { id: q.id }, data: { status: "in_progress", validUntil: futuro() } });
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() })).rejects.toThrow(/aguardando sua resposta/);
    expect(await status(q.id)).toBe("in_progress");
  });

  it("rate limit de accept/reject: por IP e por orçamento", async () => {
    const q = await quoteSent("limite.resp@exemplo.com");
    const cookie = await proveAccess(q.numero, "limite.resp@exemplo.com");
    const i = ip(); Q.resetQuoteRespondLimitsForTests(i, q.id);
    for (let n = 0; n < customerAccount.rate.quoteRespondPerQuote.max; n++) await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() });
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: ip() })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    const j = ip(); Q.resetQuoteRespondLimitsForTests(j);
    for (let n = 0; n < customerAccount.rate.quoteRespondPerIp.max; n++) await Q.respondToQuote({ quoteId: "00000000-0000-4000-8000-000000000000", accept: true, seenValues: await seen("00000000-0000-4000-8000-000000000000") }, {}, { ip: j }).catch(() => undefined);
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(cookie), { ip: j })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    expect(await audits(q.id, "quote.status.accepted")).toBe(1);
  });
});

describe("SEC-01 — permissão no cookie (token temporário)", () => {
  const A = { id: "11111111-1111-4111-8111-111111111111", email: "dono.a@exemplo.com" };
  const B = { id: "22222222-2222-4222-8222-222222222222", email: "dono.b@exemplo.com" };
  const now = Date.UTC(2026, 9, 8, 12);
  const ok = (raw: string, q = A, t = now) => grantMatches(raw, q, t);

  it("assinada, com prazo, por orçamento E destinatário; adulterada/forjada/vencida/copiada para outro orçamento não vale", () => {
    const c = addQuoteGrant("", A.id, A.email, now);
    expect(ok(c)).toBe(true); expect(ok(c, B)).toBe(false);
    const [id, exp, mac] = c.split(".");
    expect(ok(`${B.id}.${exp}.${mac}`, B)).toBe(false);                                          // assinatura copiada para outro orçamento
    expect(ok(`${id}.${Number(exp) + 3600}.${mac}`)).toBe(false);                                 // prazo esticado
    expect(ok(`${id}.${exp}.${mac!.slice(0, -1)}${mac!.endsWith("A") ? "B" : "A"}`)).toBe(false);  // assinatura adulterada
    expect(ok(`${id}.${Number(exp) - 10}.${"x".repeat(43)}`)).toBe(false);                        // forjada
    expect(ok(c, A, now + customerAccount.quoteAccess.ttlHours * 3_600_000 + 1000)).toBe(false);   // vencida
    expect(ok(c, { ...A, email: "novo.destinatario@exemplo.com" })).toBe(false);                 // R2: troca de destinatário revoga
    expect(ok(c, { ...A, email: " Dono.A@Exemplo.com " })).toBe(true);                           // mesmo e-mail (caixa/espaço)
    const ab = addQuoteGrant(c, B.id, B.email, now);
    expect(ok(ab)).toBe(true); expect(ok(ab, B)).toBe(true);                                      // múltiplos orçamentos
    let many = c;
    for (let n = 0; n < customerAccount.quoteAccess.maxQuotes + 3; n++) many = addQuoteGrant(many, `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`, "x@exemplo.com", now);
    expect(many.split(",")).toHaveLength(customerAccount.quoteAccess.maxQuotes);                // tamanho máximo
    expect(many.length).toBeLessThan(2048);
  });

  it("F3: parsing nunca lança — Unicode, truncamento, lixo, excesso, componentes extras, duplicatas, maiúsculas", () => {
    const c = addQuoteGrant("", A.id, A.email, now);
    const [id, exp, mac] = c.split(".");
    const hostis = [
      `${id}.${exp}.${"é".repeat(43)}`,                 // multibyte com o comprimento TEXTUAL do MAC (lançava RangeError)
      `${id}.${exp}.${"😀".repeat(22)}`, `${id}.${exp}.${mac}\u0000`, `${id}.${exp}.${mac!.slice(0, 42)}`, `${id}.${exp}.${mac}x`,
      `${id}.${exp}.${mac}.extra`, `${id}.${exp}`, `${id}..${mac}`, `.${exp}.${mac}`, `${id.toUpperCase()}.${exp}.${mac}`,
      `${id}.${exp}0.${mac}`, `${id}.-1.${mac}`, `${id}.${exp}.${mac}`.replace(/-/g, "+"), "lixo,,..,", ",,,,", "", " ", "\uFEFF",
      "a".repeat(5000), `${c},`.repeat(200), Array.from({ length: 50 }, () => "x.y.z").join(","),
      null, undefined, 42,   // valor não-string (cookie corrompido)
    ];
    for (const raw of hostis) {
      expect(() => grantMatches(raw as string, A, now)).not.toThrow();
      expect(() => addQuoteGrant(raw as string, B.id, B.email, now)).not.toThrow();
    }
    expect(ok(`${id}.${exp}.${"é".repeat(43)}`)).toBe(false);
    expect(ok(`${c},${c},${c}`)).toBe(true);                                                     // duplicata da mesma permissão: vale
    expect(ok(`lixo,${c},${"é".repeat(60)}`)).toBe(true);                                       // entrada boa no meio de lixo
    // cookie inválido não impede recuperação: um código novo produz um cookie válido a partir do lixo
    const recuperado = addQuoteGrant(`${"é".repeat(300)},${id}.${exp}.${"é".repeat(43)}`, A.id, A.email, now);
    expect(ok(recuperado)).toBe(true);
    expect(recuperado).not.toMatch(/é/);
  });

  it("cookie httpOnly, SameSite=Lax (CSRF entre sites não leva a prova), restrito a /orcamento, prazo curto", () => {
    expect(QUOTES_COOKIE).toBe("infinity_orcamentos");
    expect(quoteCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/orcamento", maxAge: customerAccount.quoteAccess.ttlHours * 3600 });
    expect(customerAccount.quoteAccess.ttlHours).toBeLessThanOrEqual(24);
  });

  it("nada sensível gravado: só o HMAC do código, preso ao orçamento", async () => {
    const q = await quoteSent("hash@exemplo.com");
    await proveAccess(q.numero, "hash@exemplo.com");
    const rows = await db.customerAccessCode.findMany({ where: { quoteId: q.id } });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) { expect(r.purpose).toBe("quote_access"); expect(r.orderId).toBeNull(); expect(r.codeHash).toMatch(/^[0-9a-f]{64}$/); expect(codesFor("hash@exemplo.com")).not.toContain(r.codeHash); }
  });

  it("banco recusa código de orçamento sem orçamento e orçamento em outra finalidade (CHECK)", async () => {
    const q = await quoteSent("check@exemplo.com");
    const base = { email: "check@exemplo.com", codeHash: "0".repeat(64), expiresAt: futuro() };
    await expect(db.customerAccessCode.create({ data: { ...base, purpose: "quote_access" } })).rejects.toThrow();
    await expect(db.customerAccessCode.create({ data: { ...base, purpose: "password_reset", quoteId: q.id } })).rejects.toThrow();
  });
});
