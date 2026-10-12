/**
 * SEC-01 — correções da revisão independente (PR #10, SHA revisado 77ac277). Cada bloco reproduz um achado que FALHAVA
 * naquele SHA (F1–F4, R1, R2; ver relatório) e trava o comportamento corrigido; os demais cobrem o que a revisão pediu
 * (interruptor de rollback, IP de origem confiável, Origin, falha de e-mail/auditoria, sessões, limites compartilhados).
 * Concorrência sem mock: uma transação segura a linha do orçamento até a outra operação estar comprovadamente esperando.
 * Banco `_test`; e-mails capturados por um sender de teste.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { customerAccount } from "@config/customer-account";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Q from "@/modules/quotes/quotes.service";
import { addQuoteGrant } from "@/modules/quotes/quote-access";
import { rateLimitIpKey, resolveClientIp, type ClientIpPolicy } from "@/lib/client-ip";
import { isAllowedOrigin } from "@/lib/same-origin";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000005e3", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const ENDERECO = { name: "Cliente Revisao", email: "x@exemplo.com", phone: "11999994444", address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };
const sent: EmailMessage[] = [];
const flush = async () => { await Auth.settleQuoteCodeIssuesForTests(); await new Promise((r) => setTimeout(r, 30)); };
const lastCode = (to: string) => sent.filter((m) => m.to === to && /código/.test(m.subject)).map((m) => /\b(\d{6})\b/.exec(m.text)![1]!).at(-1) ?? null;
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
let off100 = ""; let seq = 0;
const ip = () => `203.0.113.${(seq++ % 250) + 1}`;
const status = async (id: string) => (await db.quote.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
const audits = (id: string, action: string) => db.auditLog.count({ where: { entityType: "quote", entityId: id, action } });
const activeCodes = (email: string, purpose = "quote_access") => db.customerAccessCode.count({ where: { email, purpose, consumedAt: null, expiresAt: { gt: new Date() } } });

async function quoteSent(email: string) {
  const r = await Q.requestQuote({ name: "Cliente Revisao", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 0, validUntil: futuro() });   // R-73(e): frete antes do envio
  await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  return { id: r.quoteId, numero: r.quoteNumber };
}
async function requestCode(numero: string, email: string, i: string | null = ip()) {
  if (i) Auth.resetCustomerAuthLimitsForTests(i, email); else Auth.resetCustomerAuthLimitsForTests("_", email);
  const r = await Auth.requestQuoteAccessCode({ quoteNumber: numero, email }, { ip: i }); await flush(); return r;
}
async function prove(numero: string, email: string) {
  await requestCode(numero, email);
  const v = await Auth.verifyQuoteAccessCode({ quoteNumber: numero, email, code: lastCode(email) }, { ip: ip() });
  if (!v.ok) throw new Error("código não validou");
  return addQuoteGrant("", v.quoteId, v.recipient);
}
const access = (cookie: string) => ({ grantCookie: cookie });

/**
 * Segura a linha do orçamento numa transação, dispara `waiter`, espera ELE ficar bloqueado nessa trava (pg_stat_activity,
 * lido fora da transação), aplica `mutate` e libera. Determinístico: a ordem dos eventos é forçada pelo banco.
 */
async function interleave<T>(quoteId: string, waiter: () => Promise<T>, mutate: string) {
  let locked!: () => void; const isLocked = new Promise<void>((r) => (locked = r));
  let go!: () => void; const mayMutate = new Promise<void>((r) => (go = r));
  const holder = db.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM quotes WHERE id = '${quoteId}' FOR UPDATE`); locked();
    await mayMutate;
    await tx.$executeRawUnsafe(mutate);
  }, { timeout: 20_000 });
  await isLocked;
  const before = await waitingOnLocks();
  const w = waiter().then((v) => ({ ok: true as const, v }), (e: Error) => ({ ok: false as const, e }));
  for (let k = 0; k < 250 && (await waitingOnLocks()) <= before; k++) await new Promise((r) => setTimeout(r, 20));
  expect(await waitingOnLocks(), "a operação concorrente precisa estar ESPERANDO a trava").toBeGreaterThan(before);
  go(); await holder;
  return w;
}
const waitingOnLocks = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`)[0]!.n;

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
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pix.id, "active");
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
});
beforeEach(() => { sent.length = 0; });
afterEach(() => { env.QUOTE_PUBLIC_ACCESS = "open"; vi.restoreAllMocks(); });
afterAll(async () => { setEmailSenderForTests(null); await db.$disconnect(); });

