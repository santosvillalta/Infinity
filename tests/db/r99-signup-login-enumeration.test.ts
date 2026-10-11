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
const { setChannelPrice } = await import("@/modules/pricing/pricing.service");
const { addImage, setProductStatus, updateProduct } = await import("@/modules/products/products.service");
const { recordMovement } = await import("@/modules/inventory/inventory.service");
const { updateSetting } = await import("@/modules/settings/settings.service");
const Cart = await import("@/modules/cart/cart.service");
const { placeOrder } = await import("@/modules/checkout/checkout.service");
const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service");
const Auth = await import("@/modules/customers/customer-auth.service");
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import type { SessionUser } from "@/modules/auth/rbac";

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
    const casos: Record<string, string> = { novo: "r99-novo@exemplo.com", visitante: "r99-visitante@exemplo.com", outro: "r99-outro@exemplo.com", conta: "r99-conta@exemplo.com" };
    await guestOrder(casos.visitante!);
    await signUp(casos.outro!, DONA, "Outra Pessoa");               // cadastro de outra pessoa, nunca confirmado
    await confirmedAccount(casos.conta!);
    const respostas: Record<string, string> = {}; const custo: Record<string, number> = {};
    for (const [nome, email] of Object.entries(casos)) {
      await signUp(email, OUTRO);
      calls.n = 0;
      respostas[nome] = (await login(email, OUTRO)).status;
      custo[nome] = calls.n;
    }
    expect(respostas).toEqual({ novo: "unverified", visitante: "unverified", outro: "unverified", conta: "unverified" });
    expect(custo).toEqual({ novo: 2, visitante: 2, outro: 2, conta: 2 });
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
    if (r.status === "unverified") expect(await Auth.confirmEmail({ code: "123456" }, r.ticket, { ip: IP })).toEqual({ ok: false, reason: "invalid" });
    expect((await login(email, DONA)).status).toBe("ok");
  });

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
