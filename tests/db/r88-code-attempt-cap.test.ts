/**
 * R-88 — teto de tentativas erradas de código (decisão do dono, 10/10/2026). Antes: só 5 tentativas POR CÓDIGO e limite por
 * IP; cada código novo trazia mais 5 (≈35% de confirmar um e-mail alheio em 30 dias). Agora:
 *  - 10 tentativas erradas por e-mail e finalidade em 24 h, numa soma DURÁVEL que conta igual para qualquer e-mail digitado
 *    (sem oráculo de conta, pedido ou orçamento) → depois, nenhum código vale até a janela acabar (`locked`), nem o certo;
 *  - teto diário de códigos por endereço (nas telas neutras, sem mudar a resposta);
 *  - login de conta não confirmada não emite código a cada vez (mesmo navegador reaproveita; outro navegador tem limite).
 * Plano: docs/05-seguranca/R-88_TETO_TENTATIVAS_CODIGO.md. Banco `_test`; e-mails capturados por um sender de teste.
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
import { updateSetting } from "@/modules/settings/settings.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Q from "@/modules/quotes/quotes.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000880", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const IP = "198.51.100.88";
const SENHA = "bancada de testes azul";
const NOVA = "outra frase bem comprida";
const sent: EmailMessage[] = [];
const flush = async () => { await Auth.settleQuoteCodeIssuesForTests(); await new Promise((r) => setTimeout(r, 30)); };
const mails = (to: string, subject: RegExp) => sent.filter((m) => m.to === to && subject.test(m.subject));
const lastCode = (to: string, subject: RegExp) => { const m = mails(to, subject).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)![1]! : null; };
const other = (c: string | null) => (c === "000000" ? "111111" : "000000");
const reset = (email: string) => Auth.resetCustomerAuthLimitsForTests(IP, email);
const failures = async (purpose: string) =>
  (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM access_code_failures WHERE purpose = ${purpose}`)[0]!.n;
const futuro = () => new Date(Date.now() + 5 * 86_400_000);
const MAX = customerAccount.code.maxAttempts;   // 5 por código
let off100 = "";

async function guestOrder(email: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  const r = await placeOrder(t, null, { name: "Cliente R88", email, phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  if (!("orderNumber" in r)) throw new Error(`pedido falhou: ${JSON.stringify(r)}`);
  return String(r.orderNumber);
}
async function quoteSent(email: string) {
  const r = await Q.requestQuote({ name: "Cliente R88", email, phone: "11999994444", items: [{ offerId: off100, quantity: 2 }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { validUntil: futuro(), shippingCents: 0 }); // R-73(e): só envia com frete definido
  await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  return r.quoteNumber;
}
async function register(email: string) {
  reset(email);
  const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
  if (s.status !== "sent") throw new Error("cadastro falhou");
  await flush();
  const r = await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, s.ticket, { ip: IP });
  if (!r.ok) throw new Error("confirmação falhou");
}

/**
 * Uma "finalidade" de código vista de fora: pedir um código (resposta neutra) e tentar um código. `wrong(n)` erra n vezes,
 * pedindo código novo a cada `MAX` erros (o limite por código continua valendo), e devolve o último código emitido.
 */
type Flow = { request: () => Promise<unknown>; verify: (code: string) => Promise<unknown>; last: () => string | null };
async function wrong(f: Flow, n: number) {
  for (let i = 0; i < n; i++) {
    if (i % MAX === 0) { await f.request(); await flush(); }
    expect(await f.verify(other(f.last())), `tentativa errada ${i + 1}`).toMatchObject({ ok: false, reason: "invalid" });
  }
}
/** Chega a 10 erradas com um código AINDA VÁLIDO na mão (emitido antes do teto) e devolve esse código. */
async function lockWithLiveCode(f: Flow) {
  await wrong(f, 9);                       // 5 no 1º código + 4 no 2º
  await f.request(); await flush();        // 3º código, emitido antes do teto
  const live = f.last()!;
  expect(await f.verify(other(live))).toMatchObject({ ok: false, reason: "invalid" });   // 10ª errada
  return live;
}