describe("F1 — cota por orçamento só depois da autorização", () => {
  it("muitas chamadas SEM prova (vários IPs) não bloqueiam o dono, que responde de outro IP", async () => {
    const q = await quoteSent("f1@exemplo.com"); const c = await prove(q.numero, "f1@exemplo.com");
    for (let k = 0; k < customerAccount.rate.quoteRespondPerQuote.max * 3; k++)
      await expect(Q.respondToQuote({ quoteId: q.id, accept: k % 2 === 0 }, {}, { ip: ip() })).rejects.toThrow(/não encontrado/);
    expect(await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() })).toEqual({ status: "accepted", changed: true });
  });
  it("a cota autorizada continua valendo (repetições do PRÓPRIO dono) e o limite por IP pega o caminho não autorizado", async () => {
    const q = await quoteSent("f1b@exemplo.com"); const c = await prove(q.numero, "f1b@exemplo.com");
    Q.resetQuoteRespondLimitsForTests(null, q.id);
    for (let k = 0; k < customerAccount.rate.quoteRespondPerQuote.max; k++) await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() });
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
    const atacante = ip(); Q.resetQuoteRespondLimitsForTests(atacante);
    for (let k = 0; k < customerAccount.rate.quoteRespondPerIp.max; k++) await Q.respondToQuote({ quoteId: q.id, accept: false }, {}, { ip: atacante }).catch(() => undefined);
    await expect(Q.respondToQuote({ quoteId: q.id, accept: false }, {}, { ip: atacante })).rejects.toBeInstanceOf(Q.QuoteRateLimitedError);
  });
});

describe("F2 — um código ativo por (e-mail, finalidade), também sob concorrência", () => {
  it("emissões concorrentes para orçamentos distintos do mesmo e-mail deixam exatamente 1 código ativo (repetido)", async () => {
    for (let t = 0; t < 6; t++) {
      const email = `f2.${t}@exemplo.com`; const a = await quoteSent(email); const b = await quoteSent(email); const c = await quoteSent(email);
      Auth.resetCustomerAuthLimitsForTests("_", email);
      await Promise.all([a, b, c].map((q) => Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email }, { ip: null })));
      await flush();
      expect(await activeCodes(email), `rodada ${t}`).toBe(1);
      // o único que vale é o do último código ENVIADO (e só ele abre)
      // B-10: o envio de cada orçamento também manda o aviso "pronto" (sem código) — aqui só os e-mails de código
      const codes = sent.filter((m) => m.to === email && !/^Seu orçamento/.test(m.subject)).map((m) => ({ code:/\b(\d{6})\b/.exec(m.text)![1]!, numero: /orçamento (\d+)/.exec(m.text)![1]! }));
      expect(codes).toHaveLength(3);
      const row = await db.customerAccessCode.findFirstOrThrow({ where: { email, consumedAt: null }, include: { quote: { select: { number: true } } } });
      const vivo = codes.filter((x) => x.numero === String(row.quote!.number));
      const ok = await Promise.all(vivo.map((x) => Auth.verifyQuoteAccessCode({ quoteNumber: x.numero, email, code: x.code }, { ip: null })));
      expect(ok.filter((r) => r.ok)).toHaveLength(1);
    }
  });
  it("pedir × validar concorrentes: nunca há dois códigos ativos e o resultado é um dos dois serializados", async () => {
    for (let t = 0; t < 5; t++) {
      const email = `f2v.${t}@exemplo.com`; const q = await quoteSent(email);
      await requestCode(q.numero, email, null); const c = lastCode(email)!;
      const [v] = await Promise.all([Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email, code: c }, { ip: null }), Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email }, { ip: null })]);
      await flush();
      expect(await activeCodes(email)).toBeLessThanOrEqual(1);
      if (!v.ok) expect(await activeCodes(email)).toBe(1);   // o pedido veio antes: o código antigo caiu, o novo vale
    }
  });
  it("finalidades existentes preservadas: consulta de pedido e de orçamento do mesmo e-mail não se invalidam", async () => {
    const email = "f2p@exemplo.com"; const q = await quoteSent(email);
    await db.customerAccessCode.create({ data: { email, purpose: "password_reset", codeHash: "a".repeat(64), expiresAt: futuro() } });
    await requestCode(q.numero, email, null);
    expect(await activeCodes(email, "password_reset")).toBe(1);
    expect(await activeCodes(email, "quote_access")).toBe(1);
  });
});

