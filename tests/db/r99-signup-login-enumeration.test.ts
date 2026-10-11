/**
 * R-99 — cadastro + login não revelam se um e-mail tem conta ou compra (achado da conferência do delta do PR #34). Quem cadastra
 * o e-mail E com a senha P e entra com E/P recebe a MESMA resposta ("Falta confirmar seu e-mail") para e-mail novo, quem comprou
 * sem conta, cadastro não confirmado de outra pessoa e conta confirmada — com o mesmo custo (duas conferências de senha) e sem
 * código nem e-mail para a conta confirmada. Ver docs/05-seguranca/R-99_CADASTRO_LOGIN_SEM_ORACULO.md.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/password", async (orig) => {
  const m = await orig<typeof import("@/lib/password")>();
  return { ...m,
    verifyPassword: async (h: string, p: string) => { calls.n += 1; return m.verifyPassword(h, p); },
    spendPasswordTime: async (p: string) => { calls.n += 1; return m.spendPasswordTime(p); } };
});

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { roles } = await import("@config/roles");
const { customerAccount } = await import("@config/customer-account");
const { setChannelPrice } = await import("@/modules/pricing/pricing.service");
const { addImage, setProductStatus, updateProduct } = await import("@/modules/products/products.service");
const { recordMovement } = await import("@/modules/inventory/inventory.service");
const { updateSetting } = await import("@/modules/settings/settings.service");
const Cart = await import("@/modules/cart/cart.service");
const { placeOrder } = await import("@/modules/checkout/checkout.service");
const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service");
const Auth = await import("@/modules/customers/customer-auth.service");
const { hashPassword } = await import("@/lib/password");
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import type { SessionUser } from "@/modules/auth/rbac";
import type { ConfirmationTicket } from "@/modules/customers/customer-auth.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000990", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const IP = "198.51.100.99";
const DONA = "senha da dona verdadeira";
const OUTRO = "senha de quem testa o e-mail";
const sent: EmailMessage[] = [];
const flush = async () => { await Auth.settleQuoteCodeIssuesForTests(); await new Promise((r) => setTimeout(r, 30)); };
const mails = (to: string, subject: RegExp) => sent.filter((m) => m.to === to && subject.test(m.subject));
const lastCode = (to: string, subject: RegExp) => { const m = mails(to, subject).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)![1]! : null; };
const reset = (email: string) => Auth.resetCustomerAuthLimitsForTests(IP, email);
let off100 = "";

async function guestOrder(email: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  await placeOrder(t, null, { name: "Quem Comprou", email, phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
}
async function signUp(email: string, password: string, name = "Cliente R99") {
  reset(email);
  const s = await Auth.signUp({ name, email, password, confirm: password }, { ip: IP });
  if (s.status !== "sent") throw new Error(`cadastro falhou: ${JSON.stringify(s)}`);
  await flush();
  return s.ticket;
}
async function confirmedAccount(email: string) {
  const t = await signUp(email, DONA, "Dona");
  const r = await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, t, { ip: IP });
  if (!r.ok) throw new Error("confirmação falhou");
}
/** Conta não confirmada no formato de ANTES da (Y): nasceu com a senha (DONA), sem marca. Nada a migra (decisão da coordenação). */
async function legacyUnconfirmed(email: string) {
  await db.customer.create({ data: { email, name: "Dona Antiga", isGuest: false, passwordHash: await hashPassword(DONA), emailVerifiedAt: null } });
}
/** Login de OUTRO navegador (sem comprovante) — o que quem testa o e-mail faz. */
async function login(email: string, password: string) { reset(email); return Auth.logInWithPassword({ email, password }, { ip: IP, ticket: null }); }
const pendingCols = async (email: string) => (await db.$queryRaw<{ h: string | null; u: Date | null }[]>`
  SELECT pending_signup_hash AS h, pending_signup_until AS u FROM customers WHERE email = ${email}`)[0];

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

