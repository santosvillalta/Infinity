/**
 * Etapa 24B.2 — conta do cliente com SENHA. Segurança primeiro: senha só como Argon2id, confirmação de e-mail presa ao
 * navegador, enumeração, força bruta/rate limit, código expirado/reutilizado, recuperação que revoga sessões, troca com
 * senha atual, vínculo só com e-mail comprovado (auditado), IDOR, sessão revogável, cliente ≠ admin e nada sensível em log.
 * Banco `_test`; e-mails capturados por um sender de teste.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
import * as Acc from "@/modules/customers/customer-account.service";
import { canAccessOrder } from "@/modules/orders/order-access";
import { loadSessionUser } from "@/modules/auth/session-user";
import { loginWithCredentials } from "@/modules/auth/auth.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000242", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const IP = "198.51.100.7";
const SENHA = "bancada de testes azul";
const OUTRA = "outra frase bem comprida";
const sent: EmailMessage[] = [];
const flush = () => new Promise((r) => setTimeout(r, 30));   // o envio do código não é aguardado pela resposta (tempo neutro)
const mails = (to: string, subject: RegExp) => sent.filter((x) => x.to === to && subject.test(x.subject));
const lastCode = (to: string, subject = /Confirme|Redefinição|código/) => { const m = mails(to, subject).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)![1]! : null; };
const other = (c: string) => (c === "000000" ? "111111" : "000000");
let off100 = "";

async function guestOrder(email: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  return placeOrder(t, null, { name: "Cliente Teste", email, phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
}
/** Cadastro completo: senha → código de confirmação (no mesmo "navegador") → sessão. */
async function register(email: string, password = SENHA, name = "Cliente Teste") {
  Auth.resetCustomerAuthLimitsForTests(IP, email);
  const s = await Auth.signUp({ name, email, password, confirm: password }, { ip: IP });
  if (s.status !== "sent") throw new Error(`cadastro falhou: ${JSON.stringify(s)}`);
  await flush();
  const r = await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, s.ticket, { ip: IP });
  if (!r.ok) throw new Error("confirmação falhou");
  return r;
}
async function login(email: string, password = SENHA) {
  Auth.resetCustomerAuthLimitsForTests(IP, email);
  return Auth.logInWithPassword({ email, password }, { ip: IP });
}
async function resetWith(email: string, password: string) {
  Auth.resetCustomerAuthLimitsForTests(IP, email);
  expect(await Auth.requestPasswordReset({ email }, { ip: IP })).toEqual({ status: "sent" }); await flush();
  return Auth.resetPassword({ email, code: lastCode(email, /Redefinição/), password, confirm: password }, { ip: IP });
}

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