describe("F4 — escritores do estado não sobrescrevem decisão mais nova", () => {
  it("admin lê 'enviado'; cliente aceita; converte; admin retoma a decisão antiga → conflito, convertido e vínculo intactos", async () => {
    const q = await quoteSent("f4@exemplo.com"); const c = await prove(q.numero, "f4@exemplo.com");
    const visto = await status(q.id);                                          // o que a tela do admin mostrou
    await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() });
    // R-73(e): o frete já foi definido antes do envio; depois do aceite os valores ficam travados (R-102)
    const conv = await Q.convertQuoteToOrder(admin, q.id, ENDERECO);
    for (const next of ["rejected", "expired", "in_progress"] as const)
      await expect(Q.changeQuoteStatus(admin, q.id, next, undefined, { expectedFrom: visto })).rejects.toThrow(/mudou|Não é possível/);
    const final = await db.quote.findUniqueOrThrow({ where: { id: q.id }, include: { convertedOrder: { select: { id: true } } } });
    expect(final.status).toBe("converted"); expect(final.convertedOrder?.id).toBe(conv.orderId);
  });
  it("corrida DENTRO da gravação: admin leu 'enviado' e a resposta do cliente entra antes do UPDATE → conflito", async () => {
    const q = await quoteSent("f4r@exemplo.com");
    const r = await interleave(q.id, () => Q.changeQuoteStatus(admin, q.id, "rejected"), `UPDATE quotes SET status = 'accepted' WHERE id = '${q.id}'`);
    expect(r.ok).toBe(false); expect(await status(q.id)).toBe("accepted");
    expect(await audits(q.id, "quote.status.rejected")).toBe(0);
  });
  it("job de expiração com leitura obsoleta (validade estendida + aceite no meio) não expira nem audita", async () => {
    const q = await quoteSent("f4j@exemplo.com");
    await db.quote.update({ where: { id: q.id }, data: { validUntil: new Date(Date.now() - 1000) } });
    const r = await interleave(q.id, () => Q.expireQuotes(), `UPDATE quotes SET status = 'accepted', valid_until = now() + interval '1 day' WHERE id = '${q.id}'`);
    expect(r.ok).toBe(true); expect(await status(q.id)).toBe("accepted");
    expect(await audits(q.id, "quote.status.expired")).toBe(0);
  });
  it("conversão concorrente com recusa: a recusa entra antes → conversão desfeita inteira (sem pedido, sem reserva)", async () => {
    const q = await quoteSent("f4c@exemplo.com"); const c = await prove(q.numero, "f4c@exemplo.com");
    await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() });
    const r = await interleave(q.id, () => Q.convertQuoteToOrder(admin, q.id, ENDERECO), `UPDATE quotes SET status = 'rejected' WHERE id = '${q.id}'`);
    expect(r.ok).toBe(false); expect(await status(q.id)).toBe("rejected");
    expect(await db.order.count({ where: { quoteId: q.id } })).toBe(0);
  });
  it("três execuções simultâneas do job → uma expiração, uma auditoria; resposta × expiração → um vencedor coerente", async () => {
    const q = await quoteSent("f4x@exemplo.com");
    await db.quote.update({ where: { id: q.id }, data: { validUntil: new Date(Date.now() - 1000) } });
    await Promise.all([Q.expireQuotes(), Q.expireQuotes(), Q.expireQuotes()]);
    expect(await audits(q.id, "quote.status.expired")).toBe(1);
    const q2 = await quoteSent("f4y@exemplo.com"); const c2 = await prove(q2.numero, "f4y@exemplo.com");
    await db.quote.update({ where: { id: q2.id }, data: { validUntil: new Date(Date.now() + 300) } });
    await new Promise((r) => setTimeout(r, 400));
    const [resp] = await Promise.allSettled([Q.respondToQuote({ quoteId: q2.id, accept: true, seenValues: await seen(q2.id) }, access(c2), { ip: ip() }), Q.expireQuotes()]);
    expect(resp.status).toBe("rejected");
    expect(await status(q2.id)).toBe("expired");
    expect(await audits(q2.id, "quote.status.expired") + await audits(q2.id, "quote.status.accepted")).toBe(1);
  });
  it("reconsideração administrativa aprovada continua: recusado/expirado → em análise", async () => {
    const q = await quoteSent("f4z@exemplo.com");
    await Q.changeQuoteStatus(admin, q.id, "rejected", undefined, { expectedFrom: "sent" });
    expect(await Q.changeQuoteStatus(admin, q.id, "in_progress", undefined, { expectedFrom: "rejected" })).toMatchObject({ changed: true });
    expect(await status(q.id)).toBe("in_progress");
  });
});

