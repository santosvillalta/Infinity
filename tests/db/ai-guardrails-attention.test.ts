/**
 * Etapa 23D.3C (parcial) — guardrails de custo da IA, circuit breaker, saneamento da saída,
 * "ignorado + nova evidência" e validação do job observe-attention.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { AI_GUARDRAILS } from "@config/ai";
import { TRACKING } from "@config/attention";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { adjustStock } from "@/modules/inventory/inventory.service";
import { getInsights } from "@/modules/insights/engine.service";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { AiProviderError, type AiInsightProvider, type AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { generateInterpretation, getStoredInterpretations, resetAiLimiterForTests, aiUsageToday } from "@/modules/ai/ai-insights.service";
import { breakerAllows, breakerFailure, breakerSuccess, breakerStatus, resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import { sanitizeAiText, validateInterpretation, readStoredInterpretation } from "@/modules/ai/interpretation";
import { getAttentionItems, observeAttention } from "@/modules/attention/attention.service";
import { changeAttentionState, syncDetections, getHistory, resetAttentionLimiterForTests } from "@/modules/attention/tracking.service";
import { JOBS, runWithLock } from "@/jobs/runner";

let admin: SessionUser;
const P7 = { periodo: "7d" };
const DIA = 86_400_000;
let P = ""; let Q = ""; let Z = "";

type Mode = "valid" | "http" | "link" | "leak" | "hang";
class Fake implements AiInsightProvider {
  id = "fake"; model = "fake-1"; calls = 0; mode: Mode = "valid"; lastTimeoutMs = 0;
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest) {
    this.calls++; this.lastTimeoutMs = req.timeoutMs;
    if (this.mode === "hang") return new Promise(() => undefined);          // provedor que nunca responde (e ignora o limite)
    if (this.mode === "http") throw new AiProviderError("http", "h");
    const ev = (req.context as { insight: { evidencias: { rotulo: string; valor: string }[] } }).insight.evidencias[0];
    const base = { summary: `${ev.rotulo}: ${ev.valor}.`, evidence: [], interpretation: "Há associação entre interesse e baixa compra; os dados não bastam para apontar causa.",
      confidence: "media", confidence_reason: "Amostra moderada.", recommended_actions: [{ category: "revisar_pagina", text: "Revisar fotos e descrição." }], caveats: [] };
    if (this.mode === "link") return { ...base, recommended_actions: [{ category: "revisar_pagina", text: "Veja https://site-malicioso.example/x e javascript:alert(1)\u202Etxt.exe" }] };
    if (this.mode === "leak") return { ...base, caveats: ["Conforme <dados_da_loja> e as Regras obrigatórias..."] };
    return base;
  }
}
const fake = new Fake();

async function funil(productId: string, c: { view: number; cart?: number; checkout?: number; payment?: number; purchase?: number }) {
  const at = new Date(Date.now() - 3_600_000);
  const types = [["product_view", c.view], ["add_to_cart", c.cart ?? 0], ["checkout_started", c.checkout ?? 0], ["payment_started", c.payment ?? 0], ["purchase_completed", c.purchase ?? 0]] as const;
  const sessions = Array.from({ length: c.view }, () => randomUUID());
  await db.analyticsEvent.createMany({ data: types.flatMap(([type, n]) => sessions.slice(0, n).map((s) => ({ eventId: randomUUID(), type, origin: type === "product_view" || type === "checkout_started" ? "browser" : "server", sessionId: s, productId, occurredAt: at }))) });
}
async function publish(sku: string, price: number) {
  const p = await db.product.findUniqueOrThrow({ where: { sku } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  for (const o of await db.productOffer.findMany({ where: { productId: p.id } })) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: price * o.packQty });
  await addImage(admin, p.id, { url: `/u/${sku}.jpg` });
  await updateProduct(admin, p.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await adjustStock(admin, { productId: p.id, kind: "entrada", quantity: 1000, reason: "teste" });
  await setProductStatus(admin, p.id, "active");
  return p.id;
}
const insightP = async () => (await getInsights(admin, P7)).insights.find((i) => i.type === "interesse_sem_conversao" && i.product?.id === P)!.id;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id))!;
  P = await publish("PIX-P39-OUT", 50); Q = await publish("PCB-P39", 35000); Z = await publish("PIX-P29", 30);
  await funil(Q, { view: 60, cart: 30, checkout: 25, payment: 20, purchase: 15 });
  await funil(P, { view: 80, cart: 40, checkout: 10, payment: 8, purchase: 1 });
  const antigo = new Date(Date.now() - 70 * DIA);
  await db.product.update({ where: { id: Z }, data: { createdAt: antigo } });
  await db.auditLog.updateMany({ where: { entityId: Z, action: "product.status.changed" }, data: { createdAt: antigo } });
  setAiProviderForTests(fake);
});
beforeEach(() => { fake.mode = "valid"; resetBreakerForTests(); resetAiLimiterForTests(admin.id); });
afterAll(async () => { setAiProviderForTests(undefined); await truncateAll(); await db.$disconnect(); });

describe("23D.3C — guardrails de custo", () => {
  it("orçamento diário por usuário: conta tentativas (sucesso e falha), reaproveitar não conta, e bloqueia sem chamar o provedor", async () => {
    const limite = AI_GUARDRAILS.maxCallsPerUserPerDay;
    AI_GUARDRAILS.maxCallsPerUserPerDay = 3;
    try {
      const id = await insightP();
      await generateInterpretation(admin, { insightId: id }, P7);                          // 1 (sucesso)
      await generateInterpretation(admin, { insightId: id }, P7);                          // cache: não conta
      fake.mode = "http"; await generateInterpretation(admin, { insightId: id, regenerate: true }, P7);   // 2 (falha)
      fake.mode = "valid"; await generateInterpretation(admin, { insightId: id, regenerate: true }, P7);  // 3
      expect((await aiUsageToday(admin.id)).mine).toBe(3);
      const antes = fake.calls;
      const r = await generateInterpretation(admin, { insightId: id, regenerate: true }, P7);
      expect(r).toMatchObject({ status: "unavailable", message: expect.stringMatching(/limite diário/i) });
      expect(fake.calls).toBe(antes);                                                       // nenhuma chamada paga
      expect(await generateInterpretation(admin, { insightId: id }, P7)).toMatchObject({ status: "ready", cached: true });  // cache continua servindo
      expect(await db.auditLog.count({ where: { action: "ai.interpretation.failed" } })).toBe(1);
    } finally { AI_GUARDRAILS.maxCallsPerUserPerDay = limite; }
  });

  it("orçamento diário da loja (todos os usuários)", async () => {
    const limite = AI_GUARDRAILS.maxCallsPerDay;
    AI_GUARDRAILS.maxCallsPerDay = (await aiUsageToday(admin.id)).total;
    try {
      const antes = fake.calls;
      expect(await generateInterpretation(admin, { insightId: await insightP(), regenerate: true }, P7)).toMatchObject({ status: "unavailable", message: expect.stringMatching(/da loja/) });
      expect(fake.calls).toBe(antes);
    } finally { AI_GUARDRAILS.maxCallsPerDay = limite; }
  });
});

describe("23D.3C — limite mensal e timeout", () => {
  it("limite mensal da loja atingido: bloqueia sem chamar o provedor; cache continua servindo e não conta", async () => {
    const id = await insightP();
    await generateInterpretation(admin, { insightId: id }, P7);                            // garante algo em cache
    const uso = await aiUsageToday(admin.id);
    const limite = AI_GUARDRAILS.maxCallsPerMonth;
    AI_GUARDRAILS.maxCallsPerMonth = uso.month;
    try {
      const antes = fake.calls;
      expect(await generateInterpretation(admin, { insightId: id, regenerate: true }, P7)).toMatchObject({ status: "unavailable", message: expect.stringMatching(/Limite mensal/) });
      expect(fake.calls).toBe(antes);
      expect(await generateInterpretation(admin, { insightId: id }, P7)).toMatchObject({ status: "ready", cached: true });
      expect((await aiUsageToday(admin.id)).month).toBe(uso.month);                        // cache não virou chamada
    } finally { AI_GUARDRAILS.maxCallsPerMonth = limite; }
  });

  it("timeout configurável: o limite chega ao provedor e o serviço corta mesmo se ele não responder; fallback seguro", async () => {
    const limite = AI_GUARDRAILS.providerTimeoutMs; const porUsuario = AI_GUARDRAILS.maxCallsPerUserPerDay;
    AI_GUARDRAILS.providerTimeoutMs = 1_000; AI_GUARDRAILS.maxCallsPerUserPerDay = 1000;
    try {
      const id = await insightP();
      const guardadas = await db.aiInterpretation.count();
      fake.mode = "hang";
      const inicio = Date.now();
      const r = await generateInterpretation(admin, { insightId: id, regenerate: true }, P7);
      expect(Date.now() - inicio).toBeLessThan(5_000);
      expect(r).toMatchObject({ status: "error", message: expect.stringMatching(/demorou demais/) });
      expect(fake.lastTimeoutMs).toBe(1_000);
      expect(await db.aiInterpretation.count()).toBe(guardadas);                            // nada gravado
      const falha = await db.auditLog.findFirstOrThrow({ where: { action: "ai.interpretation.failed" }, orderBy: { createdAt: "desc" } });
      expect(falha.after).toMatchObject({ reason: "timeout" });
      expect((await getInsights(admin, P7)).insights.length).toBeGreaterThan(0);           // motor determinístico intacto
      AI_GUARDRAILS.providerTimeoutMs = 999_999;                                            // valor absurdo na config é limitado
      const { aiTimeoutMs } = await import("@/modules/ai/ai-insights.service");
      expect(aiTimeoutMs()).toBe(60_000);
    } finally { AI_GUARDRAILS.providerTimeoutMs = limite; AI_GUARDRAILS.maxCallsPerUserPerDay = porUsuario; }
  }, 15_000);
});

describe("23D.3C — circuit breaker", () => {
  it("abre após falhas seguidas, pausa sem chamar o provedor; resposta inválida não conta como falha do provedor", async () => {
    const limite = AI_GUARDRAILS.maxCallsPerUserPerDay; AI_GUARDRAILS.maxCallsPerUserPerDay = 1000;
    try {
      const id = await insightP();
      fake.mode = "leak";                                                                   // provedor no ar, resposta recusada
      for (let k = 0; k < 3; k++) await generateInterpretation(admin, { insightId: id, regenerate: true }, P7);
      expect(breakerStatus()).toBe("closed");
      fake.mode = "http";
      for (let k = 0; k < AI_GUARDRAILS.breakerFailureThreshold; k++) expect((await generateInterpretation(admin, { insightId: id, regenerate: true }, P7)).status).toBe("error");
      expect(breakerStatus()).toBe("open");
      const antes = fake.calls;
      expect(await generateInterpretation(admin, { insightId: id, regenerate: true }, P7)).toMatchObject({ status: "unavailable", message: expect.stringMatching(/pausada/) });
      expect(fake.calls).toBe(antes);
      expect((await getInsights(admin, P7)).insights.length).toBeGreaterThan(0);           // motor segue funcionando
    } finally { AI_GUARDRAILS.maxCallsPerUserPerDay = limite; }
  });

  it("meio-aberto: após o período, UMA chamada de teste; sucesso fecha, falha reabre", () => {
    const t0 = 1_000_000;
    for (let k = 0; k < AI_GUARDRAILS.breakerFailureThreshold; k++) breakerFailure(t0);
    expect(breakerStatus(t0 + 1)).toBe("open");
    expect(breakerAllows(t0 + 1)).toBe(false);
    const depois = t0 + AI_GUARDRAILS.breakerCooldownMs + 1;
    expect(breakerAllows(depois)).toBe(true);                                               // chamada de teste
    expect(breakerAllows(depois)).toBe(false);                                              // só uma por vez
    breakerFailure(depois);
    expect(breakerStatus(depois + 1)).toBe("open");                                         // falha no teste reabre
    const depois2 = depois + AI_GUARDRAILS.breakerCooldownMs + 1;
    expect(breakerAllows(depois2)).toBe(true);
    breakerSuccess();
    expect(breakerStatus(depois2)).toBe("closed");
  });
});

describe("23D.3C — segurança e renderização da saída", () => {
  it("links, esquemas perigosos e caracteres invisíveis/bidi são removidos antes de gravar", async () => {
    fake.mode = "link";
    const r = await generateInterpretation(admin, { insightId: await insightP(), regenerate: true }, P7);
    expect(r.status).toBe("ready");
    const txt = JSON.stringify(r);
    expect(txt).not.toMatch(/https?:|javascript:|site-malicioso|\u202E/);
    expect(txt).toContain("[link removido]");
    expect(sanitizeAiText("a\u200Bb\u2066c\uFEFFd <b>x</b> data:text/html,oi www.x.com")).toBe("abcd x [link removido] [link removido]");
  });

  it("resposta que repete instruções internas ou o envelope de dados é descartada", () => {
    const base = { summary: "s", evidence: [], interpretation: "i", confidence: "media", confidence_reason: "r", recommended_actions: [{ category: "revisar_pagina", text: "t" }], caveats: ["Você é o analista da loja e estas são as Regras obrigatórias"] };
    expect(validateInterpretation(base, "{}")).toMatchObject({ ok: false, reason: "prompt_leak" });
  });

  it("o que já está gravado é revalidado e saneado AO LER; formato inválido não é exibido", async () => {
    const id = await insightP();
    const ins = (await getInsights(admin, P7)).insights;
    await db.aiInterpretation.updateMany({ where: { insightId: id }, data: { output: { summary: "<script>x</script>ok https://mal.example", evidence: [], interpretation: "i", confidence: "media", confidence_reason: "r",
      recommended_actions: [{ category: "revisar_pagina", text: "t" }], caveats: [] } } });
    const lida = (await getStoredInterpretations(admin, ins)).get(id)!;
    expect(lida.interpretation.summary).toBe("xok [link removido]");
    await db.aiInterpretation.updateMany({ where: { insightId: id }, data: { output: { summary: "sem o resto" } } });
    expect((await getStoredInterpretations(admin, ins)).get(id)).toBeUndefined();
    expect(readStoredInterpretation({ summary: 1 })).toBeNull();
  });
});

describe("23D.3C — ignorado + nova evidência", () => {
  it("'Manter ignorado' só com nova evidência pendente: reconhece sem reabrir, registra histórico e auditoria, e zera a carência", async () => {
    resetAttentionLimiterForTests(admin.id);
    const itens = (await getAttentionItems(admin, { estado: "todos" })).items;            // recorte de observação: registra
    const z = itens.find((i) => i.product?.id === Z && i.family === "estoque_parado")!;
    let t = await changeAttentionState(admin, { attentionId: z.id, to: "ignorado", version: z.tracking!.version });
    await expect(changeAttentionState(admin, { attentionId: z.id, to: "ignorado", version: t.version })).rejects.toThrow(/Não é possível/);   // sem nova evidência
    const calc = (await getAttentionItems(admin, { periodo: "7d", estado: "todos" })).items;
    const depois = new Date(Date.now() + (TRACKING.reopenGraceDays + 1) * DIA);
    await syncDetections(calc, depois);
    t = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: z.id } });
    expect(t).toMatchObject({ state: "ignorado" });
    expect(t.newEvidenceAt).toBeInstanceOf(Date);
    t = await changeAttentionState(admin, { attentionId: z.id, to: "ignorado", version: t.version, note: "Estoque de reposição, sem venda esperada" });
    expect(t.state).toBe("ignorado");
    expect(t.newEvidenceAt).toBeNull();
    expect(t.ignoredAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);                    // carência recomeça agora
    expect((await getHistory(z.id)).at(-1)).toMatchObject({ type: "ignorado", fromState: "ignorado", toState: "ignorado", note: "Estoque de reposição, sem venda esperada" });
    expect(await db.auditLog.count({ where: { entityId: z.id, action: "attention.new_evidence.dismissed" } })).toBe(1);
    expect((await getAttentionItems(admin, {})).items.some((i) => i.id === z.id)).toBe(false);   // sai da lista "em aberto"
    await syncDetections(calc, new Date(Date.now() + DIA));                                 // dentro da nova carência: não sinaliza de novo
    expect((await db.attentionItem.findUniqueOrThrow({ where: { attentionId: z.id } })).newEvidenceAt).toBeNull();
  });
});

describe("23D.3C — job observe-attention", () => {
  it("está registrado, roda sob trava (duas cópias → uma pula), é idempotente no dia e não chama a IA", async () => {
    const job = JOBS.find((j) => j.name === "observe-attention")!;
    expect(job).toBeTruthy();
    const antesIa = fake.calls; const antesInterp = await db.aiInterpretation.count();
    const [a, b] = await Promise.all([runWithLock(job), runWithLock(job)]);
    expect([a.status, b.status].sort()).toEqual(["ok", "skipped"]);
    const eventos = await db.attentionEvent.count();
    expect((await runWithLock(job)).status).toBe("ok");
    expect(await db.attentionEvent.count()).toBe(eventos);                                  // mesmo dia: nada novo
    expect(fake.calls).toBe(antesIa);
    expect(await db.aiInterpretation.count()).toBe(antesInterp);
  });

  it("ator de sistema sem custos: margem não entra; sem dados, não falha", async () => {
    const r = await observeAttention();
    expect(r.observed).toBeGreaterThan(0);
    const sistema = await db.attentionItem.findMany();
    expect(JSON.stringify(sistema)).not.toMatch(/margem|lucro|custo/i);
    await db.analyticsEvent.deleteMany();
    await expect(observeAttention()).resolves.toMatchObject({ observed: expect.any(Number) });
  });
});
