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
      // CP-06 (compra-teste real de 25/10/2026: HTTP 400 na criação com a lista longa) — de volta a só boleto; débito, pré-pago e
      // saldo que o MP mostrar continuam RETIDOS na conferência (held_method, K8), nunca pagam o pedido
      payment_methods: { excluded_payment_types: [{ id: "ticket" }], installments: checkoutProConfig.maxInstallments },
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
  it("CP-06: a preferência NÃO pede para excluir débito, pré-pago nem saldo (a lista longa deu 400 no MP real)", () => {
    const ids = preferenceBody(INPUT).payment_methods.excluded_payment_types.map((x) => x.id);
    expect(ids).toEqual(["ticket"]);
  });
  it("HTTP 400 na criação: grava o código e a mensagem do MP LIMPOS (sem e-mail, documento, número longo nem token) e continua DESCONHECIDO", async () => {
    // montado por concatenação: o arquivo não pode conter o padrão literal de credencial (scripts/ops/export.sh aborta)
    const tokenFalso = "APP_USR-" + "1234567890123456";
    const corpo = { message: "Invalid payment_methods.excluded_payment_types for payer a@b.c doc 12345678909 token " + tokenFalso + "-abc\n\u0007fim",
      error: "bad_request", status: 400,
      cause: [{ code: 4037, description: "excluded_payment_types: account_money is not allowed (cpf 123.456.789-09)" }, { code: "x y z!", description: "inválido" }] };
    const { g, calls } = gw(async () => json(400, corpo));
    const e = await failure(g.createPreference(INPUT));
    expect(e).toMatchObject({ outcome: "unknown", code: "http_400", httpStatus: 400 });
    expect(calls).toHaveLength(1);
    expect(e.detail).toEqual({
      error: "bad_request",
      message: "Invalid payment_methods.excluded_payment_types for payer <email> doc <número> token <token> fim",
      causes: [{ code: "4037", description: "excluded_payment_types: account_money is not allowed (cpf <número>)" }, { code: null, description: "inválido" }],
    });
    const tudo = JSON.stringify(e.detail);
    for (const s of ["a@b.c", "12345678909", "123.456.789-09", tokenFalso, "APP_USR-teste"]) expect(tudo).not.toContain(s);
  });
  it("HTTP 400 com corpo ilegível, vazio, enorme ou fora do formato → detalhe nulo ou cortado; nunca o corpo cru", async () => {
    for (const body of ["<html>erro</html>", "", "null", "[1,2]", "\"texto\""]) {
      const e = await failure(gw(async () => json(400, body)).g.createPreference(INPUT));
      expect(e).toMatchObject({ outcome: "unknown", code: "http_400" });
      expect(e.detail, `corpo ${JSON.stringify(body)}`).toBeNull();
    }
    const fora = await failure(gw(async () => json(400, { message: 123, error: "não é código!", cause: "x" })).g.createPreference(INPUT));
    expect(fora.detail).toEqual({ error: null, message: null, causes: [] });
    const grande = await failure(gw(async () => json(400, { message: "x".repeat(5000), error: "bad_request", cause: Array.from({ length: 50 }, (_, i) => ({ code: i, description: "d".repeat(500) })) })).g.createPreference(INPUT));
    expect(grande.detail!.message!.length).toBeLessThanOrEqual(200);
    expect(grande.detail!.causes).toHaveLength(5);
    for (const c of grande.detail!.causes) expect(c.description!.length).toBeLessThanOrEqual(120);
  });
  it("V-52: mensagem LONGA sem espaço (pior caso dos filtros) é tratada em tempo curto; corpo acima do teto não é interpretado", async () => {
    // ~55 KB (abaixo do teto de 64 KB) sem espaço nem @: antes do corte, o filtro de e-mail custava segundos (event loop parado)
    const longa = { message: "a".repeat(30_000), error: "bad_request", cause: Array.from({ length: 5 }, () => ({ code: "1", description: "b".repeat(5_000) })) };
    expect(JSON.stringify(longa).length).toBeLessThan(64 * 1024);
    let t = performance.now();
    const e = await failure(gw(async () => json(400, longa)).g.createPreference(INPUT));
    expect(performance.now() - t).toBeLessThan(500);
    expect(e.detail!.message!.length).toBeLessThanOrEqual(200);
    t = performance.now();
    const enorme = await failure(gw(async () => json(400, { message: "x".repeat(1_000_000) })).g.createPreference(INPUT));
    expect(performance.now() - t).toBeLessThan(500);
    expect(enorme).toMatchObject({ outcome: "unknown", code: "http_400" });
    expect(enorme.detail).toBeNull();                                            // acima de 64 KB: não interpreta
  });
  it("limpeza: telefone/CPF/cartão com espaço ou parênteses, Bearer, access_token, token minúsculo, query de URL, zero-width e bidi", async () => {
    const msg = "tel (11) 98765 4321 cpf 123 456 789 09 cartão 4111 1111 1111 1111 Bearer abc.DEF-123 access_token=xyz&ok=1 "
      + "app_usr-aaaa-bbbb TEST_123456 https://x.exemplo/cb?token=seg&id=9 1\u200b2\u200b3\u200b4\u200b5\u200b6 \u202efim";
    const e = await failure(gw(async () => json(400, { message: msg, error: "bad_request" })).g.createPreference(INPUT));
    const m = e.detail!.message!;
    for (const s of ["98765", "4321", "456", "1111", "abc.DEF", "xyz", "aaaa", "123456", "seg", "\u200b", "\u202e"]) expect(m, s).not.toContain(s);
    expect(m).toContain("https://x.exemplo/cb?<…>");
  });
  it("revisão do #142: controle ANTES dos filtros, número também em error/code, bidi isolado, tokens fora do padrão, URL com usuário:senha", async () => {
    const C = String.fromCharCode(1);                                            // caractere de controle (U+0001)
    const msg = [`cpf 123${C}456${C}789${C}09`, `Bearer${C}SEGREDO1`, "client_secret=SEGREDO2", "api_key=SEGREDO3", "refresh_token=SEGREDO4",
      "token: SEGREDO5", "\"token\":\"SEGREDO6\"", "http://usuario:SEGREDO7@localhost/x",
      `a${String.fromCharCode(0x2066)}b${String.fromCharCode(0x2069)}c${String.fromCharCode(0x061c)}d`].join(" | ");
    const e = await failure(gw(async () => json(400, { message: msg, error: "12345678909", cause: [{ code: "123.456.789-09", description: "x" }, { code: 4037, description: "ok" }] })).g.createPreference(INPUT));
    const m = e.detail!.message!;
    for (const s of ["456", "789", "SEGREDO1", "SEGREDO2", "SEGREDO3", "SEGREDO4", "SEGREDO5", "SEGREDO6", "SEGREDO7"]) expect(m, s).not.toContain(s);
    expect(m).not.toMatch(/[\u2066-\u2069\u061c]/);
    expect(m).toContain("abcd");
    expect(e.detail!.error).toBeNull();                                          // "código" que é número longo não passa
    expect(e.detail!.causes.map((c) => c.code)).toEqual([null, "4037"]);        // códigos reais curtos continuam
  });
  it("emoji na borda do corte e surrogate solto no JSON → texto válido (sem metade de caractere, que o banco recusaria)", async () => {
    const borda = { message: "a".repeat(199) + "😀😀", error: "bad_request", cause: [{ code: "1", description: "\ud83d sozinho" }] };
    const e = await failure(gw(async () => json(400, borda)).g.createPreference(INPUT));   // o JSON leva "\ud83d" escapado; o parse o devolve solto
    const textos = [e.detail!.message!, e.detail!.causes[0].description!];
    for (const t of textos) expect(t, JSON.stringify(t)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
    expect(Array.from(e.detail!.message!).length).toBeLessThanOrEqual(200);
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