const resetFlow = (email: string): Flow => ({
  request: () => { reset(email); return Auth.requestPasswordReset({ email }, { ip: IP }); },
  verify: (code) => { reset(email); return Auth.resetPassword({ email, code, password: NOVA, confirm: NOVA }, { ip: IP }); },
  last: () => lastCode(email, /Redefinição/),
});
const lookupFlow = (email: string, orderNumber: string, emailForCode = email): Flow => ({
  request: () => { reset(email); return Auth.requestOrderLookupCode({ email, orderNumber }, { ip: IP }); },
  verify: (code) => { reset(email); return Auth.verifyOrderLookupCode({ email, orderNumber, code }, { ip: IP }); },
  last: () => lastCode(emailForCode, /código/i),
});
const quoteFlow = (email: string, quoteNumber: string, emailForCode = email): Flow => ({
  request: () => { reset(email); return Auth.requestQuoteAccessCode({ quoteNumber, email }, { ip: IP }); },
  verify: (code) => { reset(email); return Auth.verifyQuoteAccessCode({ quoteNumber, email, code }, { ip: IP }); },
  last: () => lastCode(emailForCode, /código/i),
});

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
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 100_000 });
  await setProductStatus(admin, pix.id, "active");
  await updateSetting(admin, "store.origin_zip", "01001-000");
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
});
beforeEach(() => { Auth.resetCustomerAuthLimitsForTests(IP); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-88 — 10 tentativas erradas por e-mail e finalidade em 24 h; depois nenhum código vale", () => {
  it("redefinição de senha: o código CERTO, emitido antes do teto, é recusado (`locked`) e a senha não muda", async () => {
    const email = "r88-reset@exemplo.com"; await register(email);
    const f = resetFlow(email);
    const live = await lockWithLiveCode(f);
    expect(await f.verify(live)).toEqual({ ok: false, reason: "locked" });
    reset(email);
    expect((await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP })).status).toBe("ok");   // a senha de antes continua
  });

  it("confirmação de e-mail: idem — o código do mesmo navegador não confirma depois do teto", async () => {
    const email = "r88-confirma@exemplo.com"; reset(email);
    const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    const f: Flow = {
      request: async () => { reset(email); return Auth.resendConfirmation(s.ticket); },
      verify: (code) => { reset(email); return Auth.confirmEmail({ code }, s.ticket, { ip: IP }); },
      last: () => lastCode(email, /Confirme/),
    };
    // o cadastro já emitiu o 1º código: 5 erradas nele, depois o fluxo normal
    for (let i = 0; i < MAX; i++) expect(await f.verify(other(f.last()))).toMatchObject({ ok: false, reason: "invalid" });
    for (let i = 0; i < 4; i++) { if (i === 0) { await f.request(); await flush(); } expect(await f.verify(other(f.last()))).toMatchObject({ ok: false, reason: "invalid" }); }
    await f.request(); await flush();
    const live = f.last()!;
    expect(await f.verify(other(live))).toMatchObject({ ok: false, reason: "invalid" });   // 10ª
    expect(await f.verify(live)).toEqual({ ok: false, reason: "locked" });
    expect((await db.customer.findUniqueOrThrow({ where: { email }, select: { emailVerifiedAt: true } })).emailVerifiedAt).toBeNull();
  });

  it("consulta de pedido: o e-mail do pedido e um e-mail qualquer chegam ao `locked` do MESMO jeito (sem oráculo)", async () => {
    const email = "r88-pedido@exemplo.com"; const numero = await guestOrder(email);
    const real = lookupFlow(email, numero);
    const live = await lockWithLiveCode(real);
    expect(await real.verify(live)).toEqual({ ok: false, reason: "locked" });

    const alheio = lookupFlow("r88-nao-e-o-dono@exemplo.com", numero);
    await wrong(alheio, 10);   // sem código nenhum emitido para ele: as erradas contam igual
    expect(await alheio.verify("123456")).toEqual({ ok: false, reason: "locked" });
    // pedido que não existe: também conta (senão o aviso diria quais números existem)
    const inexistente = lookupFlow("r88-qualquer@exemplo.com", "999999");
    await wrong(inexistente, 10);
    expect(await inexistente.verify("123456")).toEqual({ ok: false, reason: "locked" });
  });

  it("consulta de orçamento: destinatário e não destinatário chegam ao `locked` do mesmo jeito", async () => {
    const email = "r88-orcamento@exemplo.com"; const numero = await quoteSent(email);
    const real = quoteFlow(email, numero);
    const live = await lockWithLiveCode(real);
    expect(await real.verify(live)).toEqual({ ok: false, reason: "locked" });
    const alheio = quoteFlow("r88-orcamento-alheio@exemplo.com", numero);
    await wrong(alheio, 10);
    expect(await alheio.verify("123456")).toEqual({ ok: false, reason: "locked" });
  });

  it("redefinição para e-mail SEM conta chega ao `locked` como o de uma conta (sem oráculo de cadastro)", async () => {
    const f = resetFlow("r88-sem-conta@exemplo.com");
    await wrong(f, 10);
    expect(await f.verify("123456")).toEqual({ ok: false, reason: "locked" });
  });

  it("a soma é por finalidade e acaba com a janela de 24 h", async () => {
    const email = "r88-janela@exemplo.com"; const pedido = await guestOrder(email); const orc = await quoteSent(email);
    const q = quoteFlow(email, orc);
    await wrong(q, 10);
    expect(await q.verify("123456")).toEqual({ ok: false, reason: "locked" });
    // outra finalidade, mesmo e-mail: segue normal
    const p = lookupFlow(email, pedido);
    await p.request(); await flush();
    expect(await p.verify(p.last()!)).toMatchObject({ ok: true });
    // depois de 24 h, o orçamento volta a aceitar código
    await db.$executeRaw`UPDATE access_code_failures SET created_at = now() - interval '25 hours' WHERE purpose = 'quote_access'`;
    await q.request(); await flush();
    expect(await q.verify(q.last()!)).toMatchObject({ ok: true });
  });

  it("depois do teto, a emissão para (resposta neutra igual, nenhum e-mail novo) e a soma não cresce sozinha", async () => {
    const email = "r88-emissao@exemplo.com"; const numero = await guestOrder(email);
    const f = lookupFlow(email, numero);
    await wrong(f, 10);
    const antes = mails(email, /código/i).length; const falhas = await failures("order_lookup");
    expect(await f.request()).toEqual({ status: "sent" }); await flush();
    expect(mails(email, /código/i).length).toBe(antes);
    expect(await f.verify("123456")).toEqual({ ok: false, reason: "locked" });
    expect(await failures("order_lookup")).toBe(falhas);   // recusar no teto não grava mais nada
  });

  it("desbloqueio antecipado (operação): apaga só a finalidade pedida, auditado com operador e cliente, sem o e-mail", async () => {
    const email = "r88-desbloqueio@exemplo.com"; const numero = await guestOrder(email);
    const f = lookupFlow(email, numero);
    await wrong(f, 10);
    const r = resetFlow(email);
    await wrong(r, 10);
    const out = await Auth.clearAccessCodeFailures(email, { purpose: "order_lookup", operator: "Eduardo (WhatsApp)" });
    expect(out.deletedFailures).toBe(10);
    await f.request(); await flush();
    expect(await f.verify(f.last()!)).toMatchObject({ ok: true });
    expect(await r.verify("123456")).toEqual({ ok: false, reason: "locked" });   // a outra finalidade continua travada
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "customer.access_codes_unlocked" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log)).not.toMatch(/@|exemplo/);
    expect(log.after).toMatchObject({ purpose: "order_lookup", operator: "Eduardo (WhatsApp)", deletedFailures: 10 });
    const cliente = await db.customer.findUniqueOrThrow({ where: { email }, select: { id: true } });
    expect(log.entityId).toBe(cliente.id);   // quem foi desbloqueado, pelo id (nunca o e-mail)
    await expect(Auth.clearAccessCodeFailures(email, { operator: "" })).rejects.toThrow();   // sem operador, nada
    // uso antigo (`<e-mail> [finalidade]`) ou e-mail no lugar do nome: recusado, nada apagado (revisão do delta, achado 3)
    await expect(Auth.clearAccessCodeFailures(email, { operator: "order_lookup" })).rejects.toThrow();
    await expect(Auth.clearAccessCodeFailures(email, { operator: email })).rejects.toThrow();
    expect(await r.verify("123456")).toEqual({ ok: false, reason: "locked" });
    // com finalidade, os códigos das outras seguem no teto de envio — o script avisa (achado 2a)
    expect(out.remainingCodes).toBeGreaterThan(0);
  });

  it("desbloqueio também libera o teto diário de envio (revisão do PR #34)", async () => {
    const email = "r88-desbloqueio-envio@exemplo.com"; const numero = await guestOrder(email);
    for (let i = 0; i < customerAccount.code.maxIssuedPerWindow + 2; i++) { reset(email); await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }); }
    await flush();
    const antes = mails(email, /código/i).length;
    expect(antes).toBe(customerAccount.code.maxIssuedPerWindow);
    await Auth.clearAccessCodeFailures(email, { operator: "teste" });
    const f = lookupFlow(email, numero);
    await f.request(); await flush();
    expect(mails(email, /código/i).length).toBe(antes + 1);
    expect(await f.verify(f.last()!)).toMatchObject({ ok: true });
  });

  it("consulta de orçamentos por e-mail (a tela real): `locked` depois de 10 erradas", async () => {
    const email = "r88-lista@exemplo.com"; await quoteSent(email);
    const f: Flow = {
      request: () => { reset(email); return Auth.requestQuoteListCode({ email }, { ip: IP }); },
      verify: (code) => { reset(email); return Auth.verifyQuoteListCode({ email, code }, { ip: IP }); },
      last: () => lastCode(email, /código/i),
    };
    const live = await lockWithLiveCode(f);
    expect(await f.verify(live)).toEqual({ ok: false, reason: "locked" });
    expect(await db.quoteViewerSession.count({ where: { email } })).toBe(0);
  });

  it("login de conta não confirmada com a confirmação travada → `locked` (nenhum código emitido)", async () => {
    const email = "r88-login-travado@exemplo.com"; reset(email);
    const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    for (let i = 0; i < 10; i++) {
      if (i > 0 && i % MAX === 0) { reset(email); await Auth.resendConfirmation(s.ticket); await flush(); }
      reset(email); await Auth.confirmEmail({ code: other(lastCode(email, /Confirme/)) }, s.ticket, { ip: IP });
    }
    const antes = await db.customerAccessCode.count({ where: { email } });
    reset(email);
    expect(await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP })).toEqual({ status: "locked" });
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(antes);
  });

  it("limpeza diária: apaga só as tentativas com mais de 2 dias", async () => {
    await db.$executeRaw`INSERT INTO access_code_failures (subject_hash, purpose, created_at) VALUES (${"a".repeat(64)}, 'order_lookup', now() - interval '3 days'), (${"b".repeat(64)}, 'order_lookup', now() - interval '1 day')`;
    const r = await Auth.purgeAccessCodeFailures();
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    const left = await db.$queryRaw<{ s: string }[]>`SELECT subject_hash AS s FROM access_code_failures WHERE subject_hash IN (${"a".repeat(64)}, ${"b".repeat(64)})`;
    expect(left.map((x) => x.s)).toEqual(["b".repeat(64)]);
  });

  it("o e-mail não é gravado na contagem (só um HMAC de 64 caracteres)", async () => {
    const rows = await db.$queryRaw<Record<string, unknown>[]>`SELECT subject_hash, purpose, created_at::text AS created_at FROM access_code_failures`;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(JSON.stringify(r)).not.toMatch(/@|exemplo/);
      expect(String(r.subject_hash)).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("concorrência: 15 tentativas erradas simultâneas gravam no máximo 10", async () => {
    const email = "r88-concorrencia@exemplo.com"; const numero = await guestOrder(email);
    reset(email); await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }); await flush();
    const antes = await failures("order_lookup");
    reset(email);
    const rs = await Promise.all(Array.from({ length: 15 }, () => Auth.verifyOrderLookupCode({ email, orderNumber: numero, code: other(lastCode(email, /código/i)) }, { ip: IP })));
    expect(await failures("order_lookup") - antes).toBe(10);
    expect(rs.filter((r) => (r as { reason?: string }).reason === "locked").length).toBe(5);
  });
});