describe("R-99 — cadastro com a senha P + login com P: a MESMA resposta para todo e-mail", () => {
  it("e-mail novo, quem comprou sem conta, cadastro não confirmado de outra pessoa e conta confirmada → \"Falta confirmar\", com duas conferências de senha", async () => {
    const casos: Record<string, string> = { novo: "r99-novo@exemplo.com", visitante: "r99-visitante@exemplo.com", outro: "r99-outro@exemplo.com", legado: "r99-legado@exemplo.com", conta: "r99-conta@exemplo.com" };
    await guestOrder(casos.visitante!);
    await signUp(casos.outro!, DONA, "Outra Pessoa");               // cadastro de outra pessoa, nunca confirmado
    await legacyUnconfirmed(casos.legado!);                         // conta não confirmada de ANTES da (Y), com senha (BAIXA-J)
    await confirmedAccount(casos.conta!);
    const respostas: Record<string, string> = {}; const custo: Record<string, number> = {};
    for (const [nome, email] of Object.entries(casos)) {
      await signUp(email, OUTRO);
      calls.n = 0;
      respostas[nome] = (await login(email, OUTRO)).status;
      custo[nome] = calls.n;
    }
    expect(respostas).toEqual({ novo: "unverified", visitante: "unverified", outro: "unverified", legado: "unverified", conta: "unverified" });
    expect(custo).toEqual({ novo: 2, visitante: 2, outro: 2, legado: 2, conta: 2 });
    calls.n = 0; expect((await login("r99-ninguem@exemplo.com", OUTRO)).status).toBe("invalid"); expect(calls.n).toBe(2);   // sem cadastro: inválido, mesmo custo
  });

  it("conta confirmada: o login com a senha do cadastro não emite código nem e-mail, o comprovante não confirma nada, e a dona entra com a senha dela", async () => {
    const email = "r99-dona@exemplo.com";
    await confirmedAccount(email);
    await signUp(email, OUTRO);
    expect(mails(email, /já tem|conta/).length).toBeGreaterThan(0);    // o aviso "você já tem conta" (já existia)
    const antes = { codigos: await db.customerAccessCode.count({ where: { email } }), emails: sent.filter((m) => m.to === email).length };
    const r = await login(email, OUTRO);
    expect(r.status).toBe("unverified");
    await flush();
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(antes.codigos);
    expect(sent.filter((m) => m.to === email).length).toBe(antes.emails);
    if (r.status === "unverified") {
      // nenhum código preso ao comprovante devolvido, e pedir reenvio com ele não emite nada
      const binding = (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM customer_access_codes WHERE email = ${email} AND consumed_at IS NULL`)[0]!.n;
      expect(binding).toBe(0);
      reset(email); expect(await Auth.resendConfirmation(r.ticket)).toEqual({ status: "sent" }); await flush();
      expect(await db.customerAccessCode.count({ where: { email } })).toBe(antes.codigos);
      expect(sent.filter((m) => m.to === email).length).toBe(antes.emails);
    }
    expect((await login(email, DONA)).status).toBe("ok");
  });

});

/**
 * Revisão independente do PR #47 (SHA e947721): o 1º login de outro navegador ficou igual, mas no MESMO navegador do cadastro
 * (o fluxo normal) a conta confirmada trocava o comprovante a cada login e chegava ao limite antes (ALTA-1); o teto de envio
 * cheio por "esqueci minha senha" fazia o mesmo com qualquer linha existente (MÉDIA-2); e o login com a senha do cadastro
 * zerava o limite de login por IP+e-mail da conta alheia (MÉDIA-3). Regra única nos dois caminhos que dão "Falta confirmar".
 */
describe("R-99 — sequências: o mesmo navegador, reenvio, teto cheio, clique duplo e limite de login", () => {
  // 2ª conferência do delta (BAIXA-G): `legado` = conta não confirmada criada ANTES da (Y), com senha — existe hoje em produção
  type Casos = { novo: string; visitante: string; outro: string; legado: string; conta: string };
  async function casos(prefixo: string): Promise<Casos> {
    const c: Casos = { novo: `${prefixo}-novo@exemplo.com`, visitante: `${prefixo}-visitante@exemplo.com`, outro: `${prefixo}-outro@exemplo.com`,
      legado: `${prefixo}-legado@exemplo.com`, conta: `${prefixo}-conta@exemplo.com` };
    await guestOrder(c.visitante); await signUp(c.outro, DONA, "Outra Pessoa"); await legacyUnconfirmed(c.legado); await confirmedAccount(c.conta);
    return c;
  }
  /** `n` logins com E/P levando o comprovante que voltou (o cookie); só o IP é zerado — os limites por e-mail são o que se observa. */
  async function sequencia(email: string, ticket: ConfirmationTicket | null, n = 4, password = OUTRO) {
    const out: string[] = []; let t = ticket;
    for (let i = 0; i < n; i++) {
      Auth.resetCustomerAuthLimitsForTests(IP);
      const r = await Auth.logInWithPassword({ email, password }, { ip: IP, ticket: t });
      if (r.status !== "unverified") { out.push(r.status); continue; }
      out.push(t && r.ticket.token === t.token ? "mesmo" : "novo");
      t = r.ticket;
    }
    return out;
  }
  const todos = <T,>(o: Record<string, T>, esperado: T) => expect(o).toEqual({ novo: esperado, visitante: esperado, outro: esperado, legado: esperado, conta: esperado });

  it("ALTA-1: mesmo navegador do cadastro, 4 logins em 15 min → a MESMA sequência nos quatro casos (mantém o comprovante; o 4º é limitado)", async () => {
    const c = await casos("r99-seq");
    const out: Record<string, string[]> = {};
    for (const [nome, email] of Object.entries(c)) out[nome] = await sequencia(email, await signUp(email, OUTRO));
    todos(out, ["mesmo", "mesmo", "mesmo", "limited"]);
  });

  it("navegador sem o cookie do cadastro: o 1º login dá comprovante novo; os seguintes, levando-o, mantêm — a mesma sequência", async () => {
    const c = await casos("r99-nav");
    const out: Record<string, string[]> = {};
    for (const [nome, email] of Object.entries(c)) { await signUp(email, OUTRO); out[nome] = await sequencia(email, null); }
    todos(out, ["novo", "mesmo", "mesmo", "limited"]);
  });

  it("reenviar o código e depois entrar no mesmo navegador → a mesma sequência (o reenvio conta no mesmo limite)", async () => {
    const c = await casos("r99-reenvio");
    const out: Record<string, string[]> = {};
    for (const [nome, email] of Object.entries(c)) {
      const t = await signUp(email, OUTRO);
      expect(await Auth.resendConfirmation(t)).toEqual({ status: "sent" });
      out[nome] = await sequencia(email, t, 3);
    }
    todos(out, ["mesmo", "mesmo", "limited"]);
  });

  it("MÉDIA-2: teto de envio cheio por 20 \"esqueci minha senha\" → cadastro + logins no mesmo navegador dão a mesma sequência", async () => {
    const c = await casos("r99-teto");
    const out: Record<string, string[]> = {};
    for (const [nome, email] of Object.entries(c)) {
      for (let i = 0; i < customerAccount.code.maxIssuedPerWindow; i++) { reset(email); await Auth.requestPasswordReset({ email }, { ip: IP }); }
      await flush();
      out[nome] = await sequencia(email, await signUp(email, OUTRO));
    }
    todos(out, ["mesmo", "mesmo", "mesmo", "limited"]);
  });

  it("clique duplo: dois logins ao mesmo tempo com o comprovante do cadastro devolvem o MESMO comprovante nos quatro casos", async () => {
    const c = await casos("r99-duplo");
    const out: Record<string, string[]> = {};
    for (const [nome, email] of Object.entries(c)) {
      const t = await signUp(email, OUTRO);
      const rs = await Promise.all([1, 2].map(() => Auth.logInWithPassword({ email, password: OUTRO }, { ip: IP, ticket: t })));
      out[nome] = rs.map((r) => (r.status === "unverified" ? (r.ticket.token === t.token ? "mesmo" : "novo") : r.status));
    }
    todos(out, ["mesmo", "mesmo"]);
  });

  it("10 códigos errados e depois o login com P → \"travado\" nos quatro casos, sem emitir código", async () => {
    const c = await casos("r99-erradas");
    const out: Record<string, string> = {};
    for (const [nome, email] of Object.entries(c)) {
      const t = await signUp(email, OUTRO);
      for (let i = 0; i < customerAccount.code.maxWrongPerWindow; i++) { Auth.resetCustomerAuthLimitsForTests(IP); await Auth.confirmEmail({ code: "000000" }, t, { ip: IP }); }
      const antes = await db.customerAccessCode.count({ where: { email } });
      reset(email); out[nome] = (await Auth.logInWithPassword({ email, password: OUTRO }, { ip: IP, ticket: t })).status;
      expect(await db.customerAccessCode.count({ where: { email } })).toBe(antes);
    }
    todos(out, "locked");
  });

  it("MÉDIA-3: o login com P (\"Falta confirmar\") NÃO zera o limite de login por IP+e-mail — igual para e-mail novo e conta alheia", async () => {
    const c = await casos("r99-limite");
    const out: Record<string, string> = {};
    for (const nome of ["novo", "conta"] as const) {
      const email = c[nome];
      await signUp(email, OUTRO);
      const max = customerAccount.rate.loginPerIpEmail.max;
      for (let i = 0; i < max - 1; i++) await Auth.logInWithPassword({ email, password: `palpite errado ${i}` }, { ip: IP });
      expect((await Auth.logInWithPassword({ email, password: OUTRO }, { ip: IP })).status).toBe("unverified");   // o 10º: ainda passa
      out[nome] = (await Auth.logInWithPassword({ email, password: OUTRO }, { ip: IP })).status;               // o 11º: limitado
    }
    expect(out).toEqual({ novo: "limited", conta: "limited" });
  });

  it("quem comprou sem conta: o código que o login de outro navegador emite confirma o e-mail e aplica a senha do cadastro", async () => {
    const email = "r99-ponta@exemplo.com";
    await guestOrder(email); await signUp(email, OUTRO);
    const r = await login(email, OUTRO);
    if (r.status !== "unverified") throw new Error(`esperava unverified: ${r.status}`);
    await flush();
    expect(await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, r.ticket, { ip: IP })).toMatchObject({ ok: true });
    expect((await login(email, OUTRO)).status).toBe("ok");
  });

  it("conferência do delta (ALTA-A): cadastro com P1, cadastro com P2 e login com P1 levando os comprovantes REAIS → a MESMA resposta nos quatro casos", async () => {
    const c = await casos("r99-dois"); const P2 = "segunda senha de quem testa";
    const out: Record<string, { p1T1: string[]; p1T2: string[]; p2T2: string[] }> = {};
    for (const [nome, email] of Object.entries(c)) {
      const t1 = await signUp(email, OUTRO); const t2 = await signUp(email, P2);
      out[nome] = { p1T1: await sequencia(email, t1, 1), p1T2: await sequencia(email, t2, 2), p2T2: await sequencia(email, t2, 1, P2) };
    }
    const igual = { p1T1: ["invalid"], p1T2: ["invalid", "invalid"], p2T2: ["mesmo"] };   // só a senha do ÚLTIMO cadastro leva a "Falta confirmar"
    todos(out, igual);
  });

  it("conferência do delta (ALTA-A): passados os 60 minutos, a senha do cadastro com o comprovante REAL dá \"inválido\" nos quatro casos (inclusive o e-mail novo)", async () => {
    const c = await casos("r99-prazo");
    const out: Record<string, string[]> = {};
    for (const [nome, email] of Object.entries(c)) {
      const t = await signUp(email, OUTRO);
      await db.$executeRaw`UPDATE customers SET pending_signup_until = now() - interval '1 minute' WHERE email = ${email}`;
      out[nome] = await sequencia(email, t, 2);
    }
    todos(out, ["invalid", "invalid"]);
  });

  it("controle: e-mail inexistente (nunca cadastrado) com comprovante REAL no formato → \"inválido\" sempre, duas conferências por login, nada criado", async () => {
    const email = "r99-inexistente@exemplo.com";
    const real = await signUp("r99-outro-navegador@exemplo.com", OUTRO);          // token real, de outro cadastro
    calls.n = 0;
    expect(await sequencia(email, { ...real, email }, 4)).toEqual(["invalid", "invalid", "invalid", "invalid"]);
    expect(calls.n).toBe(8);
    expect(await db.customer.count({ where: { email } })).toBe(0);
    expect(await db.customerAccessCode.count({ where: { email } })).toBe(0);
  });

  it("conta não confirmada ANTIGA (criada com senha antes da mudança): a dona entra com a senha dela → \"Falta confirmar\" + código; confirma e entra", async () => {
    const email = "r99-legado-dona@exemplo.com";
    await legacyUnconfirmed(email);
    const antes = (await db.customer.findUniqueOrThrow({ where: { email } })).passwordHash;
    await signUp(email, OUTRO);                                                           // cadastro ALHEIO no meio (BAIXA-K)
    expect((await db.customer.findUniqueOrThrow({ where: { email } })).passwordHash).toBe(antes);   // só a marca muda
    const r = await login(email, DONA);
    if (r.status !== "unverified") throw new Error(`esperava unverified: ${r.status}`);
    await flush();
    expect(await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, r.ticket, { ip: IP })).toMatchObject({ ok: true });
    expect((await login(email, DONA)).status).toBe("ok");
    expect((await login(email, OUTRO)).status).toBe("invalid");                           // a senha do cadastro alheio não vale
  });

  it("corrida (BAIXA-I): dois cadastros simultâneos do e-mail novo → os dois respondem \"enviado\", uma linha só, e só UMA das senhas leva a \"Falta confirmar\" (como numa linha existente)", async () => {
    const email = "r99-corrida@exemplo.com"; const P2 = "outra senha ao mesmo tempo"; reset(email);
    const rs = await Promise.all([OUTRO, P2].map((p) => Auth.signUp({ name: "Corrida", email, password: p, confirm: p }, { ip: IP })));
    expect(rs.map((r) => r.status)).toEqual(["sent", "sent"]);
    expect(await db.customer.count({ where: { email } })).toBe(1);
    expect((await db.customer.findUniqueOrThrow({ where: { email } })).passwordHash).toBeNull();
    expect([(await login(email, OUTRO)).status, (await login(email, P2)).status].sort()).toEqual(["invalid", "unverified"]);
  });

  it("conta nova: confirmar aplica a senha do ÚLTIMO cadastro (a do 1º não vale depois)", async () => {
    const email = "r99-ultimo@exemplo.com"; const P2 = "segunda senha de quem cria";
    await signUp(email, OUTRO); const t2 = await signUp(email, P2);
    expect(await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, t2, { ip: IP })).toMatchObject({ ok: true });
    expect((await login(email, P2)).status).toBe("ok");
    expect((await login(email, OUTRO)).status).toBe("invalid");
  });

  it("conferência do delta (BAIXA-D): o login com senha que abre sessão zera o limite por IP+e-mail (a dona não fica travada)", async () => {
    const email = "r99-zera@exemplo.com";
    await confirmedAccount(email); reset(email);
    const max = customerAccount.rate.loginPerIpEmail.max;
    for (let rodada = 0; rodada < 2; rodada++) {
      for (let i = 0; i < max - 1; i++) expect((await Auth.logInWithPassword({ email, password: `palpite errado ${i}` }, { ip: IP })).status).toBe("invalid");
      expect((await Auth.logInWithPassword({ email, password: DONA }, { ip: IP })).status).toBe("ok");   // 2ª rodada: só passa porque a 1ª zerou
    }
  });

  it("limpeza diária: a senha de cadastro vencida é apagada (não fica guardada sem prazo)", async () => {
    const email = "r99-purga@exemplo.com"; const viva = "r99-purga-viva@exemplo.com";
    await confirmedAccount(email); await signUp(email, OUTRO);
    await confirmedAccount(viva); await signUp(viva, OUTRO);
    await db.$executeRaw`UPDATE customers SET pending_signup_until = now() - interval '1 minute' WHERE email = ${email}`;
    await Auth.purgeAccessCodeFailures();
    expect(await pendingCols(email)).toEqual({ h: null, u: null });
    expect((await pendingCols(viva))!.h).not.toBeNull();                  // a que ainda vale fica
  });
});

describe("R-99 — validade e limpeza", () => {
  it("validade: depois de 60 minutos, a senha do cadastro não vale mais (\"inválido\", como antes)", async () => {
    const email = "r99-vencido@exemplo.com";
    await confirmedAccount(email);
    await signUp(email, OUTRO);
    await db.$executeRaw`UPDATE customers SET pending_signup_until = now() - interval '1 minute' WHERE email = ${email}`;
    expect((await login(email, OUTRO)).status).toBe("invalid");
  });

  it("limpeza: confirmar o e-mail, redefinir a senha e entrar com a senha certa apagam a senha do último cadastro", async () => {
    const a = "r99-limpa-confirma@exemplo.com";
    await guestOrder(a);
    const t = await signUp(a, OUTRO);
    expect((await pendingCols(a))!.h).not.toBeNull();
    expect((await Auth.confirmEmail({ code: lastCode(a, /Confirme/) }, t, { ip: IP })).ok).toBe(true);
    expect(await pendingCols(a)).toEqual({ h: null, u: null });

    const b = "r99-limpa-redefine@exemplo.com";
    await confirmedAccount(b); await signUp(b, OUTRO);
    reset(b); await Auth.requestPasswordReset({ email: b }, { ip: IP }); await flush();
    expect(await Auth.resetPassword({ email: b, code: lastCode(b, /Redefinição/), password: "terceira frase comprida", confirm: "terceira frase comprida" }, { ip: IP })).toEqual({ ok: true });
    expect(await pendingCols(b)).toEqual({ h: null, u: null });

    const c = "r99-limpa-entra@exemplo.com";
    await confirmedAccount(c); await signUp(c, OUTRO);
    expect((await login(c, DONA)).status).toBe("ok");
    expect(await pendingCols(c)).toEqual({ h: null, u: null });
  });
});