describe("24B.2 — cadastro e confirmação de e-mail", () => {
  it("cadastro cria conta PENDENTE; senha só como Argon2id; só entra depois de confirmar o e-mail", async () => {
    const email = "nova@exemplo.com";
    const s = await Auth.signUp({ name: "Nova Cliente", email, password: SENHA, confirm: SENHA }, { ip: IP });
    expect(s.status).toBe("sent");
    const c = await db.customer.findUniqueOrThrow({ where: { email } });
    expect(c.emailVerifiedAt).toBeNull();                                            // digitar o e-mail não o comprova
    // R-99 (conferência do delta do PR #47, ALTA-A): a conta nova não tem senha utilizável até confirmar — a senha escolhida
    // fica na marca de 60 min (como em qualquer linha) e no código; a confirmação a aplica
    expect(c.passwordHash).toBeNull();
    expect(c.pendingSignupHash).toMatch(/^\$argon2id\$/); expect(c.pendingSignupHash).not.toContain(SENHA);
    expect(await db.customerSession.count({ where: { customerId: c.id } })).toBe(0);
    const row = await db.customerAccessCode.findFirstOrThrow({ where: { email, purpose: "verify_email" } });
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/); expect(row.bindingHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.bindingHash).not.toBe(s.status === "sent" ? s.ticket.token : "");        // token do navegador só no cookie

    const antes = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP });
    expect(antes.status).toBe("unverified");                                           // senha certa, e-mail não confirmado → novo código
    if (s.status !== "sent" || antes.status !== "unverified") throw new Error();
    await flush();
    const code = lastCode(email, /Confirme/)!;
    expect(await Auth.confirmEmail({ code }, s.ticket, { ip: IP })).toEqual({ ok: false, reason: "invalid" });  // código do outro "navegador"
    const r = await Auth.confirmEmail({ code }, antes.ticket, { ip: IP });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error();
    expect(await Auth.resolveCustomerSession(r.session.token)).toMatchObject({ email, name: "Nova Cliente" });
    expect(await Auth.confirmEmail({ code }, antes.ticket, { ip: IP })).toEqual({ ok: false, reason: "invalid" });   // reutilizado
    expect((await db.customerAccessCode.findMany({ where: { email } })).every((x) => x.pendingPasswordHash === null)).toBe(true);
    for (const a of await db.auditLog.findMany({ where: { entityId: c.id } })) expect(JSON.stringify(a)).not.toMatch(/nova@exemplo|argon2|bancada/);
  });

  it("validações: nome, e-mail, senha fraca, confirmação diferente — nada é criado", async () => {
    const base = { name: "Fulano", email: "valida@exemplo.com", password: SENHA, confirm: SENHA };
    expect(await Auth.signUp({ ...base, name: "" }, { ip: IP })).toMatchObject({ status: "invalid", field: "name" });
    expect(await Auth.signUp({ ...base, email: "x" }, { ip: IP })).toMatchObject({ status: "invalid", field: "email" });
    expect(await Auth.signUp({ ...base, password: "curta", confirm: "curta" }, { ip: IP })).toMatchObject({ status: "invalid", field: "password" });
    expect(await Auth.signUp({ ...base, password: "1234567890", confirm: "1234567890" }, { ip: IP })).toMatchObject({ status: "invalid", field: "password" });
    expect(await Auth.signUp({ ...base, confirm: "outra coisa qualquer" }, { ip: IP })).toMatchObject({ status: "invalid", field: "confirm" });
    expect(await db.customer.count({ where: { email: "valida@exemplo.com" } })).toBe(0);
  });

  it("pré-sequestro: 2º cadastro alheio com o mesmo e-mail não faz o dono ativar a conta com a senha do outro", async () => {
    const email = "dono.email@exemplo.com";
    const vitima = await Auth.signUp({ name: "Dono", email, password: SENHA, confirm: SENHA }, { ip: IP });
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    const atacante = await Auth.signUp({ name: "Outro", email, password: OUTRA, confirm: OUTRA }, { ip: "203.0.113.9" });
    if (vitima.status !== "sent" || atacante.status !== "sent") throw new Error();
    await flush();
    // o código enviado por causa do atacante não vale no navegador da vítima
    expect(await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, vitima.ticket, { ip: IP })).toEqual({ ok: false, reason: "invalid" });
    expect(await Auth.resendConfirmation(vitima.ticket)).toEqual({ status: "sent" }); await flush();
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, vitima.ticket, { ip: IP })).ok).toBe(true);
    expect((await login(email, SENHA)).status).toBe("ok");                             // vale a senha de quem confirmou
    expect((await login(email, OUTRA)).status).toBe("invalid");
  });

  it("confirmação: código expirado e força bruta (5 erros derrubam o código); reenvio só para o navegador certo", async () => {
    const email = "confirma@exemplo.com";
    const s = await Auth.signUp({ name: "Conf", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error(); await flush();
    const certo = lastCode(email, /Confirme/)!;
    for (let i = 0; i < customerAccount.code.maxAttempts; i++) expect((await Auth.confirmEmail({ code: other(certo) }, s.ticket, { ip: IP })).ok).toBe(false);
    expect((await Auth.confirmEmail({ code: certo }, s.ticket, { ip: IP })).ok).toBe(false);
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    const antes = sent.length;
    await Auth.resendConfirmation({ token: "y".repeat(43), email }); await flush();            // navegador sem vínculo: nada sai
    expect(sent.length).toBe(antes);
    await Auth.resendConfirmation(s.ticket); await flush();
    await db.customerAccessCode.updateMany({ where: { email, consumedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, s.ticket, { ip: IP })).ok).toBe(false);   // expirado
  });
});