describe("R-88 — teto diário de códigos por endereço", () => {
  it("consulta de pedido: a partir do 21º pedido de código no dia, nada é emitido nem enviado; a resposta não muda", async () => {
    const email = "r88-diario@exemplo.com"; const numero = await guestOrder(email);
    for (let i = 0; i < 25; i++) {
      reset(email);
      expect(await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP })).toEqual({ status: "sent" });
    }
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(customerAccount.code.maxIssuedPerWindow);
    expect(mails(email, /código/i).length).toBe(customerAccount.code.maxIssuedPerWindow);
  });

  /**
   * Revisão do PR #34 (achado 1, ALTA): o teto diário soma TODAS as finalidades, inclusive os códigos de orçamento, que só
   * existem quando há orçamento. Quem cria uma conta não confirmada com o e-mail da vítima (sabe a senha) enchia o teto até
   * 19, pedia o código de orçamento (resposta neutra) e via no login `limited` (tem orçamento) × `unverified` (não tem).
   * Agora o login responde IGUAL com e sem teto — e não emite nada além do teto.
   */
  async function attackerPrefill(email: string) {
    reset(email);
    expect((await Auth.signUp({ name: "Atacante", email, password: SENHA, confirm: SENHA }, { ip: IP })).status).toBe("sent");   // 1
    for (let i = 0; i < customerAccount.code.maxIssuedPerWindow - 2; i++) { reset(email); await Auth.requestPasswordReset({ email }, { ip: IP }); }   // +18
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(customerAccount.code.maxIssuedPerWindow - 1);
  }
  const loginShape = async (email: string) => {
    reset(email);
    const r = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP });   // navegador novo (sem bilhete)
    return r.status === "unverified" ? { status: r.status, ticketEmail: r.ticket.email } : { status: r.status };
  };

  it("sem oráculo de orçamento pelo login: \"este e-mail tem orçamento?\" dá a mesma resposta", async () => {
    const alvo = "r88-oraculo-alvo@exemplo.com"; const controle = "r88-oraculo-controle@exemplo.com";
    await quoteSent(alvo);
    const out: Record<string, unknown> = {};
    for (const e of [alvo, controle]) {
      await attackerPrefill(e);
      reset(e); expect(await Auth.requestQuoteListCode({ email: e }, { ip: IP })).toEqual({ status: "sent" }); await flush();
      out[e] = await loginShape(e);
    }
    expect(out[alvo]).toEqual({ status: "unverified", ticketEmail: alvo });
    expect(out[controle]).toEqual({ status: "unverified", ticketEmail: controle });
    // tetos separados (revisão do delta): os códigos de CONTA param em 20, com ou sem o código de orçamento
    expect(await db.customerAccessCode.count({ where: { email: alvo, purpose: { in: ["verify_email", "password_reset"] } } })).toBe(customerAccount.code.maxIssuedPerWindow);
  });

  it("sem oráculo de destinatário pelo login: \"este e-mail é o do orçamento N?\" dá a mesma resposta", async () => {
    const dono = "r88-oraculo-dest@exemplo.com"; const chute = "r88-oraculo-chute@exemplo.com";
    const n = await quoteSent(dono);
    const out: Record<string, unknown> = {};
    for (const e of [dono, chute]) {
      await attackerPrefill(e);
      reset(e); expect(await Auth.requestQuoteAccessCode({ quoteNumber: n, email: e }, { ip: IP })).toEqual({ status: "sent" }); await flush();
      out[e] = await loginShape(e);
    }
    expect(out[dono]).toEqual({ status: "unverified", ticketEmail: dono });
    expect(out[chute]).toEqual({ status: "unverified", ticketEmail: chute });
  });

  /**
   * Revisão do delta (achado 1, ALTA): o 1º login ficou igual, mas a partir do 2º o oráculo voltava — com o teto cheio por
   * códigos de orçamento, o bilhete devolvido não tinha código preso e cada login trocava o token (e o 4º dava `limited`),
   * enquanto sem orçamento o login reaproveitava. Agora o teto que decide os códigos de CONTA conta só os de conta.
   */
  async function loginSequence(email: string) {
    const out: string[] = []; let ticket: Auth.ConfirmationTicket | undefined;
    for (let i = 0; i < 4; i++) {
      Auth.resetCustomerAuthLimitsForTests(IP);   // só o IP: o limite de reenvio por e-mail faz parte do comportamento observado
      const r = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket });
      if (r.status !== "unverified") { out.push(r.status); continue; }
      out.push(ticket && r.ticket.token === ticket.token ? "reaproveitou" : "novo");
      ticket = r.ticket;
    }
    return out;
  }

  it("sem oráculo nos logins seguintes: 4 logins carregando o bilhete devolvido dão a MESMA sequência", async () => {
    const alvo = "r88-seq-alvo@exemplo.com"; const controle = "r88-seq-controle@exemplo.com";
    const dono = "r88-seq-dest@exemplo.com"; const chute = "r88-seq-chute@exemplo.com";
    await quoteSent(alvo); const n = await quoteSent(dono);
    const out: Record<string, string[]> = {};
    for (const e of [alvo, controle]) {
      await attackerPrefill(e);
      reset(e); await Auth.requestQuoteListCode({ email: e }, { ip: IP }); await flush();
      out[e] = await loginSequence(e);
    }
    for (const e of [dono, chute]) {
      await attackerPrefill(e);
      reset(e); await Auth.requestQuoteAccessCode({ quoteNumber: n, email: e }, { ip: IP }); await flush();
      out[e] = await loginSequence(e);
    }
    // R-99 (revisão do PR #47): todo login que dá "Falta confirmar" conta no limite de reenvio — o 4º em 15 min é limitado.
    // Como o comprovante agora é mantido com ou sem código, quem vigia a SEPARAÇÃO dos tetos (consulta × conta) são os testes
    // "tetos separados" e "sem oráculo de orçamento pelo login" — esta sequência vigia a igualdade entre os casos
    expect(out[alvo]).toEqual(["novo", "reaproveitou", "reaproveitou", "limited"]);
    expect(out[controle]).toEqual(out[alvo]);
    expect(out[dono]).toEqual(out[alvo]);
    expect(out[chute]).toEqual(out[alvo]);
  });

  it("tetos separados: códigos de consulta não travam os de conta; os de conta contam no teto das consultas", async () => {
    const email = "r88-tetos@exemplo.com"; const numero = await guestOrder(email);
    for (let i = 0; i < customerAccount.code.maxIssuedPerWindow; i++) { reset(email); await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }); }
    await flush();
    expect(await db.customerAccessCode.count({ where: { email, purpose: "order_lookup" } })).toBe(customerAccount.code.maxIssuedPerWindow);
    // a conta (o cliente cria agora) ainda recebe o código de confirmação
    reset(email);
    const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    expect(await db.customerAccessCode.count({ where: { email, purpose: "verify_email" } })).toBe(1);
    // e a consulta continua no teto (conta tudo)
    reset(email); await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }); await flush();
    expect(await db.customerAccessCode.count({ where: { email, purpose: "order_lookup" } })).toBe(customerAccount.code.maxIssuedPerWindow);
  });

  it("os códigos de conta contam no teto das consultas: 20 \"esqueci minha senha\" travam a consulta de pedido", async () => {
    const email = "r88-conta-trava-consulta@exemplo.com"; const numero = await guestOrder(email);
    for (let i = 0; i < customerAccount.code.maxIssuedPerWindow; i++) { reset(email); await Auth.requestPasswordReset({ email }, { ip: IP }); }
    await flush();
    expect(await db.customerAccessCode.count({ where: { email, purpose: "password_reset" } })).toBe(customerAccount.code.maxIssuedPerWindow);
    reset(email); await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }); await flush();
    expect(await db.customerAccessCode.count({ where: { email, purpose: "order_lookup" } })).toBe(0);
  });

  it("finalidades DIFERENTES ao mesmo tempo na fronteira: só a trava por endereço segura o teto (20)", async () => {
    const email = "r88-fronteira-mista@exemplo.com"; const numero = await guestOrder(email); await quoteSent(email);
    for (let i = 0; i < customerAccount.code.maxIssuedPerWindow - 1; i++) { reset(email); await Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }); }
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(customerAccount.code.maxIssuedPerWindow - 1);   // 19
    // consulta de pedido e lista de orçamentos têm travas de escopo DIFERENTES: sem a trava por endereço, as duas veriam 19
    reset(email);
    await Promise.all([
      Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }), Auth.requestQuoteListCode({ email }, { ip: IP }),
      Auth.requestOrderLookupCode({ email, orderNumber: numero }, { ip: IP }), Auth.requestQuoteListCode({ email }, { ip: IP }),
    ]);
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(customerAccount.code.maxIssuedPerWindow);
  });

  it("emissões simultâneas na fronteira do teto não passam de 20", async () => {
    const email = "r88-fronteira@exemplo.com"; await register(email);   // 1 código de confirmação
    for (let i = 0; i < customerAccount.code.maxIssuedPerWindow - 2; i++) { reset(email); await Auth.requestPasswordReset({ email }, { ip: IP }); }
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(customerAccount.code.maxIssuedPerWindow - 1);   // 19
    // 3 pedidos simultâneos (o limite em memória deixa passar 3) disputam UMA vaga no banco
    reset(email);
    await Promise.all(Array.from({ length: 3 }, () => Auth.requestPasswordReset({ email }, { ip: IP })));
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(customerAccount.code.maxIssuedPerWindow);
  });
});

