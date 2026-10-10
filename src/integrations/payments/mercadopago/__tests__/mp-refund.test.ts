/**
 * 26C.3 (R-03/R-12) — adapter REAL do Mercado Pago com `fetch` falso: timeout explícito, classificação de falhas e consulta
 * de estornos. Regra: erro de transporte NÃO prova que nada aconteceu — só recusa avaliada ou requisição não enviada é
 * "não executado"; o resto é "desconhecido".
 */
import { describe, expect, it } from "vitest";
import { classifyHttpFailure, classifyTransportError, MercadoPagoGateway, parseRefund, safeRefundRaw } from "../mercadopago-gateway";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";

const PAY = "1234567890";
type Handler = (url: string, init: RequestInit) => Promise<Response>;
function gw(handler: Handler, timeoutMs = 2_000) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return handler(url, init); }) as unknown as typeof fetch;
  return { g: new MercadoPagoGateway("APP_USR-teste", "segredo", f, timeoutMs), calls };
}
const json = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const netErr = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });
async function failure(p: Promise<unknown>) { try { await p; } catch (e) { return e as GatewayCallError; } throw new Error("esperava falha"); }

describe("classificação de falha HTTP", () => {
  it.each([400, 401, 403, 404, 422])("%i → não executado (o gateway avaliou e recusou)", (s) => {
    expect(classifyHttpFailure(s)).toMatchObject({ outcome: "not_executed", code: `http_${s}` });
  });
  it.each([408, 409, 418, 425, 429, 500, 502, 503, 504])("%i → DESCONHECIDO (pode ter executado)", (s) => {
    expect(classifyHttpFailure(s)).toMatchObject({ outcome: "unknown", code: `http_${s}` });
  });
});

describe("classificação de erro de transporte", () => {
  it("timeout (AbortSignal.timeout) → desconhecido", () => {
    expect(classifyTransportError(new DOMException("tempo esgotado", "TimeoutError"))).toMatchObject({ outcome: "unknown", code: "timeout" });
  });
  it.each([["ECONNRESET", "connection_reset"], ["EPIPE", "connection_reset"], ["UND_ERR_SOCKET", "connection_reset"], ["UND_ERR_HEADERS_TIMEOUT", "timeout"], ["ETIMEDOUT", "timeout"]])(
    "%s depois de conectar → desconhecido (%s)", (code, norm) => { expect(classifyTransportError(netErr(code))).toMatchObject({ outcome: "unknown", code: norm }); });
  it.each([["ENOTFOUND", "not_sent_dns"], ["EAI_AGAIN", "not_sent_dns"], ["ECONNREFUSED", "not_sent_refused"], ["UND_ERR_CONNECT_TIMEOUT", "not_sent_connect_timeout"], ["CERT_HAS_EXPIRED", "not_sent_tls"]])(
    "%s (requisição não saiu) → não executado (%s)", (code, norm) => { expect(classifyTransportError(netErr(code))).toMatchObject({ outcome: "not_executed", code: norm }); });
  it("erro de rede sem código conhecido → desconhecido (nunca 'falhou')", () => {
    expect(classifyTransportError(new Error("socket hang up"))).toMatchObject({ outcome: "unknown", code: "network_error" });
  });
});