describe("24B.2 — login com senha", () => {
  it("correto → sessão nova a cada login; errado → mensagem neutra; conta sem senha (visitante) não entra", async () => {
    await register("login@exemplo.com");
    const a = await login("login@exemplo.com"); const b = await login("login@exemplo.com");
    if (a.status !== "ok" || b.status !== "ok") throw new Error();
    expect(a.session.token).not.toBe(b.session.token);
    expect(await login("login@exemplo.com", "senha errada qualquer")).toEqual({ status: "invalid" });
    await guestOrder("so.visitante@exemplo.com");
    expect(await login("so.visitante@exemplo.com", SENHA)).toEqual({ status: "invalid" });
  });

  it("enumeração: login, cadastro e recuperação respondem igual exista ou não a conta", async () => {
    await register("existe@exemplo.com");
    expect(await login("existe@exemplo.com", "senha errada qualquer")).toEqual(await login("naoexiste@exemplo.com", "senha errada qualquer"));
    sent.length = 0;
    const x = await Auth.signUp({ name: "Xavier", email: "existe@exemplo.com", password: OUTRA, confirm: OUTRA }, { ip: IP });
    const y = await Auth.signUp({ name: "Yara", email: "livre@exemplo.com", password: OUTRA, confirm: OUTRA }, { ip: IP });
    expect(x.status).toBe(y.status); expect(Object.keys(x).sort()).toEqual(Object.keys(y).sort());
    await flush();
    expect(mails("existe@exemplo.com", /já tem conta/)).toHaveLength(1);              // o dono é avisado; nenhum código
    expect(mails("existe@exemplo.com", /Confirme/)).toHaveLength(0);
    expect((await login("existe@exemplo.com", SENHA)).status).toBe("ok");            // senha dele intacta
    expect(await Auth.requestPasswordReset({ email: "existe@exemplo.com" }, { ip: IP })).toEqual(await Auth.requestPasswordReset({ email: "ninguem@exemplo.com" }, { ip: IP }));
    await flush();
    expect(mails("ninguem@exemplo.com", /.*/)).toHaveLength(0);
    // consulta de pedido sem conta (sem mudança)
    const o = await guestOrder("dono.pedido@exemplo.com"); await flush(); sent.length = 0;
    const certo = await Auth.requestOrderLookupCode({ orderNumber: o.orderNumber, email: "dono.pedido@exemplo.com" }, { ip: IP });
    const errado = await Auth.requestOrderLookupCode({ orderNumber: o.orderNumber, email: "outro@exemplo.com" }, { ip: IP });
    expect(certo).toEqual(errado); await flush();
    expect(sent.map((m) => m.to)).toEqual(["dono.pedido@exemplo.com"]);
  });

  it("rate limit: força bruta numa conta (IP+e-mail) e cadastro/recuperação por e-mail", async () => {
    const email = "bruta@exemplo.com";
    await register(email);
    for (let i = 0; i < customerAccount.rate.loginPerIpEmail.max; i++) expect((await Auth.logInWithPassword({ email, password: `errada numero ${i}` }, { ip: IP })).status).toBe("invalid");
    expect(await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP })).toEqual({ status: "limited" });   // nem a certa passa
    expect((await Auth.logInWithPassword({ email, password: SENHA }, { ip: "203.0.113.50" })).status).toBe("ok");    // dono de outro IP não é trancado
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    for (let i = 0; i < customerAccount.rate.resetPerEmail.max; i++) await Auth.requestPasswordReset({ email }, { ip: IP });
    expect(await Auth.requestPasswordReset({ email }, { ip: IP })).toEqual({ status: "limited" });
    const novo = "limite.cadastro@exemplo.com";
    for (let i = 0; i < customerAccount.rate.signupPerEmail.max; i++) await Auth.signUp({ name: "Lia", email: novo, password: SENHA, confirm: SENHA }, { ip: IP });
    expect(await Auth.signUp({ name: "Lia", email: novo, password: SENHA, confirm: SENHA }, { ip: IP })).toEqual({ status: "limited" });
  });
});

