/** R-241 B-1: o Resend recebe a chave de idempotência no cabeçalho `Idempotency-Key`; sem chave, nenhum cabeçalho extra. */
import { describe, expect, it } from "vitest";
import { ResendEmailSender } from "../resend/resend-sender";
import { deliveryIdempotencyKey } from "@/modules/notifications/deliveries.service";

const call = async (idempotencyKey?: string) => {
  let seen: { headers: Record<string, string>; body: Record<string, unknown> } | null = null;
  const fetchImpl = (async (_url: string, init: { headers: Record<string, string>; body: string }) => {
    seen = { headers: init.headers, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ id: "x1" }) };
  }) as unknown as typeof fetch;
  await new ResendEmailSender("re_chave_de_teste", "Loja <loja@exemplo.com>", fetchImpl).send({ to: "ana@exemplo.com", subject: "S", html: "<p>h</p>", text: "t", ...(idempotencyKey ? { idempotencyKey } : {}) });
  return seen!;
};

describe("Resend — Idempotency-Key", () => {
  it("com chave: vai no cabeçalho e NÃO no corpo", async () => {
    const r = await call("evento:abc");
    expect(r.headers["Idempotency-Key"]).toBe("evento:abc");
    expect(JSON.stringify(r.body)).not.toContain("evento:abc");
    expect(r.body).not.toHaveProperty("idempotencyKey");
  });
  it("sem chave: nenhum cabeçalho de idempotência", async () => {
    expect((await call()).headers).not.toHaveProperty("Idempotency-Key");
  });
});

describe("Resend — limite de tempo (r294)", () => {
  it("provedor que aceita a conexão e não responde: a chamada é abortada dentro do limite (o sinal é passado ao fetch)", async () => {
    const fetchImpl = ((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("abortado"))))) as unknown as typeof fetch;
    const t = Date.now();
    await expect(new ResendEmailSender("re_chave_de_teste", "Loja <loja@exemplo.com>", fetchImpl, 300).send({ to: "ana@exemplo.com", subject: "S", html: "<p>h</p>", text: "t" })).rejects.toThrow();
    expect(Date.now() - t).toBeLessThan(3_000);
  });
});

describe("deliveryIdempotencyKey", () => {
  const m = { to: "ana@exemplo.com", subject: "Assunto", text: "Corpo" };
  it("mesmo aviso e mesmo conteúdo → mesma chave; conteúdo ou destinatário diferente → chave diferente", () => {
    expect(deliveryIdempotencyKey("order.paid:1", m)).toBe(deliveryIdempotencyKey("order.paid:1", { ...m }));
    expect(deliveryIdempotencyKey("order.paid:1", m)).not.toBe(deliveryIdempotencyKey("order.paid:1", { ...m, text: "Outro" }));
    expect(deliveryIdempotencyKey("order.paid:1", m)).not.toBe(deliveryIdempotencyKey("order.paid:1", { ...m, to: "bia@exemplo.com" }));
    expect(deliveryIdempotencyKey("order.paid:1", m)).not.toBe(deliveryIdempotencyKey("order.paid:2", m));
  });
  it("r288 B3: HTML e cabeçalhos também entram na chave (e a ordem dos cabeçalhos não)", () => {
    const base = { ...m, html: "<p>a</p>", headers: { "A-Um": "1", "B-Dois": "2" } };
    const k = deliveryIdempotencyKey("order.paid:1", base);
    expect(deliveryIdempotencyKey("order.paid:1", { ...base, html: "<p>b</p>" })).not.toBe(k);
    expect(deliveryIdempotencyKey("order.paid:1", { ...base, headers: { "A-Um": "1", "B-Dois": "3" } })).not.toBe(k);
    expect(deliveryIdempotencyKey("order.paid:1", { ...base, headers: { "B-Dois": "2", "A-Um": "1" } })).toBe(k);
  });
  it("não revela o destinatário, cabe em 256 caracteres mesmo com event_key longa e usa só caracteres simples", () => {
    const k = deliveryIdempotencyKey("x".repeat(500), m);
    expect(k.length).toBeLessThanOrEqual(256);
    expect(k).not.toContain("ana@exemplo.com");
    expect(k).toMatch(/^[\w.:\-]+$/);
  });
});