describe("POST /v1/payments/{id}/refunds", () => {
  it("sucesso: id do ESTORNO, situação, valor; X-Idempotency-Key = chave do ledger; timeout explícito na chamada", async () => {
    const { g, calls } = gw(async () => json(201, { id: 555001, payment_id: Number(PAY), amount: 40, status: "approved", date_created: "2026-09-29T10:00:00.000-03:00", payer: { email: "x@y" } }));
    const r = await g.refund(PAY, 4000, "refund-abc");
    expect(r).toMatchObject({ providerRefundId: "555001", providerStatus: "approved", refundedCents: 4000 });
    expect(r.raw).toEqual({ id: 555001, payment_id: Number(PAY), amount: 40, status: "approved", date_created: "2026-09-29T10:00:00.000-03:00" });   // allowlist: sem pagador
    expect((calls[0].init.headers as Record<string, string>)["X-Idempotency-Key"]).toBe("refund-abc");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(calls[0].url).toBe(`https://api.mercadopago.com/v1/payments/${PAY}/refunds`);
  });
  it("in_process → aceito, ainda sem conclusão", async () => {
    const { g } = gw(async () => json(201, { id: 555002, amount: 10, status: "in_process" }));
    expect(await g.refund(PAY, 1000, "k")).toMatchObject({ providerStatus: "in_process", providerRefundId: "555002" });
  });
  it("timeout REAL (gateway não responde) → desconhecido; a chamada não fica pendurada", async () => {
    const { g } = gw((_u, init) => new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason))), 60);
    const t0 = Date.now();
    expect(await failure(g.refund(PAY, 4000, "k"))).toMatchObject({ outcome: "unknown", code: "timeout" });
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
  it("conexão caída depois do envio → desconhecido", async () => {
    const { g } = gw(async () => { throw netErr("ECONNRESET"); });
    expect(await failure(g.refund(PAY, 4000, "k"))).toMatchObject({ outcome: "unknown", code: "connection_reset" });
  });
  it.each([500, 502, 503, 504, 429])("HTTP %i → desconhecido", async (s) => {
    const { g } = gw(async () => json(s, { message: "erro" }));
    expect(await failure(g.refund(PAY, 4000, "k"))).toMatchObject({ outcome: "unknown", code: `http_${s}` });
  });
  // R-38: no POST de estorno, nenhum status HTTP prova "não executado" (sem documentação integral) → desconhecido
  // R-38 (item 10): falha ao LER o corpo de uma resposta de erro — a requisição chegou; nada prova a não execução
  it.each([400, 401, 403, 404, 422, 500])("HTTP %i no POST de estorno com falha na LEITURA do corpo → DESCONHECIDO", async (st) => {
    const broken = new Response(new ReadableStream({ start(c) { c.error(Object.assign(new Error("reset"), { code: "ECONNRESET" })); } }), { status: st });
    const { g } = gw(async () => broken);
    expect(await failure(g.refund(PAY, 4000, "k"))).toMatchObject({ outcome: "unknown" });
  });
  it("HTTP 400 no POST de estorno → DESCONHECIDO (não prova não execução); corpo do gateway NÃO vai para o erro", async () => {
    const { g } = gw(async () => json(400, { message: "dados do pagador: 123.456.789-00", cause: [{ code: 2 }] }));
    const e = await failure(g.refund(PAY, 4000, "k"));
    expect(e).toMatchObject({ outcome: "unknown", code: "http_400" });
    expect(e.message).not.toMatch(/123\.456|pagador/);
  });
  it("2xx com JSON inválido, sem id ou sem valor → desconhecido (o pedido chegou)", async () => {
    for (const body of ["{isto não é json", { status: "approved", amount: 40 }, { id: 555003, status: "approved" }, ""]) {
      const { g } = gw(async () => json(201, body));
      expect(await failure(g.refund(PAY, 4000, "k")), JSON.stringify(body)).toMatchObject({ outcome: "unknown" });
    }
  });
  it("id de pagamento inválido nunca chega à URL", async () => {
    const { g, calls } = gw(async () => json(201, {}));
    expect(await failure(g.refund("../../x", 100, "k"))).toMatchObject({ outcome: "not_executed", code: "invalid_payment_id" });
    expect(calls).toHaveLength(0);
  });
});

describe("GET /v1/payments/{id}/refunds (conciliação)", () => {
  it("lista estornos com id, valor, situação e data", async () => {
    const { g, calls } = gw(async () => json(200, [
      { id: 1, amount: 40, status: "approved", date_created: "2026-09-29T13:00:00Z" }, { id: 2, amount: 5.5, status: "in_process" }, { id: 4, amount: 1, status: "algo_novo" }]));
    const list = await g.listRefunds(PAY);
    expect(calls[0].init.method).toBe("GET");
    expect(list).toEqual([
      { providerRefundId: "1", amountCents: 4000, status: "approved", createdAt: new Date("2026-09-29T13:00:00Z") },
      { providerRefundId: "2", amountCents: 550, status: "in_process", createdAt: null },
      { providerRefundId: "4", amountCents: 100, status: "unrecognized", createdAt: null },
    ]);
  });
  // R-38: antes, itens inválidos eram DESCARTADOS e a lista parcial era tratada como completa (teto calculado a menos)
  it.each([
    ["sem amount", { id: 3 }], ["amount zero", { id: 5, amount: 0, status: "approved" }], ["id inválido", { id: "x", amount: 1 }], ["item nulo", null],
  ])("item ilegível (%s) ⇒ lista INCOMPLETA ⇒ desconhecido (nada é concluído com ela)", async (_n, bad) => {
    const { g } = gw(async () => json(200, [{ id: 1, amount: 40, status: "approved" }, bad]));
    expect(await failure(g.listRefunds(PAY))).toMatchObject({ outcome: "unknown", code: "incomplete_list" });
  });
  it("resposta que não é lista / 5xx → erro classificado (a conciliação não conclui nada)", async () => {
    expect(await failure(gw(async () => json(200, { results: [] })).g.listRefunds(PAY))).toMatchObject({ outcome: "unknown", code: "invalid_response" });
    expect(await failure(gw(async () => json(503, {})).g.listRefunds(PAY))).toMatchObject({ code: "http_503" });
  });
  it("parseRefund / safeRefundRaw: só o necessário", () => {
    expect(parseRefund({ id: 9, amount: 0, status: "approved" })).toBeNull();
    expect(safeRefundRaw({ id: 9, amount: 1, status: "approved", source: { name: "Fulano" }, metadata: { x: 1 } })).toEqual({ id: 9, amount: 1, status: "approved" });
  });
});