describe("24B.2 — recuperação e troca de senha", () => {
  it("redefinição: senha nova vale, antiga não; código não repete; TODAS as sessões antigas caem", async () => {
    const email = "recupera@exemplo.com";
    const r1 = await register(email); const r2 = await login(email);
    if (r2.status !== "ok") throw new Error();
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    await Auth.requestPasswordReset({ email }, { ip: IP }); await flush();
    const code = lastCode(email, /Redefinição/)!;
    // senha fraca não gasta o código
    expect(await Auth.resetPassword({ email, code, password: "curta", confirm: "curta" }, { ip: IP })).toMatchObject({ ok: false, reason: "password", field: "password" });
    expect(await Auth.resetPassword({ email, code, password: OUTRA, confirm: OUTRA }, { ip: IP })).toEqual({ ok: true });
    expect(await Auth.resetPassword({ email, code, password: "mais uma frase longa", confirm: "mais uma frase longa" }, { ip: IP })).toEqual({ ok: false, reason: "invalid" });   // replay
    expect(await Auth.resolveCustomerSession(r1.session.token)).toBeNull();
    expect(await Auth.resolveCustomerSession(r2.session.token)).toBeNull();
    expect((await login(email, SENHA)).status).toBe("invalid");
    expect((await login(email, OUTRA)).status).toBe("ok");
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "customer.password_reset" } });
    expect(a.after).toMatchObject({ sessionsRevoked: 2 }); expect(JSON.stringify(a)).not.toMatch(/recupera@|argon2|frase/);
    await flush(); expect(mails(email, /foi alterada/).length).toBeGreaterThan(0);
  });

  it("código de recuperação: expirado e força bruta recusados", async () => {
    const email = "rec.bruta@exemplo.com";
    await register(email);
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    await Auth.requestPasswordReset({ email }, { ip: IP }); await flush();
    const certo = lastCode(email, /Redefinição/)!;
    for (let i = 0; i < customerAccount.code.maxAttempts; i++) expect((await Auth.resetPassword({ email, code: other(certo), password: OUTRA, confirm: OUTRA }, { ip: IP })).ok).toBe(false);
    expect((await Auth.resetPassword({ email, code: certo, password: OUTRA, confirm: OUTRA }, { ip: IP })).ok).toBe(false);
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    await Auth.requestPasswordReset({ email }, { ip: IP }); await flush();
    await db.customerAccessCode.updateMany({ where: { email, consumedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await Auth.resetPassword({ email, code: lastCode(email, /Redefinição/), password: OUTRA, confirm: OUTRA }, { ip: IP })).ok).toBe(false);
    expect((await login(email, SENHA)).status).toBe("ok");                              // nada mudou
  });

  it("troca logado: exige a senha atual; mantém a sessão atual e derruba as outras", async () => {
    const email = "troca@exemplo.com";
    const atual = await register(email); const outra = await login(email);
    if (outra.status !== "ok") throw new Error();
    const id = atual.customerId;
    Auth.resetCustomerAuthLimitsForTests(IP, email, id);
    expect(await Auth.changePassword(id, atual.session.token, { current: "", password: OUTRA, confirm: OUTRA })).toMatchObject({ ok: false, field: "current" });
    expect(await Auth.changePassword(id, atual.session.token, { current: "senha errada qualquer", password: OUTRA, confirm: OUTRA })).toMatchObject({ ok: false, field: "current" });
    expect(await Auth.changePassword(id, atual.session.token, { current: SENHA, password: SENHA, confirm: SENHA })).toMatchObject({ ok: false, field: "password" });
    expect(await Auth.changePassword(id, atual.session.token, { current: SENHA, password: OUTRA, confirm: "diferente da nova" })).toMatchObject({ ok: false, field: "confirm" });
    expect(await Auth.changePassword(id, atual.session.token, { current: SENHA, password: OUTRA, confirm: OUTRA })).toEqual({ ok: true });
    expect(await Auth.resolveCustomerSession(atual.session.token)).not.toBeNull();
    expect(await Auth.resolveCustomerSession(outra.session.token)).toBeNull();
    expect((await login(email, SENHA)).status).toBe("invalid");
    expect((await login(email, OUTRA)).status).toBe("ok");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "customer.password_changed", entityId: id } })).after).toEqual({ otherSessionsRevoked: 1 });
    // limite por cliente
    for (let i = 0; i < customerAccount.rate.passwordChangePerCustomer.max; i++) await Auth.changePassword(id, atual.session.token, { current: "errada errada", password: OUTRA, confirm: OUTRA });
    expect(await Auth.changePassword(id, atual.session.token, { current: OUTRA, password: SENHA, confirm: SENHA })).toEqual({ ok: false, reason: "limited" });
  });
});

