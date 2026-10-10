/**
 * Checkout Pro — server actions ("Pagar com Mercado Pago", "Verificar agora") e rota de RETORNO do navegador, chamadas como o
 * Next as chama (banco `_test`, serviços reais, Mercado Pago simulado). `next/headers`, `next/cache`, a sessão do cliente e o
 * contexto de analytics são substituídos — nada mais. Prova: acesso só para o dono (cookie do navegador ou conta), ids
 * forjados não consultam nada, limite de frequência por pedido, destino FIXO do retorno, `status` da URL ignorado, e mensagens
 * financeiras verdadeiras (nunca "nada foi cobrado" sem prova; analytics nunca vira erro do pagamento).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
const who: { id: string | null } = { id: null };
const analytics = { fail: false, calls: 0 };
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined) }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/customer-session", () => ({ currentCustomer: async () => (who.id ? { id: who.id, email: "x", name: "x" } : null) }));
vi.mock("@/modules/analytics/session", () => ({ analyticsContext: async () => { analytics.calls += 1; if (analytics.fail) throw new Error("analytics fora do ar"); return {}; } }));

const { db, truncateAll } = await import("./setup");
const { customer, orderFor, setupStore } = await import("./helpers/stage25");
const { FakeCheckoutPro } = await import("./helpers/fake-checkout-pro");
const { RefundMP } = await import("./helpers/fake-mp-refunds");
const Pay = await import("@/modules/payments/payments.service");
const CS = await import("@/modules/payments/checkout-sessions.service");
const { openCheckoutProAction, verifyCheckoutProAction } = await import("@/app/(storefront)/pedido/[id]/actions");
const { GET: returnRoute } = await import("@/app/(storefront)/pedido/[id]/retorno-mp/route");
const { NextRequest } = await import("next/server");
const { ORDERS_COOKIE, addOwnedOrder } = await import("@/modules/orders/order-access");

const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const OWNER = { id: "", email: "duda.cpa@exemplo.com" }; const OTHER = { id: "", email: "eva.cpa@exemplo.com" };
let fake: InstanceType<typeof FakeCheckoutPro>;
const form = (orderId: string) => { const f = new FormData(); f.set("orderId", orderId); return f; };
// cookie montado como o checkout monta (`addOwnedOrder`) — continua valendo com a permissão ASSINADA do R-71 (PR #21)
const asBrowserOf = (orderId: string | null) => { jar.clear(); who.id = null; if (orderId) jar.set(ORDERS_COOKIE, addOwnedOrder(undefined, orderId)); };
const asAccount = (customerId: string | null) => { jar.clear(); who.id = customerId; };
const sessions = (orderId: string) => db.checkoutSession.count({ where: { orderId } });
const ret = (orderId: string, qs = "") => returnRoute(new NextRequest(`http://localhost:3200/pedido/${orderId}/retorno-mp${qs}`), { params: Promise.resolve({ id: orderId }) });
const newOrder = async () => (await orderFor(OWNER.id, OWNER.email, "awaiting_payment")).orderId;

beforeAll(async () => { await truncateAll(); await setupStore(); OWNER.id = await customer(OWNER.email); OTHER.id = await customer(OTHER.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro(); analytics.fail = false; analytics.calls = 0;
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: null, contracts: null });
  Pay.setGatewayForTests(new RefundMP()); Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false); await truncateAll(); await db.$disconnect(); });

describe("openCheckoutProAction — acesso e respostas", () => {
  it("dono pelo cookie do navegador: abre e devolve o link do Mercado Pago (host aceito)", async () => {
    const id = await newOrder(); asBrowserOf(id);
    const r = await openCheckoutProAction({}, form(id));
    expect(r.error).toBeUndefined();
    expect(r.url).toMatch(/^https:\/\/www\.mercadopago\.com\.br\//);
    expect(fake.calls).toBe(1);
  });
  it("dono pela CONTA: abre; outra conta / sem acesso / id forjado: 'não encontrado' e NADA é consultado nem gravado", async () => {
    const id = await newOrder();
    asAccount(OWNER.id);
    expect((await openCheckoutProAction({}, form(id))).url).toBeTruthy();
    const id2 = await newOrder();
    for (const setup of [() => asAccount(OTHER.id), () => asBrowserOf(null), () => asBrowserOf("00000000-0000-4000-8000-0000000000aa")]) {
      setup();
      expect((await openCheckoutProAction({}, form(id2))).error).toMatch(/não encontrad/i);
    }
    asBrowserOf(id2);
    for (const forged of ["1 OR 1=1", "../../admin", "", id2.toUpperCase().replace(/-/g, "")]) expect((await openCheckoutProAction({}, form(forged))).error).toMatch(/não encontrad/i);
    expect(await sessions(id2)).toBe(0);
    expect(fake.calls + fake.accountCalls).toBe(1 + 1);                             // só a abertura legítima do primeiro pedido
  });
  it("limite de frequência por pedido", async () => {
    const id = await newOrder(); asBrowserOf(id);
    const out: string[] = [];
    for (let i = 0; i < 8; i++) out.push((await openCheckoutProAction({}, form(id))).error ?? "ok");
    expect(out.filter((x) => /Muitas verificações/.test(x)).length).toBeGreaterThan(0);
    expect(fake.calls).toBe(1);                                                       // reaproveitamento + limite: um POST só
  });
  it("criação com resultado INCERTO (resposta perdida): sem erro, sem link, estado 'unknown' — nunca 'nada foi cobrado'", async () => {
    const id = await newOrder(); asBrowserOf(id);
    fake.modes = ["exec_timeout"];
    const r = await openCheckoutProAction({}, form(id));
    expect(r).toMatchObject({ url: null, state: "unknown" });
    expect(JSON.stringify(r)).not.toMatch(/nada foi cobrado/i);
  });
  it("falha DEPOIS de gravar a sessão (erro inesperado ao ligar a preferência): mensagem incerta, sessão preservada, sem 'nada foi cobrado'", async () => {
    const id = await newOrder(); asBrowserOf(id);
    const orig = fake.createPreference.bind(fake);
    fake.createPreference = async (i) => ({ ...(await orig(i)), preferenceId: "x".repeat(121) });   // viola o CHECK do banco ao gravar
    const r = await openCheckoutProAction({}, form(id));
    expect(r.error).toMatch(/não pague de novo/i);
    expect(r.error).not.toMatch(/nada foi cobrado/i);
    expect(await db.checkoutSession.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ state: "creating" });   // a descoberta resolve depois
  });
  it("falha do ANALYTICS não transforma a abertura válida em erro", async () => {
    const id = await newOrder(); asBrowserOf(id);
    analytics.fail = true;
    const r = await openCheckoutProAction({}, form(id));
    expect(analytics.calls).toBe(1);
    expect(r.error).toBeUndefined();
    expect(r.url).toMatch(/^https:\/\/www\.mercadopago\.com\.br\//);
  });
  it("reaproveitamento: segunda chamada devolve o MESMO link, sem POST novo", async () => {
    const id = await newOrder(); asBrowserOf(id);
    const a = await openCheckoutProAction({}, form(id)); const b = await openCheckoutProAction({}, form(id));
    expect(b.url).toBe(a.url);
    expect(fake.calls).toBe(1);
  });
});

describe("verifyCheckoutProAction", () => {
  it("dono verifica (só consulta); sem acesso → não encontrado; limite por pedido", async () => {
    const id = await newOrder(); asBrowserOf(id);
    await openCheckoutProAction({}, form(id));
    expect((await verifyCheckoutProAction({}, form(id))).error).toBeUndefined();
    asAccount(OTHER.id);
    expect((await verifyCheckoutProAction({}, form(id))).error).toMatch(/não encontrad/i);
    asBrowserOf(id);
    const errs: string[] = [];
    for (let i = 0; i < 8; i++) errs.push((await verifyCheckoutProAction({}, form(id))).error ?? "ok");
    expect(errs.some((e) => /Muitas verificações/.test(e))).toBe(true);
    expect(fake.calls).toBe(1);
  });
});

describe("'Verificar agora' logo depois do retorno (dentro do intervalo mínimo da descoberta)", () => {
  it("reconsulta por id a cobrança conhecida e ainda pendente — a aprovação aparece; a busca ampla segue com o intervalo", async () => {
    const id = await newOrder(); asBrowserOf(id);
    await openCheckoutProAction({}, form(id));
    const pref = fake.prefs.at(-1)!;
    const charge = fake.pay(pref, { method: "pix", status: "pending" });
    await ret(id, `?payment_id=${charge}&preference_id=${pref.preferenceId}`);          // descoberta com claim (intervalo começa)
    expect((await db.payment.findFirstOrThrow({ where: { orderId: id } })).status).toBe("pending");
    fake.set(charge, { status: "approved" });
    const searches = fake.chargeSearches;
    expect((await verifyCheckoutProAction({}, form(id))).error).toBeUndefined();
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("paid");
    expect(fake.chargeSearches).toBe(searches);                                        // sem busca ampla dentro do intervalo
  });
});

describe("rota de retorno /pedido/[id]/retorno-mp", () => {
  it("sem acesso / id forjado → /meus-pedidos, sem nenhuma consulta", async () => {
    const id = await newOrder(); asBrowserOf(id);
    await openCheckoutProAction({}, form(id));
    const charge = fake.pay(fake.prefs.at(-1)!);
    const before = fake.getChargeCalls;
    asAccount(OTHER.id);
    const r1 = await ret(id, `?payment_id=${charge}&status=approved`);
    expect(new URL(r1.headers.get("location")!).pathname).toBe("/meus-pedidos");
    asBrowserOf(id);
    const r2 = await ret("../admin", `?payment_id=${charge}`);
    expect(new URL(r2.headers.get("location")!).pathname).toBe("/meus-pedidos");
    expect(fake.getChargeCalls).toBe(before);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("awaiting_payment");
  });
  it("dono: destino FIXO (ignora next/redirect da URL); status=approved da URL ignorado; payment_id só como dica consultada", async () => {
    const id = await newOrder(); asBrowserOf(id);
    await openCheckoutProAction({}, form(id));
    const pref = fake.prefs.at(-1)!;
    const charge = fake.pay(pref, { method: "pix", status: "pending" });
    const r = await ret(id, `?payment_id=${charge}&status=approved&collection_status=approved&preference_id=${pref.preferenceId}&next=https://evil.example.com&redirect=//evil.example.com`);
    expect(r.status).toBe(303);
    const loc = new URL(r.headers.get("location")!);
    expect(loc.origin).toBe(new URL(CS.checkoutReturnUrl(id)).origin);                // site configurado (A-1), não o host da requisição
    expect(loc.pathname + loc.search).toBe(`/pedido/${id}?retorno=mp`);
    expect((await db.payment.findFirstOrThrow({ where: { orderId: id } })).status).toBe("pending");   // a consulta decidiu
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("awaiting_payment");
    fake.set(charge, { status: "approved" });
    await ret(id, `?payment_id=${charge}&preference_id=${pref.preferenceId}`);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("paid");
    expect(await db.payment.count({ where: { orderId: id } })).toBe(1);
  });
  it("limite de frequência: depois do limite o retorno ainda redireciona, mas NÃO consulta", async () => {
    const id = await newOrder(); asBrowserOf(id);
    await openCheckoutProAction({}, form(id));
    const charge = fake.pay(fake.prefs.at(-1)!, { method: "pix", status: "pending" });
    for (let i = 0; i < 10; i++) await ret(id, `?payment_id=${charge}`);
    const calls = fake.getChargeCalls;
    const r = await ret(id, `?payment_id=${charge}`);
    expect(new URL(r.headers.get("location")!).pathname).toBe(`/pedido/${id}`);
    expect(fake.getChargeCalls).toBe(calls);
  });
  it("A-1: atrás de proxy/túnel (URL interna na requisição) o retorno e a recusa vão para o SITE CONFIGURADO", async () => {
    CS.setCheckoutProForTests({ env: { ...ON, NEXT_PUBLIC_SITE_URL: "https://loja-homolog.exemplo.com.br" } });
    const id = await newOrder(); asBrowserOf(id);
    const interna = (oid: string) => returnRoute(new NextRequest(`https://localhost:3000/pedido/${oid}/retorno-mp`), { params: Promise.resolve({ id: oid }) });
    const r = await interna(id);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe(`https://loja-homolog.exemplo.com.br/pedido/${id}?retorno=mp`);
    asBrowserOf(null);
    expect((await interna(id)).headers.get("location")).toBe("https://loja-homolog.exemplo.com.br/meus-pedidos");
    expect((await interna("nao-e-uuid")).headers.get("location")).toBe("https://loja-homolog.exemplo.com.br/meus-pedidos");
  });
});