describe("R-88 — login de conta não confirmada não emite código a cada vez", () => {
  it("mesmo navegador com o código ainda válido: reaproveita (nenhum e-mail novo, mesmo bilhete)", async () => {
    const email = "r88-relogin@exemplo.com"; reset(email);
    const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    const antes = mails(email, /Confirme/).length;
    for (let i = 0; i < 3; i++) {
      reset(email);
      const r = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket: s.ticket });
      expect(r).toMatchObject({ status: "unverified", ticket: { token: s.ticket.token } });
    }
    await flush();
    expect(mails(email, /Confirme/).length).toBe(antes);
    // o código do e-mail original continua confirmando
    expect(await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, s.ticket, { ip: IP })).toMatchObject({ ok: true });
  });

  it("bilhete de outro e-mail ou token inválido: não reaproveita (emite novo)", async () => {
    const email = "r88-bilhete@exemplo.com"; reset(email);
    const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    const outro = await Auth.signUp({ name: "Outro", email: "r88-bilhete-outro@exemplo.com", password: SENHA, confirm: SENHA }, { ip: IP });
    if (outro.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    for (const ticket of [outro.ticket, { token: "curto", email }, { token: s.ticket.token, email: "r88-bilhete-outro@exemplo.com" }]) {
      Auth.resetCustomerAuthLimitsForTests(IP, email);
      const r = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket });
      expect(r.status).toBe("unverified");
      if (r.status === "unverified") expect(r.ticket.token).not.toBe(s.ticket.token);
    }
  });

  it("bilhete com o código VENCIDO (e ainda o último emitido): o login no mesmo navegador emite outro, preso ao MESMO bilhete (R-99)", async () => {
    const email = "r88-bilhete-vencido@exemplo.com"; reset(email);
    const s = await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    const vivo = await db.customerAccessCode.findFirstOrThrow({ where: { email, purpose: "verify_email", consumedAt: null } });
    await db.customerAccessCode.update({ where: { id: vivo.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    const antes = mails(email, /Confirme/).length;
    const r = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket: s.ticket });
    expect(r).toMatchObject({ status: "unverified", ticket: { token: s.ticket.token } });   // o comprovante válido é mantido
    await flush();
    expect(mails(email, /Confirme/).length).toBe(antes + 1);                              // e um código novo vai preso a ele
    expect(await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, s.ticket, { ip: IP })).toMatchObject({ ok: true });
  });

  it("outro navegador: emite, mas no máximo 3 a cada 15 min por e-mail (o limite de reenvio)", async () => {
    const email = "r88-navegadores@exemplo.com"; reset(email);
    expect((await Auth.signUp({ name: "Cliente R88", email, password: SENHA, confirm: SENHA }, { ip: IP })).status).toBe("sent");
    await flush();
    const antes = mails(email, /Confirme/).length;
    const results = [];
    for (let i = 0; i < 4; i++) {
      Auth.resetCustomerAuthLimitsForTests(IP);   // só o IP: o limite por e-mail é o que está em teste
      results.push((await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP })).status);
    }
    await flush();
    expect(results).toEqual(["unverified", "unverified", "unverified", "limited"]);
    expect(mails(email, /Confirme/).length).toBe(antes + 3);
  });
});