describe("24B.2 — vínculo de pedido de visitante", () => {
  it("só aparece na conta DEPOIS de comprovar o e-mail (cadastro ou recuperação); auditado uma vez; outro e-mail não herda", async () => {
    const email = "visitante@exemplo.com";
    const o = await guestOrder(email);
    const guest = await db.customer.findUniqueOrThrow({ where: { email } });
    expect(guest.emailVerifiedAt).toBeNull();
    const fake = await db.customerSession.create({ data: { customerId: guest.id, tokenHash: Auth.sessionTokenHash("x".repeat(43)), expiresAt: new Date(Date.now() + 86_400_000) } });
    expect(await Auth.resolveCustomerSession("x".repeat(43))).toBeNull();          // cadastro de visitante sem comprovação não entra
    await db.customerSession.delete({ where: { id: fake.id } });
    // cadastrar com o e-mail do visitante: nada muda até confirmar
    const s = await Auth.signUp({ name: "Visitante", email, password: SENHA, confirm: SENHA }, { ip: IP });
    expect((await db.customer.findUniqueOrThrow({ where: { email } })).passwordHash).toBeNull();
    if (s.status !== "sent") throw new Error(); await flush();
    const r = await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, s.ticket, { ip: IP });
    if (!r.ok) throw new Error();
    expect(r.customerId).toBe(guest.id);
    expect((await Acc.listCustomerOrderSummaries(r.customerId, 1)).items.map((i) => i.number)).toContain(o.orderNumber);
    await resetWith(email, OUTRA);                                                   // outra comprovação não duplica o vínculo
    expect(await db.auditLog.count({ where: { action: "customer.email_verified", entityId: guest.id } })).toBe(1);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "customer.email_verified", entityId: guest.id } })).after).toMatchObject({ ordersLinked: 1 });

    // visitante que nunca se cadastrou pode criar a senha pela recuperação (prova o e-mail) → pedidos aparecem
    const o2 = await guestOrder("visitante2@exemplo.com");
    expect(await resetWith("visitante2@exemplo.com", SENHA)).toEqual({ ok: true });
    const l = await login("visitante2@exemplo.com");
    if (l.status !== "ok") throw new Error();
    expect((await Acc.listCustomerOrderSummaries(l.customerId, 1)).items.map((i) => i.number)).toContain(o2.orderNumber);

    const outro = await register("outro.cliente@exemplo.com");
    expect((await Acc.listCustomerOrderSummaries(outro.customerId, 1)).total).toBe(0);
  });
});

