/**
 * Checkout Pro — adapter REAL do Mercado Pago com `fetch` falso (nada sai da máquina). Prova: corpo da preferência (cartão e Pix;
 * boleto fora; sem notification_url), UMA requisição por chamada (sem retry), classificação de falhas da criação (só "não
 * saiu" prova nada criado), paginação com teto e lista incompleta inconclusiva, parsing estrito e minimização (sem pagador/cartão).
 */
import { describe, expect, it } from "vitest";
import { MercadoPagoCheckoutPro, isAllowedCheckoutUrl, parseCharge, preferenceBody, toCents } from "../mercadopago-checkout-pro";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import { checkoutProConfig } from "@config/checkout-pro";

type Handler = (url: string, init: RequestInit) => Promise<Response>;
function gw(handler: Handler) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return handler(url, init); }) as unknown as typeof fetch;
  return { g: new MercadoPagoCheckoutPro("APP_USR-teste", f, 2_000), calls };
}
const json = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const netErr = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });
async function failure(p: Promise<unknown>) { try { await p; } catch (e) { return e as GatewayCallError; } throw new Error("esperava falha"); }
const REF = "INFS-123-00000000-0000-4000-8000-000000000001";
const INPUT = { idempotencyKey: "cps-1", externalReference: REF, amountCents: 12_345, title: "Pedido 123", payerEmail: "a@b.c", methods: ["credit_card", "pix"] as const,
  // prazo CURTO (10 min, reserva terminando): `expiration_date_from` só sai 12:00 se vier de `opensAt` (prazo − 30 min daria 11:40)
  opensAt: new Date("2026-10-02T12:00:00Z"), termEndsAt: new Date("2026-10-02T12:10:00Z"), pixExpiresAt: new Date("2026-10-02T12:40:00Z"), returnUrl: "https://loja.exemplo/pedido/x/retorno-mp" };
