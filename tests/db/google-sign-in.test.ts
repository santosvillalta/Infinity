/**
 * "Entrar com o Google" na conta do cliente (chave DESLIGADA por padrão) — banco `_test`, serviços reais, provedor de
 * identidade SIMULADO. Regras da conta pelo e-mail comprovado (R-104 e R-106 c), falhas e repetição.
 * Ver docs/05-seguranca/LOGIN_GOOGLE.md.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as G from "@/modules/customers/customer-oauth.service";
import { pkceChallenge } from "@/modules/customers/google-oauth";
import { hashPassword } from "@/lib/password";
import { orderFor, setupStore } from "./helpers/stage25";
import { createAfterSalesRequest } from "@/modules/after-sales/after-sales.service";
import type { ExchangeInput, ExchangeResult, IdentityProvider } from "@/modules/customers/ports/identity-provider";

const IP = "198.51.100.116";
const SENHA = "bancada de testes azul";
const sent: EmailMessage[] = [];
const flush = () => new Promise((r) => setTimeout(r, 30));

/** Provedor de identidade simulado: guarda as chamadas e devolve o que o teste mandar. */
class FakeIdp implements IdentityProvider {
  id = "teste"; isFixture = true;
  calls: ExchangeInput[] = [];
  next: (i: ExchangeInput) => Promise<ExchangeResult> = async () => ({ ok: false, error: "invalid_grant" });
  isConfigured() { return true; }
  authorizationUrl(i: { state: string; nonce: string; codeChallenge: string; redirectUri: string }) {
    const u = new URL("https://idp.exemplo.com/auth");
    for (const [k, v] of Object.entries(i)) u.searchParams.set(k, v);
    return u.toString();
  }
  async exchangeCode(i: ExchangeInput) { this.calls.push(i); return this.next(i); }
}
let idp: FakeIdp;
const identity = (email: string, o: { verified?: boolean; name?: string | null } = {}) =>
  (i: ExchangeInput): Promise<ExchangeResult> => Promise.resolve({ ok: true, identity: { email, emailVerified: o.verified ?? true, name: o.name === undefined ? "Nome do Google" : o.name, nonce: i.nonce } });

/** O navegador: começa (cookie + URL do Google) e volta com o `code` e o `state`. */
async function start(back = "/minha-conta") {
  const s = await G.startGoogleSignIn(back, { ip: IP });
  if (!s.ok) throw new Error(`início recusado: ${s.reason}`);
  return { cookie: s.cookie.value, url: new URL(s.url) };
}
const finish = (s: { cookie: string; url: URL }, extra: Record<string, string> = {}) =>
  G.finishGoogleSignIn({ code: "codigo-do-google", state: s.url.searchParams.get("state")!, ...extra }, s.cookie, { ip: IP });
/**
 * M-1 (LOGIN_GOOGLE.md §10) e revisão do #101 (6361035142, item 1): fora do Gmail TODA entrada — com ou sem linha — pede o código do
 * e-mail; com ele, valem as regras do §3. O ajudante faz a volta, lê o código e confirma (as regras da conta continuam conferidas).
 */
async function signIn(email: string, o: { verified?: boolean; name?: string | null } = {}) {
  idp.next = identity(email, o);
  const r = await finish(await start());
  if (r.ok || r.reason !== "code") return r;
  await flush();
  const to = email.trim().toLowerCase();
  const code = /\b(\d{6})\b/.exec(sent.filter((m) => m.to === to).at(-1)!.text)![1]!;
  const c = await G.confirmGoogleSignInCode({ code }, r.ticket, { ip: IP });
  return c.ok ? { ok: true as const, session: c.session, created: c.created } : c;
}
const signInExisting = signIn;
const row = (email: string) => db.customer.findUnique({ where: { email }, select: { id: true, name: true, phone: true, document: true, documentType: true, isGuest: true, emailVerifiedAt: true, passwordHash: true, pendingSignupHash: true } });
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