describe("24B.2 — IDOR e separação", () => {
  it("Cliente A não abre pedido, documento, endereço nem página de pagamento do Cliente B", async () => {
    const A = await register("a.cliente@exemplo.com"); const B = await register("b.cliente@exemplo.com");
    const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
    const ob = await placeOrder(t, B.customerId, { name: "Bia Cliente", email: "b.cliente@exemplo.com", phone: "11999990000", address: { zip: "04567-000", street: "Rua B", number: "2", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
    const doc = await db.orderDocument.create({ data: { orderId: ob.orderId, kind: "nfe_danfe", title: "Nota (teste)", storageKey: `order-documents/test/${ob.orderId}/d.pdf`, contentType: "application/pdf", sizeBytes: 10, source: "test_fixture" } });
    expect(await Acc.getCustomerOrderDetail(B.customerId, ob.orderNumber)).not.toBeNull();
    expect(await Acc.getCustomerOrderDetail(A.customerId, ob.orderNumber)).toBeNull();        // número conhecido
    expect(await canAccessOrder(ob.orderId, { customerId: A.customerId })).toBe(false);          // UUID conhecido
    expect(await Acc.getCustomerDocument(A.customerId, doc.id)).toBeNull();                      // id do documento conhecido
    expect(await Acc.getCustomerDocument(B.customerId, doc.id)).not.toBeNull();
    const addr = await db.address.findFirstOrThrow({ where: { customerId: B.customerId } });
    expect(await Acc.removeCustomerAddress(A.customerId, addr.id)).toBe(false);
    expect(await db.address.count({ where: { id: addr.id } })).toBe(1);
    for (const bad of ["1 OR 1=1", "-1", "abc", "9".repeat(20)]) expect(await Acc.getCustomerOrderDetail(A.customerId, bad)).toBeNull();
  });

  it("documento de fixture nunca aparece em produção", async () => {
    const B = await db.customer.findUniqueOrThrow({ where: { email: "b.cliente@exemplo.com" } });
    const doc = await db.orderDocument.findFirstOrThrow({ where: { order: { customerId: B.id } } });
    const prev = { n: process.env.NODE_ENV, a: process.env.APP_ENV };
    Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "" });
    try { expect(await Acc.getCustomerDocument(B.id, doc.id)).toBeNull(); }
    finally { Object.assign(process.env, { NODE_ENV: prev.n, APP_ENV: prev.a ?? "" }); if (prev.a === undefined) delete process.env.APP_ENV; }
  });

  it("cliente ≠ admin: identidade do cliente não carrega sessão do painel; credenciais não se cruzam", async () => {
    const A = await db.customer.findUniqueOrThrow({ where: { email: "a.cliente@exemplo.com" } });
    expect(await loadSessionUser(A.id)).toBeNull();
    expect(await db.user.count({ where: { email: "a.cliente@exemplo.com" } })).toBe(0);
    // a senha do cliente não abre o painel; a senha do admin não abre conta de cliente (mesmo e-mail nos dois domínios)
    expect((await loginWithCredentials({ email: "a.cliente@exemplo.com", password: SENHA }, { ip: IP })).ok).toBe(false);
    const adminEmail = (await db.user.findFirstOrThrow()).email;
    expect((await login(adminEmail, "dev-only-change-me")).status).toBe("invalid");
    const r = await register(adminEmail);                                              // e-mail do admin vira conta de cliente SEPARADA
    expect(await loadSessionUser(r.customerId)).toBeNull();
    expect((await loginWithCredentials({ email: adminEmail, password: SENHA }, { ip: "203.0.113.77" })).ok).toBe(false);
  });

  it("sessão: logout revoga; expirada ou adulterada não vale", async () => {
    await register("sessao@exemplo.com");
    const r = await login("sessao@exemplo.com");
    if (r.status !== "ok") throw new Error();
    expect(await Auth.resolveCustomerSession(r.session.token)).not.toBeNull();
    expect(await Auth.resolveCustomerSession(r.session.token.slice(0, -1) + (r.session.token.endsWith("A") ? "B" : "A"))).toBeNull();
    await Auth.revokeCustomerSession(r.session.token);
    expect(await Auth.resolveCustomerSession(r.session.token)).toBeNull();
    const r2 = await login("sessao@exemplo.com");
    if (r2.status !== "ok") throw new Error();
    await db.customerSession.updateMany({ where: { tokenHash: Auth.sessionTokenHash(r2.session.token) }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000), expiresAt: new Date(Date.now() - 1000) } });
    expect(await Auth.resolveCustomerSession(r2.session.token)).toBeNull();
  });

  it("dados: só nome/telefone; campo extra (e-mail, isGuest, id, senha) é recusado", async () => {
    const A = await db.customer.findUniqueOrThrow({ where: { email: "a.cliente@exemplo.com" } });
    for (const extra of [{ email: "tomada@exemplo.com" }, { isGuest: true }, { id: crypto.randomUUID() }, { passwordHash: "x" }]) {
      await expect(Acc.updateCustomerProfile(A.id, { name: "Ana", phone: "", ...extra })).rejects.toThrow();
    }
    await Acc.updateCustomerProfile(A.id, { name: "Ana Cliente", phone: "(11) 98888-7777" });
    expect(await db.customer.findUniqueOrThrow({ where: { id: A.id } })).toMatchObject({ name: "Ana Cliente", phone: "11988887777", email: "a.cliente@exemplo.com" });
  });
});

describe("24B.2 — nada sensível em log/auditoria", () => {
  it("cadastro, login, recuperação e troca não escrevem e-mail, senha, hash nem código no console ou na auditoria", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((k) => vi.spyOn(console, k));
    const email = "log.teste@exemplo.com";
    const r = await register(email);
    await login(email, "senha errada de log");
    await resetWith(email, OUTRA);
    const codes = sent.filter((m) => m.to === email).map((m) => /\b(\d{6})\b/.exec(m.text)?.[1]).filter(Boolean) as string[];
    Auth.resetCustomerAuthLimitsForTests(IP, email, r.customerId);
    await Auth.changePassword(r.customerId, null, { current: OUTRA, password: "terceira frase de teste", confirm: "terceira frase de teste" });
    const out = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    spies.forEach((s) => s.mockRestore());
    const audit = JSON.stringify(await db.auditLog.findMany({ where: { entityId: r.customerId } }));
    for (const proibido of [email, SENHA, OUTRA, "terceira frase", "senha errada de log", "$argon2", ...codes]) {
      expect(out).not.toContain(proibido); expect(audit).not.toContain(proibido);
    }
  });
});