describe("F5 — interruptor de rollback (QUOTE_PUBLIC_ACCESS=closed) mantém o acesso público FECHADO", () => {
  it("fechado: pedir/validar/ver/responder recusam, inclusive com permissão válida ou conta; painel segue funcionando", async () => {
    const q = await quoteSent("f5@exemplo.com"); const c = await prove(q.numero, "f5@exemplo.com");
    await requestCode(q.numero, "f5@exemplo.com"); const code = lastCode("f5@exemplo.com")!;
    env.QUOTE_PUBLIC_ACCESS = "closed";
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "f5@exemplo.com" }, { ip: ip() })).toEqual({ status: "closed" });
    expect(await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "f5@exemplo.com", code }, { ip: ip() })).toEqual({ ok: false, reason: "closed" });
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, access(c))).toBeNull();
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, { customerEmail: "f5@exemplo.com" })).toBeNull();
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() })).rejects.toBeInstanceOf(Q.QuoteAccessClosedError);
    expect(await status(q.id)).toBe("sent");
    expect(await Q.changeQuoteStatus(admin, q.id, "rejected")).toMatchObject({ changed: true });   // painel não depende do interruptor
    env.QUOTE_PUBLIC_ACCESS = "open";
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, access(c))).toMatchObject({ status: "rejected" });
  });
});

describe("R1 — tempo de resposta não depende do caminho de banco", () => {
  it("'pedir código' responde ANTES de procurar/emitir: com a emissão travada no banco, a resposta sai mesmo assim", async () => {
    const email = "r1@exemplo.com"; const q = await quoteSent(email); Auth.resetCustomerAuthLimitsForTests("_", email);
    let release!: () => void; const hold = new Promise<void>((r) => (release = r));
    const holder = db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer_access_code|quote_access|${email}`}, 0))`;
      await hold;
    }, { timeout: 20_000 });
    const r = await Promise.race([Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email }, { ip: null }), new Promise((res) => setTimeout(() => res("PENDURADO"), 1500))]);
    expect(r).toEqual({ status: "sent" });
    expect(await activeCodes(email)).toBe(0);                        // a emissão ainda está esperando a trava
    release(); await holder; await flush();
    expect(await activeCodes(email)).toBe(1);
  });
  it("validar: número inexistente e e-mail errado têm o mesmo resultado e não mexem no código do dono (tempo medido à parte)", async () => {
    const q = await quoteSent("r1v@exemplo.com"); await requestCode(q.numero, "r1v@exemplo.com", null);
    const a = await Auth.verifyQuoteAccessCode({ quoteNumber: "987654321", email: "r1v@exemplo.com", code: "123456" }, { ip: null });
    const b = await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "outra@exemplo.com", code: "123456" }, { ip: null });
    expect(a).toEqual(b); expect(a).toEqual({ ok: false, reason: "invalid" });
    expect((await db.customerAccessCode.findFirstOrThrow({ where: { quoteId: q.id, consumedAt: null } })).attempts).toBe(0);
  });
});