const PREF = { id: "123456-0a1b2c3d-0000-4000-8000-000000000001", external_reference: REF, init_point: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1", collector_id: 123456, site_id: "MLB" };

describe("criação da preferência", () => {
  it("corpo: um item com o total, referência exclusiva, boleto excluído, até 12x, binary_mode=false, vigência e back_urls; sem notification_url", () => {
    const b = preferenceBody(INPUT);
    expect(b).toMatchObject({ external_reference: REF, binary_mode: false, expires: true, auto_return: "approved",
      items: [{ quantity: 1, currency_id: "BRL", unit_price: 123.45 }], payer: { email: "a@b.c" },
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "debit_card" }, { id: "prepaid_card" }, { id: "account_money" }], installments: checkoutProConfig.maxInstallments },
      expiration_date_from: "2026-10-02T12:00:00.000Z", expiration_date_to: "2026-10-02T12:10:00.000Z", date_of_expiration: "2026-10-02T12:40:00.000Z",
      back_urls: { success: INPUT.returnUrl, pending: INPUT.returnUrl, failure: INPUT.returnUrl } });
    expect(b).not.toHaveProperty("notification_url");
    expect(JSON.stringify(b)).not.toMatch(/card_number|security_code|cvv/i);
  });
  it("sem HTTPS (ex.: demonstração em http://localhost): sem back_urls nem auto_return — o Mercado Pago recusa domínio local; nada mais muda", () => {
    const b = preferenceBody({ ...INPUT, returnUrl: "http://localhost:3000/pedido/x/retorno-mp" });
    expect(b).not.toHaveProperty("back_urls");
    expect(b).not.toHaveProperty("auto_return");
    expect(b).toMatchObject({ external_reference: REF, binary_mode: false, items: [{ quantity: 1, unit_price: 123.45 }] });
    expect(preferenceBody({ ...INPUT, returnUrl: "não é url" })).not.toHaveProperty("back_urls");
  });
  it("sucesso: POST /checkout/preferences com X-Idempotency-Key da sessão; live_mode ausente no recurso = null", async () => {
    const { g, calls } = gw(async () => json(201, PREF));
    expect(await g.createPreference(INPUT)).toEqual({ preferenceId: PREF.id, externalReference: REF, checkoutUrl: PREF.init_point, liveMode: null, collectorId: "123456", siteId: "MLB" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.mercadopago.com/checkout/preferences");
    expect((calls[0].init.headers as Record<string, string>)["X-Idempotency-Key"]).toBe("cps-1");
  });
  it.each([400, 401, 409, 422, 429, 500, 503])("HTTP %i na criação → DESCONHECIDO e SEM retry (1 requisição)", async (st) => {
    const { g, calls } = gw(async () => json(st, { message: "x" }));
    expect(await failure(g.createPreference(INPUT))).toMatchObject({ outcome: "unknown", code: `http_${st}` });
    expect(calls).toHaveLength(1);
  });
  it("timeout/reset depois de enviar → desconhecido; conexão recusada/DNS (não saiu) → não executado", async () => {
    expect(await failure(gw(async () => { throw new DOMException("t", "TimeoutError"); }).g.createPreference(INPUT))).toMatchObject({ outcome: "unknown", code: "timeout" });
    expect(await failure(gw(async () => { throw netErr("ECONNRESET"); }).g.createPreference(INPUT))).toMatchObject({ outcome: "unknown" });
    expect(await failure(gw(async () => { throw netErr("ECONNREFUSED"); }).g.createPreference(INPUT))).toMatchObject({ outcome: "not_executed", code: "not_sent_refused" });
    expect(await failure(gw(async () => { throw netErr("ENOTFOUND"); }).g.createPreference(INPUT))).toMatchObject({ outcome: "not_executed", code: "not_sent_dns" });
  });
  it("2xx sem preferência identificável → desconhecido (pode ter criado)", async () => {
    expect(await failure(gw(async () => json(201, { foo: 1 })).g.createPreference(INPUT))).toMatchObject({ outcome: "unknown", code: "invalid_response" });
    expect(await failure(gw(async () => json(201, "não json")).g.createPreference(INPUT))).toMatchObject({ outcome: "unknown" });
  });
  it("sem credencial → não executado (nada enviado); referência fora do formato → não executado", async () => {
    const f = (async () => { throw new Error("não deveria chamar"); }) as unknown as typeof fetch;
    expect(await failure(new MercadoPagoCheckoutPro(undefined, f).createPreference(INPUT))).toMatchObject({ outcome: "not_executed", code: "not_configured" });
    expect(await failure(gw(async () => json(201, PREF)).g.createPreference({ ...INPUT, externalReference: "x y" }))).toMatchObject({ outcome: "not_executed" });
  });
});

describe("cobrança: consulta por id e parsing", () => {
  it("campos operacionais; nenhum dado de pagador/cartão em raw; merchant order só do tipo mercadopago", () => {
    const c = parseCharge({ id: 987, status: "approved", status_detail: "accredited", transaction_amount: 123.45, currency_id: "BRL", collector_id: 123456, live_mode: false,
      external_reference: REF, order: { id: 555, type: "mercadopago" }, payment_type_id: "credit_card", payment_method_id: "visa", installments: 6,
      ...({ payer: { email: "x@y", identification: { number: "123" } }, card: { first_six_digits: "411111", last_four_digits: "1111", cardholder: { name: "FULANO" } } } as object) });
    expect(c).toMatchObject({ externalId: "987", amountCents: 12_345, collectorId: "123456", liveMode: false, merchantOrderId: "555", installments: 6, paymentTypeId: "credit_card" });
    expect(JSON.stringify(c)).not.toMatch(/payer|"card"|cardholder|FULANO|411111|1111|x@y|identification/);
    expect(parseCharge({ id: 1, order: { id: 9, type: "mercadolibre" } })!.merchantOrderId).toBeNull();
  });
  it("valor com fração de centavo não 'arredonda para bater' (vira null → cobrança retida)", () => {
    expect(toCents(10.005)).toBeNull(); expect(toCents(10.05)).toBe(1005); expect(toCents(-1)).toBeNull(); expect(toCents("10")).toBeNull();
  });
  it("GET /v1/payments/{id}: id fora do formato não sai; id diferente na resposta = inválido", async () => {
    const { g, calls } = gw(async () => json(200, { id: 2 }));
    expect(await failure(g.getCharge("1/../x"))).toMatchObject({ outcome: "not_executed" });
    expect(await failure(g.getCharge("1"))).toMatchObject({ outcome: "unknown", code: "invalid_response" });
    expect(calls.map((c) => c.url)).toEqual(["https://api.mercadopago.com/v1/payments/1"]);
  });
});

