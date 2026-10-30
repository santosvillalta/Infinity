/**
 * R-23 completo (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §9), escrito ANTES do código: os sinais de operação gravam no máximo uma
 * linha de auditoria por sinal e chave a cada 5 min por processo (com a contagem do meio), nunca lançam e só levam dado seguro. E os
 * pontos que os disparam: job com erro, webhook recusado/falho, Melhor Envio recusando o token, erro 5xx no Next.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const writes: { action: string; after: Record<string, unknown> }[] = [];
vi.mock("@/modules/audit/audit.service", () => ({ audit: vi.fn(async (i: { action: string; after: Record<string, unknown> }) => { writes.push({ action: i.action, after: i.after }); return "id"; }) }));
vi.mock("@/modules/payments/payments.service", () => ({ handleWebhook: vi.fn() }));

beforeEach(async () => { writes.length = 0; (await import("../ops-signals")).resetOpsSignalsForTest(); });

describe("recordOpsSignal — contra enxurrada", () => {
  it("1ª grava; dentro de 5 min só conta; depois grava com a contagem acumulada", async () => {
    const { recordOpsSignal } = await import("../ops-signals");
    const t0 = 1_000_000;
    expect(await recordOpsSignal("job_failed", { key: "poll-payments" }, { now: t0 })).toBe(true);
    for (let i = 1; i <= 4; i++) expect(await recordOpsSignal("job_failed", { key: "poll-payments" }, { now: t0 + i * 1000 })).toBe(false);
    expect(await recordOpsSignal("job_failed", { key: "poll-payments" }, { now: t0 + 5 * 60_000 })).toBe(true);
    expect(writes.map((w) => [w.action, w.after.count])).toEqual([["ops.job_failed", 1], ["ops.job_failed", 5]]);
  });
  it("chaves diferentes (outro job) gravam separado", async () => {
    const { recordOpsSignal } = await import("../ops-signals");
    await recordOpsSignal("job_failed", { key: "a" }, { now: 1 }); await recordOpsSignal("job_failed", { key: "b" }, { now: 2 });
    expect(writes.map((w) => w.after.key)).toEqual(["a", "b"]);
  });
  it("falha ao gravar nunca lança", async () => {
    const { recordOpsSignal } = await import("../ops-signals");
    const { audit } = await import("@/modules/audit/audit.service");
    vi.mocked(audit).mockRejectedValueOnce(new Error("banco fora"));
    await expect(recordOpsSignal("http_5xx", { key: "/x" }, { now: 1 })).resolves.toBe(false);
  });
  it("só dado seguro: chave curta numa linha, código HTTP número", async () => {
    const { recordOpsSignal } = await import("../ops-signals");
    await recordOpsSignal("http_5xx", { key: `/produto/[slug]\n${"x".repeat(500)}`, status: 500 }, { now: 1 });
    const k = String(writes[0]!.after.key);
    expect(k).not.toMatch(/\n/); expect(k.length).toBeLessThanOrEqual(80);
    expect(writes[0]!.after.status).toBe(500);
  });
});

describe("quem dispara", () => {
  it("backup: configuração inválida com BACKUP_TARGET escolhido → ops.backup_config_invalid; sem destino (ainda não configurado) → nada (revisão do #161, ALTA-1)", async () => {
    const { signalBackupConfigInvalid } = await import("@/modules/backup/setup");
    expect(await signalBackupConfigInvalid({})).toBe(false);
    expect(await signalBackupConfigInvalid({ BACKUP_TARGET: "  " })).toBe(false);
    expect(await signalBackupConfigInvalid({ BACKUP_TARGET: "gdrive" })).toBe(true);
    expect(writes.map((w) => w.action)).toEqual(["ops.backup_config_invalid"]);
    const { alertKindOf } = await import("@/modules/security-alerts/alert-rules");
    expect(alertKindOf("ops.backup_config_invalid", null)).toBe("ops_failure");
  }, 30_000);
  it("runner: job com erro → ops.job_failed com o nome do job", async () => {
    const { reportJobResult } = await import("@/jobs/runner");
    await reportJobResult({ name: "poll-payments" }, { status: "error", error: "Error: algo com dado", ms: 3 });
    await reportJobResult({ name: "expire-quotes" }, { status: "ok", ms: 3 });
    expect(writes.map((w) => [w.action, w.after.key])).toEqual([["ops.job_failed", "poll-payments"]]);
    expect(JSON.stringify(writes)).not.toContain("algo com dado");
  }, 30_000);   // importar o runner carrega todos os jobs
  it("Melhor Envio: 401/403 → ops.shipping_auth_failed; 500 não (provedor fora não é token vencido); o resultado continua []", async () => {
    const { MelhorEnvioProvider } = await import("@/integrations/shipping/melhorenvio/melhorenvio-provider");
    const input = { originZip: "01001000", destinationZip: "20040002", packages: [{ widthMm: 100, heightMm: 100, lengthMm: 100, weightGrams: 500, unitPriceCents: 1000, quantity: 1 }] };
    for (const status of [401, 403, 500]) {
      const p = new MelhorEnvioProvider("token-falso", false, (async () => new Response("{}", { status })) as unknown as typeof fetch, "Loja <no-reply@exemplo.com>");
      expect(await p.quote(input as never)).toEqual([]);
    }
    await vi.waitFor(() => expect(writes.map((w) => [w.action, w.after.status])).toEqual([["ops.shipping_auth_failed", 401]]));   // o 403 caiu na mesma janela de 5 min
  });
  it("webhook: 401 (assinatura) → ops.webhook_rejected; exceção → ops.webhook_error; respostas ao Mercado Pago iguais", async () => {
    const { handleWebhook } = await import("@/modules/payments/payments.service");
    vi.mocked(handleWebhook).mockResolvedValueOnce({ accepted: false, duplicated: false, processed: false, reason: "assinatura inválida", httpStatus: 401 } as never)
      .mockResolvedValueOnce({ accepted: true, duplicated: false, processed: true, httpStatus: 200 } as never)
      .mockRejectedValueOnce(new Error("banco"));
    const { POST } = await import("@/app/api/webhooks/mercadopago/route");
    const { NextRequest } = await import("next/server");
    const req = () => new NextRequest("https://loja.exemplo.com/api/webhooks/mercadopago?data.id=1&type=payment", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect((await POST(req())).status).toBe(401);
    expect((await POST(req())).status).toBe(200);
    expect((await POST(req())).status).toBe(500);
    // o sinal é gravado SEM a resposta esperar (M-1 do #163): espera a gravação acontecer
    await vi.waitFor(() => expect(writes.map((w) => w.action)).toEqual(["ops.webhook_rejected", "ops.webhook_error"]));
  });
  it("revisão do #163, M-1: com o banco TRAVADO (auditoria que nunca responde), webhook, Melhor Envio e o gancho do Next NÃO esperam o sinal", async () => {
    const { audit } = await import("@/modules/audit/audit.service");
    vi.mocked(audit).mockImplementation(() => new Promise<never>(() => undefined));   // banco fora: a gravação nunca termina
    const { handleWebhook } = await import("@/modules/payments/payments.service");
    vi.mocked(handleWebhook).mockResolvedValueOnce({ accepted: false, duplicated: false, processed: false, reason: "assinatura inválida", httpStatus: 401 } as never)
      .mockRejectedValueOnce(new Error("banco"));
    const { POST } = await import("@/app/api/webhooks/mercadopago/route");
    const { NextRequest } = await import("next/server");
    const { MelhorEnvioProvider } = await import("@/integrations/shipping/melhorenvio/melhorenvio-provider");
    const { onRequestError } = await import("@/instrumentation");
    const req = () => new NextRequest("https://loja.exemplo.com/api/webhooks/mercadopago?data.id=1&type=payment", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const within = <T,>(p: Promise<T>) => Promise.race([p, new Promise<"TRAVOU">((r) => setTimeout(() => r("TRAVOU"), 3000))]);
    expect(((await within(POST(req()))) as Response).status).toBe(401);
    expect(((await within(POST(req()))) as Response).status).toBe(500);
    const p = new MelhorEnvioProvider("token-falso", false, (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch, "Loja <no-reply@exemplo.com>");
    expect(await within(p.quote({ originZip: "01001000", destinationZip: "20040002", packages: [] } as never))).toEqual([]);
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    expect(await within(onRequestError(new Error("x"), { path: "/", method: "GET", headers: {} }, { routePath: "/", routeType: "render" }))).toBeUndefined();
    vi.unstubAllEnvs();
    vi.mocked(audit).mockImplementation(async (i: { action: string; after: Record<string, unknown> }) => { writes.push({ action: i.action, after: i.after }); return "id"; });
  }, 30_000);
  it("Next: erro de requisição → ops.http_5xx com a ROTA-PADRÃO (nunca o endereço real)", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(new Error("boom"), { path: "/produto/abajur-led?cupom=SEGREDO", method: "GET", headers: {} }, { routerKind: "App Router", routePath: "/produto/[slug]", routeType: "render", renderSource: "react-server-components", revalidateReason: undefined, renderType: "dynamic" });
    vi.unstubAllEnvs();
    await vi.waitFor(() => expect(writes.map((w) => [w.action, w.after.key])).toEqual([["ops.http_5xx", "/produto/[slug]"]]));
    expect(JSON.stringify(writes)).not.toContain("SEGREDO");
  });
});