describe("Durabilidade (revisão 7d191cc) — escrita uniforme sem afrouxar o commit", () => {
  it("a marca transitória nunca acumula: após validações de todos os tipos, a tabela continua vazia", async () => {
    const q = await quoteSent("marca@exemplo.com"); await requestCode(q.numero, "marca@exemplo.com", null);
    const c = lastCode("marca@exemplo.com")!;
    await Auth.verifyQuoteAccessCode({ quoteNumber: "987654321", email: "marca@exemplo.com", code: "123456" }, { ip: null });
    await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "outra@exemplo.com", code: "123456" }, { ip: null });
    await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "marca@exemplo.com", code: c === "000000" ? "111111" : "000000" }, { ip: null });
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "marca@exemplo.com", code: c }, { ip: null })).ok).toBe(true);
    expect(await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM access_code_verify_marks`).toEqual([{ n: 0 }]);
  });
  it("o banco de teste confirma com espera de flush (a prova de queda real está em scripts/dev/sec01-durability)", async () => {
    expect(await db.$queryRaw<{ v: string }[]>`SELECT current_setting('synchronous_commit') AS v`).toEqual([{ v: "on" }]);
  });
});

describe("R2 — o código e a permissão valem só para o destinatário ATUAL", () => {
  it("emissão → troca de destinatário → validação com o código antigo: não gera acesso", async () => {
    const q = await quoteSent("antigo@exemplo.com"); await requestCode(q.numero, "antigo@exemplo.com");
    await db.quote.update({ where: { id: q.id }, data: { email: "novo@exemplo.com" } });
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "antigo@exemplo.com", code: lastCode("antigo@exemplo.com") }, { ip: ip() })).ok).toBe(false);
    // a tentativa conta contra o código do destinatário antigo (5 derrubam o código), mesmo com o código CERTO
    expect((await db.customerAccessCode.findFirstOrThrow({ where: { quoteId: q.id, email: "antigo@exemplo.com" } })).attempts).toBe(1);
  });
  it("corrida: validação concorrente com a troca de destinatário → nenhum acesso novo (recusa ou permissão que não abre)", async () => {
    for (let t = 0; t < 5; t++) {
      const q = await quoteSent(`antigo2.${t}@exemplo.com`); await requestCode(q.numero, `antigo2.${t}@exemplo.com`);
      const code = lastCode(`antigo2.${t}@exemplo.com`)!;
      const [v] = await Promise.all([
        Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: `antigo2.${t}@exemplo.com`, code }, { ip: ip() }),
        db.quote.update({ where: { id: q.id }, data: { email: `novo2.${t}@exemplo.com` } }),
      ]);
      if (v.ok) {   // a validação leu o destinatário antes da troca: a permissão fica presa ao e-mail antigo e não abre nada
        const grant = addQuoteGrant("", v.quoteId, v.recipient);
        expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, access(grant))).toBeNull();
        await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(grant), { ip: ip() })).rejects.toThrow(/não encontrado/);
      }
      expect(await status(q.id)).toBe("sent");
    }
  });
  it("permissão JÁ emitida é revogada pela troca (ver e responder); a do novo destinatário funciona", async () => {
    const q = await quoteSent("antigo3@exemplo.com"); const velho = await prove(q.numero, "antigo3@exemplo.com");
    await db.quote.update({ where: { id: q.id }, data: { email: "novo3@exemplo.com" } });
    expect(await Q.findCustomerQuote({ quoteNumber: q.numero }, access(velho))).toBeNull();
    await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(velho), { ip: ip() })).rejects.toThrow(/não encontrado/);
    const novo = await prove(q.numero, "novo3@exemplo.com");
    expect(await Q.respondToQuote({ quoteId: q.id, accept: false }, access(novo), { ip: ip() })).toMatchObject({ status: "rejected" });
  });
});

describe("R3 — IP só de origem confiável; sem ele, nada de chave comum", () => {
  const NONE: ClientIpPolicy = { source: "none", hops: 1 };
  const XFF1: ClientIpPolicy = { source: "x-forwarded-for", hops: 1 };
  it("header forjado não vale sem política; com proxy, vale o valor do proxy; IPv6 equivalente = mesma chave; ausente = null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "1.2.3.4" }), NONE).ip).toBeNull();
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }), XFF1).ip).toBe("203.0.113.9");   // o 1º é do visitante
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "2001:DB8:0:0:0:0:0:1" }), XFF1).ip).toBe(resolveClientIp(new Headers({ "x-forwarded-for": "2001:db8::1" }), XFF1).ip);
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "::ffff:198.51.100.7" }), XFF1).ip).toBe("198.51.100.7");
    expect(resolveClientIp(new Headers({}), XFF1).ip).toBeNull();
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "lixo" }), XFF1).ip).toBeNull();
  });
  it("IP desconhecido (null): não bloqueia todos — o limite por e-mail continua; o por IP não usa chave comum", async () => {
    const q = await quoteSent("r3@exemplo.com"); Auth.resetCustomerAuthLimitsForTests("_", "r3@exemplo.com");
    for (let k = 0; k < customerAccount.rate.requestPerEmail.max; k++) expect((await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "r3@exemplo.com" }, { ip: null })).status).toBe("sent");
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "r3@exemplo.com" }, { ip: null })).toEqual({ status: "limited" });
    // outros clientes (outros e-mails) sem IP conhecido continuam podendo pedir — não existe balde "desconhecido"
    for (let k = 0; k < customerAccount.rate.requestPerIp.max + 5; k++) expect((await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: `outro${k}@exemplo.com` }, { ip: null })).status).toBe("sent");
    await flush();
  });
});

describe("R3b — com política configurada, entrada abusiva NÃO retira o limite por IP (revisão 0acd5dd)", () => {
  const XFF1: ClientIpPolicy = { source: "x-forwarded-for", hops: 1 };
  const XFF2: ClientIpPolicy = { source: "x-forwarded-for", hops: 2 };
  const REAL: ClientIpPolicy = { source: "x-real-ip", hops: 1 };
  const H = (h: Record<string, string>) => new Headers(h);
  const real = "198.51.100.77";
  const vinte = `${Array.from({ length: 20 }, (_, i) => `10.9.${i}.1`).join(", ")}, ${real}`;   // 20 do visitante + o do proxy
  const gigante = `${"1.1.1.1, ".repeat(150)}${real}`;                                         // > 1.024 caracteres
  it("a cauda escrita pelo proxy vale; lista longa, header gigante e lixo à esquerda são ignorados", () => {
    expect(gigante.length).toBeGreaterThan(1024);
    for (const xff of [vinte, gigante, `<script>, ;;; , , ${real}`, `${"x".repeat(5000)}, ${real}`]) expect(rateLimitIpKey(H({ "x-forwarded-for": xff }), XFF1)).toBe(real);
    // legítimo atrás de 2 proxies: o IP é o penúltimo; o 1º valor (forjável) nunca conta
    expect(rateLimitIpKey(H({ "x-forwarded-for": `6.6.6.6, ${real}, 10.0.0.2` }), XFF2)).toBe(real);
    expect(rateLimitIpKey(H({ "x-forwarded-for": `${"1.1.1.1, ".repeat(300)}${real}, 10.0.0.2` }), XFF2)).toBe(real);
  });
  it("IPv6 equivalente = mesma chave; política none = null (ausência deliberada); sem IP utilizável = balde próprio, nunca null", () => {
    expect(rateLimitIpKey(H({ "x-forwarded-for": "6.6.6.6, 2001:DB8:0:0:0:0:0:1" }), XFF1)).toBe(rateLimitIpKey(H({ "x-forwarded-for": "2001:db8::1" }), XFF1));
    expect(rateLimitIpKey(H({ "x-forwarded-for": "::ffff:198.51.100.7" }), XFF1)).toBe("198.51.100.7");
    expect(rateLimitIpKey(H({ "x-forwarded-for": vinte }), { source: "none", hops: 1 })).toBeNull();
    for (const [h, pol] of [[{}, XFF1], [{ "x-forwarded-for": "203.0.113.5, lixo" }, XFF1], [{ "x-forwarded-for": "203.0.113.5" }, XFF2], [{ "x-real-ip": "1.1.1.1, 2.2.2.2" }, REAL], [{ "x-real-ip": "9".repeat(2000) }, REAL]] as const)
      expect(rateLimitIpKey(H(h), pol), JSON.stringify(h)).toBe(`ip-indisponivel:${pol.source}`);
    expect(rateLimitIpKey(H({ "x-real-ip": "203.0.113.8" }), REAL)).toBe("203.0.113.8");
  });
  it("várias emissões com e-mails distintos a partir do mesmo IP real (XFF abusivo) esbarram no limite por IP", async () => {
    const q = await quoteSent("r3b@exemplo.com");
    for (const xff of [vinte, gigante]) {
      const key = rateLimitIpKey(H({ "x-forwarded-for": xff }), XFF1);
      Auth.resetCustomerAuthLimitsForTests(key ?? "_");
      for (let k = 0; k < customerAccount.rate.requestPerIp.max; k++) expect((await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: `varre.${k}@exemplo.com` }, { ip: key })).status).toBe("sent");
      expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email: "mais.um@exemplo.com" }, { ip: key })).toEqual({ status: "limited" });
    }
    await flush();
  });
  it("validações em massa a partir do mesmo IP real (XFF abusivo) esbarram no limite por IP; outro IP real segue livre", async () => {
    const q = await quoteSent("r3c@exemplo.com"); await requestCode(q.numero, "r3c@exemplo.com", null); const code = lastCode("r3c@exemplo.com")!;
    const key = rateLimitIpKey(H({ "x-forwarded-for": vinte }), XFF1); Auth.resetCustomerAuthLimitsForTests(key ?? "_");
    for (let k = 0; k < customerAccount.rate.verifyPerIp.max; k++) await Auth.verifyQuoteAccessCode({ quoteNumber: "987654321", email: `x${k}@exemplo.com`, code: "123456" }, { ip: key });
    expect(await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "r3c@exemplo.com", code }, { ip: key })).toEqual({ ok: false, reason: "limited" });
    const dono = rateLimitIpKey(H({ "x-forwarded-for": "203.0.113.200" }), XFF1); Auth.resetCustomerAuthLimitsForTests(dono!);
    expect((await Auth.verifyQuoteAccessCode({ quoteNumber: q.numero, email: "r3c@exemplo.com", code }, { ip: dono })).ok).toBe(true);
  });
});

describe("CSRF — Origin obrigatório e igual à origem pública (além da checagem do Next)", () => {
  it("mesma origem aceita; ausente, 'null', outra origem, mesmo site com outra origem e lixo recusam", () => {
    const site = "https://loja.exemplo.com.br";
    expect(isAllowedOrigin("https://loja.exemplo.com.br", site)).toBe(true);
    for (const o of [null, undefined, "", "null", "https://atacante.exemplo", "http://loja.exemplo.com.br", "https://loja.exemplo.com.br:8443",
      "https://sub.loja.exemplo.com.br", "https://exemplo.com.br", "https://loja.exemplo.com.br.atacante.exemplo", "lixo", "javascript:alert(1)"])
      expect(isAllowedOrigin(o, site), String(o)).toBe(false);
  });
});

describe("Notificação, auditoria, sessões e limites compartilhados", () => {
  it("falha do envio de e-mail: resposta igual, código emitido e NUNCA exposto em log/auditoria", async () => {
    const email = "smtp.fora@exemplo.com"; const q = await quoteSent(email);
    const logs: string[] = [];
    for (const k of ["log", "info", "warn", "error"] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(" ")); });
    setEmailSenderForTests({ id: "falho", isConfigured: () => true, send: async () => { throw new Error("SMTP indisponível"); } });
    try {
      Auth.resetCustomerAuthLimitsForTests("_", email);
      expect(await Auth.requestQuoteAccessCode({ quoteNumber: q.numero, email }, { ip: null })).toEqual({ status: "sent" });
      await flush();
      expect(await activeCodes(email)).toBe(1);                      // emitido (o cliente pede outro quando o e-mail voltar)
      expect(logs.join("\n")).not.toMatch(/\b\d{6}\b/); expect(logs.join("\n")).not.toContain(email);
      expect(JSON.stringify(await db.auditLog.findMany({ where: { entityId: q.id } }))).not.toMatch(/\b\d{6}\b/);
    } finally { setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } }); }
  });
  it("falha da auditoria desfaz a resposta inteira (auditoria e troca na MESMA transação)", async () => {
    const q = await quoteSent("audit.falha@exemplo.com"); const c = await prove(q.numero, "audit.falha@exemplo.com");
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION sec01_fail_audit() RETURNS trigger AS $$ BEGIN IF NEW.entity_id = '${q.id}' AND NEW.action = 'quote.status.accepted' THEN RAISE EXCEPTION 'auditoria indisponível'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER sec01_fail_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION sec01_fail_audit()`);
    try {
      await expect(Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() })).rejects.toThrow();
      expect(await status(q.id)).toBe("sent");
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS sec01_fail_audit ON audit_logs`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS sec01_fail_audit()`);
    }
    expect(await Q.respondToQuote({ quoteId: q.id, accept: true, seenValues: await seen(q.id) }, access(c), { ip: ip() })).toMatchObject({ status: "accepted", changed: true });
  });
  it("conta: sem e-mail comprovado ou com sessão revogada/expirada não dá acesso; comprovada e ativa dá", async () => {
    const email = "conta.real@exemplo.com"; const q = await quoteSent(email);
    const cust = await db.customer.upsert({ where: { email }, update: { emailVerifiedAt: null }, create: { email, name: "Conta Real" } });
    const mk = async (data: object = {}) => { const token = `tok-${Math.random().toString(36).slice(2)}-${"x".repeat(40)}`.slice(0, 64);
      await db.customerSession.create({ data: { customerId: cust.id, tokenHash: Auth.sessionTokenHash(token), expiresAt: futuro(), ...data } }); return token; };
    const viaSessao = async (token: string) => Q.findCustomerQuote({ quoteNumber: q.numero }, { customerEmail: (await Auth.resolveCustomerSession(token))?.email ?? null });
    const t1 = await mk();
    expect(await viaSessao(t1)).toBeNull();                                                     // e-mail não comprovado
    await db.customer.update({ where: { id: cust.id }, data: { emailVerifiedAt: new Date() } });
    expect(await viaSessao(t1)).not.toBeNull();                                                 // comprovado + sessão ativa
    expect(await viaSessao(await mk({ revokedAt: new Date() }))).toBeNull();                    // revogada
    expect(await viaSessao(await mk({ createdAt: new Date(Date.now() - 5000), lastSeenAt: new Date(Date.now() - 5000), expiresAt: new Date(Date.now() - 1000) }))).toBeNull();   // expirada
  });
  it("limites compartilhados pedido × orçamento (decisão: protegem a MESMA caixa de entrada e o mesmo IP)", async () => {
    const email = "compartilhado@exemplo.com"; const i = ip(); Auth.resetCustomerAuthLimitsForTests(i, email);
    await Auth.requestOrderLookupCode({ orderNumber: "424242", email }, { ip: i });
    await Auth.requestQuoteAccessCode({ quoteNumber: "424242", email }, { ip: i });
    await Auth.requestOrderLookupCode({ orderNumber: "434343", email }, { ip: i });
    expect(await Auth.requestQuoteAccessCode({ quoteNumber: "434343", email }, { ip: i })).toEqual({ status: "limited" });
    expect(await Auth.requestOrderLookupCode({ orderNumber: "444444", email }, { ip: i })).toEqual({ status: "limited" });
    await flush();
  });
});