describe("buscas paginadas", () => {
  const page = (ids: number[], total: number, ref = REF) => json(200, { results: ids.map((id) => ({ id, external_reference: ref })), paging: { total } });
  it("pagamentos por referência: percorre as páginas, filtra referência exata, completo", async () => {
    const size = checkoutProConfig.search.pageSize;
    const first = Array.from({ length: size }, (_, i) => i + 1);
    const { g, calls } = gw(async (url) => (url.includes("offset=0") ? page(first, size + 2) : json(200, { results: [{ id: 900, external_reference: REF }, { id: 901, external_reference: "OUTRA" }], paging: { total: size + 2 } })));
    const r = await g.searchChargeIdsByReference(REF);
    expect(r.complete).toBe(true);
    expect(r.items).toHaveLength(size + 1);
    expect(r.items).not.toContain("901");
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain("external_reference=" + REF);
  });
  it("item ilegível → lista incompleta (inconclusiva); teto de páginas → complete=false", async () => {
    expect(await failure(gw(async () => json(200, { results: [{ id: "abc" }], paging: { total: 1 } })).g.searchChargeIdsByReference(REF))).toMatchObject({ code: "incomplete_list" });
    const size = checkoutProConfig.search.pageSize;
    const { g, calls } = gw(async () => page(Array.from({ length: size }, (_, i) => i + 1), 10_000_000));
    expect((await g.searchChargeIdsByReference(REF)).complete).toBe(false);
    expect(calls).toHaveLength(checkoutProConfig.search.maxPages);
  });
  it("merchant orders da preferência: filtra a preferência exata; pagamento com id ilegível = incompleta", async () => {
    const { g } = gw(async () => json(200, { elements: [{ id: 5, preference_id: PREF.id, external_reference: REF, collector: { id: 123456 }, is_test: true, payments: [{ id: 7 }] },
      { id: 6, preference_id: "outra", payments: [] }], total: 2 }));
    expect((await g.searchMerchantOrdersByPreference(PREF.id)).items).toEqual([{ id: "5", preferenceId: PREF.id, externalReference: REF, collectorId: "123456", siteId: null, isTest: true, paymentIds: ["7"] }]);
    expect(await failure(gw(async () => json(200, { elements: [{ id: 5, preference_id: PREF.id, payments: [{ id: null }] }], total: 1 })).g.searchMerchantOrdersByPreference(PREF.id))).toMatchObject({ code: "incomplete_list" });
  });
  it("preferências por referência: live_mode da BUSCA vem preenchido; muitas páginas = inconclusiva", async () => {
    const { g } = gw(async () => json(200, { elements: [{ ...PREF, live_mode: true }], total: 1 }));
    expect((await g.findPreferencesByReference(REF))[0]).toMatchObject({ preferenceId: PREF.id, liveMode: true });
    const size = checkoutProConfig.search.pageSize;
    expect(await failure(gw(async () => json(200, { elements: Array.from({ length: size }, () => PREF), total: 1_000_000 })).g.findPreferencesByReference(REF))).toMatchObject({ code: "too_many_results" });
  });
  it("conta (/users/me): id e site; resposta sem id = inválida", async () => {
    expect(await gw(async () => json(200, { id: 123456, site_id: "MLB", email: "x@y" })).g.getAccount()).toEqual({ accountId: "123456", siteId: "MLB" });
    expect(await failure(gw(async () => json(200, {})).g.getAccount())).toMatchObject({ outcome: "unknown" });
  });
});

describe("link de pagamento", () => {
  it.each([
    ["https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1", true],
    ["https://mercadopago.com.br/checkout", true],
    ["http://www.mercadopago.com.br/checkout", false],
    ["https://www.mercadopago.com.br.evil.com/x", false],
    ["https://user:pw@www.mercadopago.com.br/x", false],
    ["https://www.mercadopago.com.br:8443/x", false],
    ["javascript:alert(1)", false],
    [null, false],
  ])("%s → %s", (u, ok) => { expect(isAllowedCheckoutUrl(u as string | null)).toBe(ok); });
});
