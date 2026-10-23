/**
 * "Entrar com o Google" — M-1 da auditoria de 23/10/2026 (comentário 6358468592 no #100) e baixas B-1, B-5 e B-6.
 * Fora do Gmail, o `email_verified` do Google diz que o e-mail foi comprovado quando a conta Google NASCEU, não que a pessoa
 * ainda o controla. Com linha existente, o Google só entra direto para `@gmail.com`/`@googlemail.com`; nos outros domínios
 * pede um código mandado AGORA ao próprio e-mail, preso a este navegador. Sem linha, criar continua igual.
 * Ver docs/05-seguranca/LOGIN_GOOGLE.md §10. Os endereços `@gmail.com` daqui são fictícios (só o domínio importa à regra).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as G from "@/modules/customers/customer-oauth.service";
import { isGoogleOwnedEmail } from "@/modules/customers/google-oauth";
import { executeAnonymization } from "@/modules/privacy/privacy-anonymize.service";
import { validateCoupon } from "@/modules/coupons/coupons.service";
import { updateCustomerProfile } from "@/modules/customers/customer-account.service";
import { orderFor, setupStore } from "./helpers/stage25";
import type { ExchangeInput, ExchangeResult, IdentityProvider } from "@/modules/customers/ports/identity-provider";

const IP = "198.51.100.117";
const sent: EmailMessage[] = [];
const flush = () => new Promise((r) => setTimeout(r, 30));

class FakeIdp implements IdentityProvider {
  id = "teste"; isFixture = true;
  next: (i: ExchangeInput) => Promise<ExchangeResult> = async () => ({ ok: false, error: "invalid_grant" });
  isConfigured() { return true; }
  authorizationUrl(i: { state: string; nonce: string; codeChallenge: string; redirectUri: string }) {
    const u = new URL("https://idp.exemplo.com/auth");
    for (const [k, v] of Object.entries(i)) u.searchParams.set(k, v);
    return u.toString();
  }
  async exchangeCode(i: ExchangeInput) { return this.next(i); }
}
let idp: FakeIdp;
const identity = (email: string, name: string | null = "Nome do Google") =>
  (i: ExchangeInput): Promise<ExchangeResult> => Promise.resolve({ ok: true, identity: { email, emailVerified: true, name, nonce: i.nonce } });

async function signIn(email: string, name: string | null = "Nome do Google", back = "/minha-conta") {
  idp.next = identity(email, name);
  const s = await G.startGoogleSignIn(back, { ip: IP });
  if (!s.ok) throw new Error(`início recusado: ${s.reason}`);
  return G.finishGoogleSignIn({ code: "codigo-do-google", state: new URL(s.url).searchParams.get("state")! }, s.cookie.value, { ip: IP });
}
/** O código de 6 dígitos do último e-mail mandado ao endereço. */
const lastCode = async (to: string) => { await flush(); const m = sent.filter((x) => x.to === to).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)?.[1] ?? null : null; };
/** Revisão do #101 (6361035142, item 1): fora do Gmail TODA entrada pede o código, inclusive a que cria a conta — a volta, o código do e-mail e a confirmação. */
async function signInWithCode(email: string, name: string | null = "Nome do Google") {
  const r = await signIn(email, name);
  if (r.ok || r.reason !== "code") return r;
  return G.confirmGoogleSignInCode({ code: await lastCode(email) }, r.ticket, { ip: IP });
}
const sessions = (customerId: string) => db.customerSession.count({ where: { customerId, revokedAt: null } });
const audits = (id: string, action: string) => db.auditLog.findMany({ where: { entityType: "customer", entityId: id, action } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
});
beforeEach(() => {
  idp = new FakeIdp(); G.setIdentityProviderForTests(idp);
  env.CUSTOMER_GOOGLE_SIGNIN = "on";
  Auth.resetCustomerAuthLimitsForTests(IP); G.resetGoogleSignInLimitsForTests(IP);
});
afterEach(() => { env.CUSTOMER_GOOGLE_SIGNIN = "off"; });
afterAll(async () => { G.setIdentityProviderForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("quem é dono do endereço", () => {
  it("só @gmail.com e @googlemail.com (o domínio inteiro, sem confundir com parecidos)", () => {
    expect(isGoogleOwnedEmail("pessoa.ficticia@gmail.com")).toBe(true);
    expect(isGoogleOwnedEmail("Pessoa.Ficticia@GoogleMail.com")).toBe(true);
    for (const e of ["pessoa@exemplo.com", "pessoa@gmail.com.br", "pessoa@notgmail.com", "pessoa@gmail.co", "pessoa@mail.gmail.com", "gmail.com@exemplo.com", "pessoa@googlemail.com.exemplo.com"])
      expect(isGoogleOwnedEmail(e), e).toBe(false);
  });
});

describe("M-1: conta que já existe, e-mail que NÃO é Gmail → código no e-mail antes de entrar", () => {
  it("conta comprovada: nenhuma sessão, nada muda; o código vai para o próprio e-mail e só vale neste navegador", async () => {
    const email = "ex.funcionario@exemplo.com";
    const c = await db.customer.create({ data: { email, name: "Dona Atual", phone: "11911112222", document: "52998224725", documentType: "cpf", passwordHash: "hash-existente", emailVerifiedAt: new Date("2026-09-01T00:00:00Z") } });
    const r = await signIn(email, "Quem Tinha o E-mail Antes", "/checkout");
    expect(r).toMatchObject({ ok: false, reason: "code", back: "/checkout" });
    if (r.ok || r.reason !== "code") throw new Error("devia pedir código");
    expect(r.ticket.email).toBe(email);
    expect(await sessions(c.id)).toBe(0);
    expect(await audits(c.id, "customer.login_google")).toHaveLength(0);
    expect(await db.customer.findUniqueOrThrow({ where: { id: c.id }, select: { name: true, phone: true, document: true, passwordHash: true } }))
      .toEqual({ name: "Dona Atual", phone: "11911112222", document: "52998224725", passwordHash: "hash-existente" });
    const code = await lastCode(email);
    expect(code).toMatch(/^\d{6}$/);
    // o código certo em OUTRO navegador (outro comprovante) não abre nada
    const outro = { ...r.ticket, token: "outro-navegador-".padEnd(43, "x") };
    expect(await G.confirmGoogleSignInCode({ code }, outro, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await sessions(c.id)).toBe(0);
    // neste navegador, com o código: entra; a conta comprovada continua como estava (§3)
    const ok = await G.confirmGoogleSignInCode({ code }, r.ticket, { ip: IP });
    expect(ok).toMatchObject({ ok: true });
    if (!ok.ok) throw new Error("x");
    expect(await Auth.resolveCustomerSession(ok.session.token)).toMatchObject({ id: c.id });
    expect(await db.customer.findUniqueOrThrow({ where: { id: c.id }, select: { name: true, passwordHash: true } })).toEqual({ name: "Dona Atual", passwordHash: "hash-existente" });
    expect((await audits(c.id, "customer.login_google"))[0]!.after).toMatchObject({ created: false, comCodigo: true });
    // uso único: o mesmo código não abre outra sessão (resposta perdida / recarregar)
    expect(await G.confirmGoogleSignInCode({ code }, r.ticket, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await sessions(c.id)).toBe(1);
  });

  it("linha de VISITANTE (compra sem conta) também pede código; com ele, vira conta pelas regras do R-104", async () => {
    const email = "visitante.empresa@exemplo.com";
    const c = await db.customer.create({ data: { email, name: "Quem Comprou", phone: "11933334444", document: "52998224725", documentType: "cpf", isGuest: true } });
    const r = await signIn(email, "Dona Real");
    expect(r).toMatchObject({ ok: false, reason: "code" });
    if (r.ok || r.reason !== "code") throw new Error("x");
    expect(await db.customer.findUniqueOrThrow({ where: { id: c.id }, select: { isGuest: true, phone: true, emailVerifiedAt: true } })).toEqual({ isGuest: true, phone: "11933334444", emailVerifiedAt: null });
    const ok = await G.confirmGoogleSignInCode({ code: await lastCode(email) }, r.ticket, { ip: IP });
    expect(ok).toMatchObject({ ok: true });
    expect(await db.customer.findUniqueOrThrow({ where: { id: c.id }, select: { isGuest: true, phone: true, document: true, name: true } })).toEqual({ isGuest: false, phone: null, document: null, name: "Dona Real" });
  });

  it("código errado 5 vezes derruba o código; nenhuma sessão", async () => {
    const email = "forca.bruta@exemplo.com";
    const c = await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date() } });
    const r = await signIn(email);
    if (r.ok || r.reason !== "code") throw new Error("x");
    const code = (await lastCode(email))!;
    const wrong = code === "000000" ? "111111" : "000000";
    // "invalid" (e não "provider"): a tentativa errada PRECISA ser gravada — sem a finalidade `login` no CHECK de
    // `access_code_failures` (migration 20261028210000), o INSERT falhava e desfazia o +1 do código: força bruta sem limite
    for (let i = 0; i < 5; i++) expect(await G.confirmGoogleSignInCode({ code: wrong }, r.ticket, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await G.confirmGoogleSignInCode({ code }, r.ticket, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await sessions(c.id)).toBe(0);
    expect(await db.customerAccessCode.findFirstOrThrow({ where: { email, purpose: "login" }, orderBy: { createdAt: "desc" }, select: { attempts: true, consumedAt: true } }))
      .toMatchObject({ attempts: 5, consumedAt: expect.any(Date) });
  });

  it("anonimizado entre a volta e o código: o código pendente morre com a anonimização (PR-L2 apaga os códigos do e-mail); entrar de novo abre uma conta NOVA, vazia", async () => {
    process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
    const email = "anonimizada.no.meio@exemplo.com";
    const old = await db.customer.create({ data: { email, name: "Titular Antiga", phone: "11955550000", emailVerifiedAt: new Date() } });
    const r = await signIn(email, "Pessoa Nova");
    if (r.ok || r.reason !== "code") throw new Error("devia pedir código");
    const code = await lastCode(email);
    try {
      expect(await executeAnonymization({ email, operador: "Teste M1", pedido: "M1-2", identidade: "codigo-no-email-cadastrado" })).toMatchObject({ status: "done" });
    } finally { delete process.env.PRIVACY_ANONYMIZE_CONFIRM; }
    expect(await G.confirmGoogleSignInCode({ code }, r.ticket, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await signInWithCode(email, "Pessoa Nova")).toMatchObject({ ok: true, created: true });   // sem linha com o e-mail real: conta nova (com o código)
    const novo = await db.customer.findUniqueOrThrow({ where: { email }, select: { id: true, name: true, phone: true } });
    expect(novo.id).not.toBe(old.id);
    expect(novo).toMatchObject({ name: "Pessoa Nova", phone: null });
    expect(await sessions(old.id)).toBe(0);
  });

  it("duas voltas (clique duplo): só o último código vale", async () => {
    const email = "duas.voltas@exemplo.com";
    await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date() } });
    const a = await signIn(email); const codeA = await lastCode(email);
    const b = await signIn(email); const codeB = await lastCode(email);
    if (a.ok || a.reason !== "code" || b.ok || b.reason !== "code") throw new Error("x");
    if (codeA !== codeB) expect(await G.confirmGoogleSignInCode({ code: codeA }, a.ticket, { ip: IP })).toMatchObject({ ok: false });
    expect(await G.confirmGoogleSignInCode({ code: codeB }, b.ticket, { ip: IP })).toMatchObject({ ok: true });
  });

  it("chave desligada depois da volta: a confirmação com código recusa", async () => {
    const email = "chave.desligada@exemplo.com";
    await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date() } });
    const r = await signIn(email);
    if (r.ok || r.reason !== "code") throw new Error("x");
    const code = await lastCode(email);
    env.CUSTOMER_GOOGLE_SIGNIN = "off";
    expect(await G.confirmGoogleSignInCode({ code }, r.ticket, { ip: IP })).toMatchObject({ ok: false, reason: "disabled" });
  });

  it("e-mail NOVO fora do Gmail (revisão do #101, item 1): também pede o código — nada é criado antes dele (sem pré-cadastro por quem tinha o endereço antes)", async () => {
    const email = "novo.dominio@exemplo.com";
    const r = await signIn(email, "Dona Nova");
    expect(r).toMatchObject({ ok: false, reason: "code" });
    if (r.ok || r.reason !== "code") throw new Error("x");
    expect(await db.customer.findUnique({ where: { email } })).toBeNull();                  // nenhuma conta, nenhuma sessão antes do código
    const ok = await G.confirmGoogleSignInCode({ code: await lastCode(email) }, r.ticket, { ip: IP });
    expect(ok).toMatchObject({ ok: true, created: true });
    expect(await db.customer.findUniqueOrThrow({ where: { email }, select: { name: true, passwordHash: true } })).toEqual({ name: "Dona Nova", passwordHash: null });
  });

  it("e-mail NOVO no Gmail: cria a conta direto, como antes", async () => {
    expect(await signIn("novo.ficticio.infinity@gmail.com")).toMatchObject({ ok: true, created: true });
  });

  it("baixa 4 da revisão: a opção de 'código já conferido' não é aceita de fora — chamar com ela ainda pede o código", async () => {
    const email = "opcao.de.fora@exemplo.com";
    await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date() } });
    const call = Auth.signInWithVerifiedEmail as unknown as (i: unknown, via: string, o?: unknown) => ReturnType<typeof Auth.signInWithVerifiedEmail>;
    expect(await call({ email, name: "Quem Tinha Antes" }, "google", { codeProven: true })).toMatchObject({ ok: false, reason: "code" });
  });

  it("baixa 5 da revisão: o comprovante do código é ASSINADO — cookie forjado ou vencido não vale e não gasta tentativa de ninguém", async () => {
    const email = "comprovante.forjado@exemplo.com";
    await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date() } });
    const r = await signIn(email);
    if (r.ok || r.reason !== "code") throw new Error("x");
    const sealed = Auth.sealGoogleCodeTicket(r.ticket);
    expect(Auth.openGoogleCodeTicket(sealed)).toMatchObject({ email, token: r.ticket.token });
    const [data, mac] = sealed.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(data!, "base64url").toString("utf8")), email: "outra.pessoa@exemplo.com" })).toString("base64url");
    expect(Auth.openGoogleCodeTicket(`${forged}.${mac}`)).toBeNull();
    expect(Auth.openGoogleCodeTicket(`${data}.${mac}x`)).toBeNull();
    expect(Auth.openGoogleCodeTicket(Auth.sealGoogleCodeTicket({ ...r.ticket, expiresAt: new Date(Date.now() - 1000) }))).toBeNull();
    const count = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM access_code_failures`)[0]!.n;
    const before = await count();
    expect(await G.confirmGoogleSignInCode({ code: "000000" }, Auth.openGoogleCodeTicket(`${forged}.${mac}`), { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await count()).toBe(before);
  });
});

describe("Gmail: o Google é dono do endereço → entra direto, com o aviso da 1ª entrada", () => {
  it("conta existente @gmail.com: sessão direto; e-mail 'entrou com o Google' só na primeira vez", async () => {
    const email = "teste.infinity.ficticio@gmail.com";
    const c = await db.customer.create({ data: { email, name: "Dona Gmail", emailVerifiedAt: new Date() } });
    const before = sent.length;
    expect(await signIn(email)).toMatchObject({ ok: true, created: false });
    await flush();
    const avisos = () => sent.slice(before).filter((m) => m.to === email && /Google/.test(m.subject));
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]!.text).toMatch(/esqueci-minha-senha/);
    expect(await signIn(email)).toMatchObject({ ok: true, created: false });
    await flush();
    expect(avisos()).toHaveLength(1);
    expect(await audits(c.id, "customer.login_google")).toHaveLength(2);
  });
});

describe("B-1: titular anonimizado (PR-L2) → Google com o e-mail antigo = conta NOVA, vazia", () => {
  it("id novo, created: true, nada antigo visível, e o limite do cupom continua contando o uso antigo", async () => {
    process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
    const email = "anonimizada.google@exemplo.com";
    const old = await db.customer.create({ data: { email, name: "Titular Antiga", phone: "11955556666", emailVerifiedAt: new Date() } });
    await db.address.create({ data: { customerId: old.id, recipient: "Titular Antiga", zip: "01001000", street: "Rua Antiga", number: "1", district: "Sé", city: "São Paulo", state: "SP" } });
    const coupon = await db.coupon.create({ data: { code: "PRIMEIRA-M1", type: "percent", value: 10, maxUsesPerCustomer: 1 } });
    const o = await orderFor(old.id, email, "awaiting_payment");   // aguardando pagamento e fora da validade da cobrança: não bloqueia (D-13)
    await db.order.update({ where: { id: o.orderId }, data: { placedAt: new Date(Date.now() - 3 * 86_400_000) } });
    await db.couponRedemption.create({ data: { couponId: coupon.id, orderId: o.orderId, customerId: old.id } });
    try {
      expect(await executeAnonymization({ email, operador: "Teste M1", pedido: "M1-1", identidade: "codigo-no-email-cadastrado" })).toMatchObject({ status: "done" });
    } finally { delete process.env.PRIVACY_ANONYMIZE_CONFIRM; }
    const r = await signInWithCode(email, "Pessoa Nova");
    expect(r).toMatchObject({ ok: true, created: true });
    const novo = await db.customer.findUniqueOrThrow({ where: { email }, select: { id: true, name: true, phone: true, addresses: { select: { id: true } }, orders: { select: { id: true } } } });
    expect(novo.id).not.toBe(old.id);
    expect(novo).toMatchObject({ name: "Pessoa Nova", phone: null, addresses: [], orders: [] });
    expect(await validateCoupon("PRIMEIRA-M1", 10_000, novo.id)).toMatchObject({ valid: false });
  });
});

describe("B-5: erro de banco no login pelo Google vira recusa neutra, nunca 500", () => {
  it("transação derrubada → reason 'provider', nenhuma sessão", async () => {
    // o cliente do Prisma é um proxy: troca e devolve à mão (o `vi.spyOn` não o restaura)
    const d = db as unknown as { $transaction: unknown };
    const original = d.$transaction;
    d.$transaction = () => Promise.reject(Object.assign(new Error("deadlock detected"), { code: "40P01" }));
    try {
      expect(await signIn("banco.fora@exemplo.com")).toMatchObject({ ok: false, reason: "provider" });
    } finally { d.$transaction = original; }
    expect(await db.customer.findUnique({ where: { email: "banco.fora@exemplo.com" } })).toBeNull();
  });
});

describe("B-6: nome com caractere invisível ou de direção", () => {
  it("nome do Google com U+202E/U+200B cai na parte do e-mail antes do @", async () => {
    await signInWithCode("nome.bidi@exemplo.com", "Fulano\u202Eomlac\u200B");
    expect((await db.customer.findUniqueOrThrow({ where: { email: "nome.bidi@exemplo.com" }, select: { name: true } })).name).toBe("nome.bidi");
  });

  it("cadastro e 'Meus dados' recusam o nome com invisíveis", async () => {
    Auth.resetCustomerAuthLimitsForTests(IP, "cadastro.bidi@exemplo.com");
    expect(await Auth.signUp({ name: "Nome\u202Eoculto", email: "cadastro.bidi@exemplo.com", password: "bancada de testes azul", confirm: "bancada de testes azul" }, { ip: IP }))
      .toMatchObject({ status: "invalid", field: "name" });
    const c = await db.customer.create({ data: { email: "perfil.bidi@exemplo.com", name: "Nome Certo", emailVerifiedAt: new Date() } });
    await expect(updateCustomerProfile(c.id, { name: "Nome\u200Bzero", phone: "" })).rejects.toThrow();
    expect((await db.customer.findUniqueOrThrow({ where: { id: c.id }, select: { name: true } })).name).toBe("Nome Certo");
  });
});