describe("chave e início do fluxo", () => {
  it("chave DESLIGADA (padrão): nada começa, nada termina, nada é criado", async () => {
    env.CUSTOMER_GOOGLE_SIGNIN = "off";
    expect(G.googleSignInAvailable()).toBe(false);
    expect(await G.startGoogleSignIn("/minha-conta", { ip: IP })).toEqual({ ok: false, reason: "disabled" });
    idp.next = identity("desligada@exemplo.com");
    expect(await G.finishGoogleSignIn({ code: "c", state: "s" }, "x.y", { ip: IP })).toMatchObject({ ok: false, reason: "disabled" });
    expect(idp.calls).toHaveLength(0);
    expect(await row("desligada@exemplo.com")).toBeNull();
  });

  it("início: PKCE S256 e o destino filtrado; a volta usa o verificador certo e o endereço de retorno da loja", async () => {
    const s = await start("/checkout");
    expect(s.url.searchParams.get("redirectUri")).toBe(`${env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")}/entrar/google/retorno`);
    idp.next = identity("pkce.ficticio@gmail.com");   // Gmail: a 2ª volta (linha já criada pela 1ª) entra direto (M-1)
    const r = await finish(s);
    expect(r).toMatchObject({ ok: true, back: "/checkout" });
    expect(pkceChallenge(idp.calls[0]!.codeVerifier)).toBe(s.url.searchParams.get("codeChallenge"));
    expect(idp.calls[0]!.nonce).toBe(s.url.searchParams.get("nonce"));
    const fora = await start("https://outro.exemplo.com/roubo");
    idp.next = identity("pkce.ficticio@gmail.com");
    expect(await finish(fora)).toMatchObject({ ok: true, back: "/minha-conta" });          // destino externo vira o padrão
  });
});

describe("regras da conta pelo e-mail comprovado", () => {
  it("e-mail NOVO: conta comprovada, SEM senha, com o nome do Google e sessão válida", async () => {
    const r = await signIn("Nova.Pessoa@Exemplo.com", { name: "Nova Pessoa" });
    expect(r).toMatchObject({ ok: true, created: true });
    const c = (await row("nova.pessoa@exemplo.com"))!;
    expect(c).toMatchObject({ name: "Nova Pessoa", isGuest: false, passwordHash: null });
    expect(c.emailVerifiedAt).toBeInstanceOf(Date);
    if (!r.ok) throw new Error("x");
    expect(await Auth.resolveCustomerSession(r.session.token)).toMatchObject({ id: c.id, email: "nova.pessoa@exemplo.com" });
    expect(await audits(c.id, "customer.login_google")).toHaveLength(1);
    expect((await audits(c.id, "customer.email_verified"))[0]!.after).toMatchObject({ via: "google" });
    expect(JSON.stringify(await db.auditLog.findMany({ where: { entityId: c.id } }))).not.toContain("codigo-do-google");
  });

  it("e-mail novo sem nome no Google: a parte antes do @ (nunca um nome inventado)", async () => {
    await signIn("sem.nome@exemplo.com", { name: null });
    expect((await row("sem.nome@exemplo.com"))!.name).toBe("sem.nome");
  });

  it("conta JÁ comprovada: só abre a sessão — nome, telefone, documento e senha ficam", async () => {
    const c = await db.customer.create({ data: { email: "comprovada@exemplo.com", name: "Nome Antigo", phone: "11911112222", document: "52998224725", documentType: "cpf", passwordHash: "hash-existente", emailVerifiedAt: new Date("2026-09-01T00:00:00Z") } });
    expect(await signInExisting("comprovada@exemplo.com", { name: "Outro Nome" })).toMatchObject({ ok: true, created: false });
    expect(await row("comprovada@exemplo.com")).toMatchObject({ name: "Nome Antigo", phone: "11911112222", document: "52998224725", passwordHash: "hash-existente" });
    expect(await audits(c.id, "customer.email_verified")).toHaveLength(0);
    expect(await audits(c.id, "customer.login_google")).toHaveLength(1);
  });

  it("linha de VISITANTE (compra sem conta) vira conta: telefone e documento de quem comprou saem (R-104, R-106 c); nome do Google", async () => {
    const c = await db.customer.create({ data: { email: "visitante@exemplo.com", name: "Quem Comprou", phone: "11933334444", document: "52998224725", documentType: "cpf", isGuest: true } });
    expect(await signInExisting("visitante@exemplo.com", { name: "Dona Real" })).toMatchObject({ ok: true, created: false });
    expect(await row("visitante@exemplo.com")).toMatchObject({ name: "Dona Real", phone: null, document: null, documentType: null, isGuest: false });
    expect((await row("visitante@exemplo.com"))!.emailVerifiedAt).toBeInstanceOf(Date);
    const a = await audits(c.id, "customer.guest_data_cleared");
    expect(a).toHaveLength(1);
    expect(a[0]!.after).toEqual({ fields: ["phone", "document"], via: "google" });
    expect(JSON.stringify(a[0]!.after)).not.toContain("52998224725");                       // só os nomes dos campos
  });

  it("CADASTRO NÃO CONFIRMADO de outra pessoa (R-99): a marca some, a senha dela nunca entra e a confirmação pendente não vale mais", async () => {
    const email = "dona.google@exemplo.com";
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    const s = await Auth.signUp({ name: "Outra Pessoa", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await flush();
    const code = /\b(\d{6})\b/.exec(sent.filter((m) => m.to === email).at(-1)!.text)![1]!;
    expect((await row(email))!.pendingSignupHash).not.toBeNull();
    expect(await signInExisting(email, { name: "Dona do E-mail" })).toMatchObject({ ok: true });
    expect(await row(email)).toMatchObject({ name: "Dona do E-mail", pendingSignupHash: null, passwordHash: null, isGuest: false });
    expect(await Auth.confirmEmail({ code }, s.ticket, { ip: IP })).toMatchObject({ ok: false });   // a confirmação alheia não vale
    expect((await row(email))!.passwordHash).toBeNull();
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP })).toMatchObject({ status: "invalid" });   // a senha dela não entra
  });

  it("conta EXCLUÍDA: recusa neutra, nada muda e nenhuma sessão é aberta", async () => {
    const c = await db.customer.create({ data: { email: "excluida@exemplo.com", name: "Excluída", emailVerifiedAt: new Date(), deletedAt: new Date() } });
    expect(await signIn("excluida@exemplo.com")).toMatchObject({ ok: false, reason: "invalid" });
    expect(await db.customerSession.count({ where: { customerId: c.id } })).toBe(0);    // revisão do PR #58, BAIXA-10
  });
});

