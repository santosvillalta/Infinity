/**
 * R-104 — a conta nova não herda os dados de quem comprou sem conta (achado M-7 da revisão do PR #38). Na confirmação do
 * cadastro, a conta fica com o NOME digitado por quem provou ser dona do e-mail; linha de visitante perde o telefone e o
 * documento herdados (também por "Esqueci minha senha"). Ver docs/05-seguranca/R-104_CONTA_NAO_HERDA_DADOS.md.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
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

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000104", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const IP = "198.51.100.104";
const SENHA = "bancada de testes azul";
const sent: EmailMessage[] = [];
const flush = () => new Promise((r) => setTimeout(r, 30));
const lastCode = (to: string, subject: RegExp) => { const m = sent.filter((x) => x.to === to && subject.test(x.subject)).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)![1]! : null; };
let off100 = "";

/** Compra SEM conta: cria a linha de visitante com os dados de QUEM COMPROU. */
async function guestOrder(email: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  return placeOrder(t, null, { name: "Quem Comprou", email, phone: "11933334444", document: "52998224725",
    address: { zip: "04567-000", street: "Rua do Comprador", number: "77", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
}
const row = (email: string) => db.customer.findUniqueOrThrow({ where: { email }, select: { id: true, name: true, phone: true, document: true, documentType: true, isGuest: true, emailVerifiedAt: true } });
async function signUp(email: string, name: string) {
  Auth.resetCustomerAuthLimitsForTests(IP, email);
  const s = await Auth.signUp({ name, email, password: SENHA, confirm: SENHA }, { ip: IP });
  if (s.status !== "sent") throw new Error(`cadastro falhou: ${JSON.stringify(s)}`);
  await flush();
  return s.ticket;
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

describe("R-104 — a conta não herda os dados de quem comprou sem conta", () => {
  it("cadastro + confirmação sobre linha de visitante: nome digitado; telefone e documento de quem comprou apagados; o pedido guarda os dele", async () => {
    const email = "r104-dona@exemplo.com";
    const o = await guestOrder(email);
    expect(await row(email)).toMatchObject({ name: "Quem Comprou", phone: "11933334444", document: "52998224725", isGuest: true });
    const ticket = await signUp(email, "Dona Real");
    const r = await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, ticket, { ip: IP });
    expect(r.ok).toBe(true);
    expect(await row(email)).toMatchObject({ name: "Dona Real", phone: null, document: null, documentType: null, isGuest: false });
    expect(await Acc.getAccountOverview((await row(email)).id)).toMatchObject({ name: "Dona Real", phone: null });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { customerSnapshot: true } });
    expect(order.customerSnapshot).toMatchObject({ name: "Quem Comprou", phone: "11933334444", document: "52998224725" });   // o pedido é de quem comprou
    const a = await db.auditLog.findFirstOrThrow({ where: { entityType: "customer", entityId: (await row(email)).id, action: "customer.guest_data_cleared" } });
    expect(JSON.stringify(a.after)).not.toMatch(/11933334444|52998224725|Quem Comprou/);   // a auditoria diz QUAIS campos, nunca os valores
  });

  it("\"Esqueci minha senha\" sobre linha de visitante: telefone e documento apagados (o nome fica — resíduo, editável em Meus dados)", async () => {
    const email = "r104-recupera@exemplo.com";
    await guestOrder(email);
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.requestPasswordReset({ email }, { ip: IP })).toEqual({ status: "sent" }); await flush();
    expect(await Auth.resetPassword({ email, code: lastCode(email, /Redefinição/), password: SENHA, confirm: SENHA }, { ip: IP })).toEqual({ ok: true });
    expect(await row(email)).toMatchObject({ name: "Quem Comprou", phone: null, document: null, documentType: null, isGuest: false });
  });

  it("alguém cria a conta com o e-mail da dona e não confirma; a dona se cadastra e confirma → o nome é o DELA", async () => {
    const email = "r104-intruso@exemplo.com";
    await signUp(email, "Intruso");
    const ticket = await signUp(email, "Dona Real");
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, ticket, { ip: IP })).ok).toBe(true);
    expect((await row(email)).name).toBe("Dona Real");
  });

  it("comprovante antigo (sem o nome): a confirmação continua valendo; telefone e documento herdados apagados; nome não muda", async () => {
    const email = "r104-antigo@exemplo.com";
    await guestOrder(email);
    const t = await signUp(email, "Dona Real");
    const r = await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, { token: t.token, email: t.email }, { ip: IP });
    expect(r.ok).toBe(true);
    expect(await row(email)).toMatchObject({ name: "Quem Comprou", phone: null, document: null });
  });

  // revisão do merge da main no PR #46 (M-1): com o R-99, a senha do cadastro leva a "Falta confirmar seu e-mail" pela tela de
  // login, e o comprovante refeito ali perdia o nome — a conta nascia com o nome de quem comprou
  it("M-1: cadastro → \"Entrar\" antes do código (MESMO navegador) → confirmação: o nome digitado continua valendo", async () => {
    const email = "r104-login-antes@exemplo.com";
    await guestOrder(email);
    const t = await signUp(email, "Dona Real");
    const l = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket: t });
    expect(l.status).toBe("unverified");
    const t2 = (l as { ticket: Auth.ConfirmationTicket }).ticket;
    expect(t2).toMatchObject({ token: t.token, email, name: "Dona Real" });            // o comprovante mantido leva o nome
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, t2, { ip: IP })).ok).toBe(true);
    expect(await row(email)).toMatchObject({ name: "Dona Real", phone: null, document: null, isGuest: false });
  });

  it("M-1: nome inválido no comprovante apresentado ao login é descartado (não vira nome da conta)", async () => {
    const email = "r104-login-nome-ruim@exemplo.com";
    await guestOrder(email);
    const t = await signUp(email, "Dona Real");
    const l = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket: { ...t, name: "x\u0000y" } });
    expect(l.status).toBe("unverified");
    expect((l as { ticket: Auth.ConfirmationTicket }).ticket.name).toBeUndefined();
  });

  it("R-106 (d): \"Entrar\" em OUTRO navegador (sem o comprovante do cadastro) → comprovante novo sem nome; na confirmação o nome da linha fica (resíduo); telefone e documento saem", async () => {
    const email = "r104-login-outro@exemplo.com";
    await guestOrder(email);
    await signUp(email, "Dona Real");
    const l = await Auth.logInWithPassword({ email, password: SENHA }, { ip: IP, ticket: null });
    expect(l.status).toBe("unverified");
    const t2 = (l as { ticket: Auth.ConfirmationTicket }).ticket;
    expect(t2.name).toBeUndefined();
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, t2, { ip: IP })).ok).toBe(true);
    expect(await row(email)).toMatchObject({ name: "Quem Comprou", phone: null, document: null, isGuest: false });
  });

  it("cadastro novo (sem linha anterior): igual a antes — nome digitado, sem telefone nem documento", async () => {
    const email = "r104-novo@exemplo.com";
    const ticket = await signUp(email, "Cliente Novo");
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, ticket, { ip: IP })).ok).toBe(true);
    expect(await row(email)).toMatchObject({ name: "Cliente Novo", phone: null, document: null, isGuest: false });
  });

  it("cookie de confirmação: leva token, e-mail e nome; o antigo (token.e-mail) continua sendo lido; nome inválido é ignorado", async () => {
    const { decodeConfirmationCookie, encodeConfirmationCookie } = await import("@/lib/confirmation-cookie");
    const t = { token: "tok_ABC-123", email: "dona@exemplo.com", name: "Dona Real · Ltda.", expiresAt: new Date() };
    expect(decodeConfirmationCookie(encodeConfirmationCookie(t))).toEqual({ token: "tok_ABC-123", email: "dona@exemplo.com", name: "Dona Real · Ltda." });
    expect(decodeConfirmationCookie(`tok_ABC-123.${Buffer.from("dona@exemplo.com").toString("base64url")}`)).toEqual({ token: "tok_ABC-123", email: "dona@exemplo.com" });
    expect(decodeConfirmationCookie(`tok.${Buffer.from("dona@exemplo.com").toString("base64url")}.${Buffer.from("x").toString("base64url")}`)).toEqual({ token: "tok", email: "dona@exemplo.com" });
    expect(decodeConfirmationCookie("lixo")).toBeNull();
  });

  // revisão independente do PR #46 (B-3, B-4)
  it("B-3a: \"Esqueci minha senha\" numa conta JÁ confirmada não apaga nada (a limpeza é só da linha de visitante)", async () => {
    const email = "r104-confirmada@exemplo.com";
    const ticket = await signUp(email, "Conta Antiga");
    expect((await Auth.confirmEmail({ code: lastCode(email, /Confirme/) }, ticket, { ip: IP })).ok).toBe(true);
    await Acc.updateCustomerProfile((await row(email)).id, { name: "Conta Antiga", phone: "11977776666" });
    await db.customer.update({ where: { email }, data: { document: "39053344705", documentType: "cpf" } });
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.requestPasswordReset({ email }, { ip: IP })).toEqual({ status: "sent" }); await flush();
    expect(await Auth.resetPassword({ email, code: lastCode(email, /Redefinição/), password: "outra frase bem comprida", confirm: "outra frase bem comprida" }, { ip: IP })).toEqual({ ok: true });
    expect(await row(email)).toMatchObject({ name: "Conta Antiga", phone: "11977776666", document: "39053344705" });
  });

  it("B-3b/c: código errado (outra pessoa) não confirma nem apaga nada; clique duplo: a 2ª confirmação é recusada e a limpeza é auditada UMA vez", async () => {
    const email = "r104-duplo@exemplo.com";
    await guestOrder(email);
    const ticket = await signUp(email, "Dona Real");
    const code = lastCode(email, /Confirme/)!;
    expect(await Auth.confirmEmail({ code: code === "000000" ? "111111" : "000000" }, ticket, { ip: IP })).toEqual({ ok: false, reason: "invalid" });
    expect(await row(email)).toMatchObject({ name: "Quem Comprou", phone: "11933334444", document: "52998224725", isGuest: true });   // nada mudou
    const [a, b] = await Promise.all([Auth.confirmEmail({ code }, ticket, { ip: IP }), Auth.confirmEmail({ code }, ticket, { ip: IP })]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await db.auditLog.count({ where: { entityType: "customer", entityId: (await row(email)).id, action: "customer.guest_data_cleared" } })).toBe(1);
  });

  it("B-4: nome com caractere de controle é recusado no cadastro (antes de gastar o código) e ignorado no cookie; emoji vale", async () => {
    const { decodeConfirmationCookie, encodeConfirmationCookie } = await import("@/lib/confirmation-cookie");
    Auth.resetCustomerAuthLimitsForTests(IP, "r104-nul@exemplo.com");
    expect(await Auth.signUp({ name: "Nome\u0000Ruim", email: "r104-nul@exemplo.com", password: SENHA, confirm: SENHA }, { ip: IP })).toMatchObject({ status: "invalid", field: "name" });
    const t = { token: "tok", email: "dona@exemplo.com", expiresAt: new Date() };
    expect(decodeConfirmationCookie(encodeConfirmationCookie({ ...t, name: "Dona\u0000Real" }))).toEqual({ token: "tok", email: "dona@exemplo.com" });
    expect(decodeConfirmationCookie(encodeConfirmationCookie({ ...t, name: "x".repeat(121) }))).toEqual({ token: "tok", email: "dona@exemplo.com" });
    expect(decodeConfirmationCookie(encodeConfirmationCookie({ ...t, name: "Dona Real 💡" }))).toEqual({ token: "tok", email: "dona@exemplo.com", name: "Dona Real 💡" });
  });
});