describe("falhas e repetição", () => {
  it("e-mail NÃO comprovado no Google: recusa, nada é criado", async () => {
    expect(await signIn("nao.comprovado@exemplo.com", { verified: false })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await row("nao.comprovado@exemplo.com")).toBeNull();
  });

  it("state trocado, cookie forjado ou ausente: recusa SEM chamar o Google", async () => {
    const s = await start();
    idp.next = identity("forjado@exemplo.com");
    expect(await finish(s, { state: "outro-state" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await G.finishGoogleSignIn({ code: "c", state: s.url.searchParams.get("state")! }, `${s.cookie}x`, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await G.finishGoogleSignIn({ code: "c", state: s.url.searchParams.get("state")! }, undefined, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(idp.calls).toHaveLength(0);
    expect(await row("forjado@exemplo.com")).toBeNull();
  });

  it("a pessoa cancelou no Google (error=access_denied): recusa sem chamar o Google", async () => {
    const s = await start();
    expect(await G.finishGoogleSignIn({ error: "access_denied", state: s.url.searchParams.get("state")! }, s.cookie, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    expect(idp.calls).toHaveLength(0);
  });

  it("volta REPETIDA (recarregar o retorno com o mesmo cookie): a segunda é recusada e o Google não é chamado de novo", async () => {
    const s = await start();
    idp.next = identity("repetida.ficticia@gmail.com");   // Gmail: a volta abre a sessão direto (fora dele, pede código)
    expect(await finish(s)).toMatchObject({ ok: true });
    expect(await finish(s)).toMatchObject({ ok: false, reason: "invalid" });
    expect(idp.calls).toHaveLength(1);
    expect(await db.customerSession.count({ where: { customer: { email: "repetida.ficticia@gmail.com" } } })).toBe(1);
  });

  it("Google FORA (erro ou demora na troca do code): recusa 'provider', nada é gravado", async () => {
    const before = await db.customer.count();
    idp.next = async () => ({ ok: false, error: "provider_unavailable" });
    expect(await finish(await start())).toMatchObject({ ok: false, reason: "provider" });
    idp.next = async () => { throw new Error("rede caiu"); };
    expect(await finish(await start())).toMatchObject({ ok: false, reason: "provider" });
    expect(await db.customer.count()).toBe(before);
  });

  it("duas voltas AO MESMO TEMPO para o mesmo e-mail novo (Gmail): as duas entram, UMA conta só (a perdedora relê a linha criada)", async () => {
    const a = await start(); const b = await start();
    idp.next = identity("concorrente.ficticio@gmail.com");
    const [ra, rb] = await Promise.all([finish(a), finish(b)]);
    expect(ra.ok && rb.ok).toBe(true);
    expect(await db.customer.count({ where: { email: "concorrente.ficticio@gmail.com" } })).toBe(1);
  });
});

describe("revisão do PR #58 (b3dad53) — correções", () => {
  it("ALTA-1: cadastro não confirmado LEGADO (com senha, anterior ao R-99): o Google apaga a senha e revoga as sessões — quem criou a linha não entra com ela", async () => {
    const email = "legado@exemplo.com"; const SENHA_ALHEIA = "senha do cadastro antigo azul";
    const c = await db.customer.create({ data: { email, name: "Quem Cadastrou", passwordHash: await hashPassword(SENHA_ALHEIA), passwordChangedAt: new Date("2026-09-01T00:00:00Z") } });
    await db.customerSession.create({ data: { customerId: c.id, tokenHash: "x".repeat(64), expiresAt: new Date(Date.now() + 86_400_000) } });
    expect(await signInExisting(email, { name: "Dona do E-mail" })).toMatchObject({ ok: true, created: false });
    const after =await db.customer.findUniqueOrThrow({ where: { email }, select: { passwordHash: true, passwordChangedAt: true, emailVerifiedAt: true, name: true } });
    expect(after).toMatchObject({ passwordHash: null, passwordChangedAt: null, name: "Dona do E-mail" });
    expect(after.emailVerifiedAt).toBeInstanceOf(Date);
    expect(await db.customerSession.count({ where: { customerId: c.id, tokenHash: "x".repeat(64), revokedAt: null } })).toBe(0);   // a sessão antiga caiu
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.logInWithPassword({ email, password: SENHA_ALHEIA }, { ip: IP })).toMatchObject({ status: "invalid" });
  });

  it("BAIXA-1: conta já comprovada — o Google também apaga a marca do R-99 de um cadastro alheio recente (como o login com senha)", async () => {
    const email = "comprovada.marca@exemplo.com";
    await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date("2026-09-01T00:00:00Z"), pendingSignupHash: "marca-de-outra-pessoa", pendingSignupUntil: new Date(Date.now() + 3_600_000) } });
    expect(await signInExisting(email)).toMatchObject({ ok: true, created: false });
    expect(await db.customer.findUniqueOrThrow({ where: { email }, select: { pendingSignupHash: true, pendingSignupUntil: true } })).toEqual({ pendingSignupHash: null, pendingSignupUntil: null });
  });

  it("BAIXA-2 e BAIXA-3: em produção, o gancho de teste recusa e o adaptador de teste não deixa o botão aparecer", () => {
    const saved = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV };
    G.setIdentityProviderForTests(null);
    env.GOOGLE_OAUTH_MODE = "fixture";
    try {
      expect(G.googleSignInAvailable()).toBe(true);                                         // fora de produção: o adaptador de teste vale
      (process.env as Record<string, string | undefined>).NODE_ENV = "production"; delete process.env.APP_ENV;
      expect(G.googleSignInAvailable()).toBe(false);                                        // em produção: nunca
      expect(() => G.setIdentityProviderForTests(idp)).toThrow(/produção/);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = saved.NODE_ENV;
      if (saved.APP_ENV === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = saved.APP_ENV;
      env.GOOGLE_OAUTH_MODE = "real";
      G.setIdentityProviderForTests(idp);
    }
  });

  it("BAIXA-5: o cliente que só entra pelo Google (sem senha) acompanha o pedido pela CONTA nos e-mails", async () => {
    const email = "so.google@exemplo.com";
    const r = await signIn(email, { name: "Só Google" });
    if (!r.ok) throw new Error("login falhou");
    const c = await db.customer.findUniqueOrThrow({ where: { email }, select: { id: true, passwordHash: true } });
    expect(c.passwordHash).toBeNull();
    const o = await orderFor(c.id, email, "awaiting_payment");
    // o aviso de pós-venda usa a linha "Acompanhe em …" (mesma regra de todos os e-mails que a trazem)
    expect(await createAfterSalesRequest(c.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" })).toMatchObject({ status: "created" });
    const mail = sent.filter((m) => m.to === email && /Acompanhe em/.test(m.text)).at(-1);
    expect(mail?.text).toContain(`/minha-conta/pedidos/${o.orderNumber}`);
    expect(mail?.text).not.toContain("/meus-pedidos");
  });
});
