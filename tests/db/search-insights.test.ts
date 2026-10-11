/**
 * Etapa 24B.2.5 — inteligência de busca: eventos com recibo (anti-poisoning), detectores determinísticos com volume mínimo,
 * candidato a alias × correlação, anomalia com linha de base, ação tipada e auditada de alias, e guarda da IA.
 * Banco `_test`; eventos fictícios de scripts/e2e/search-scenarios.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { getInsights } from "@/modules/insights/engine.service";
import { getAttentionItems } from "@/modules/attention/attention.service";
import { computeSearchInsights, type SearchInsight } from "@/modules/search/search-insights.service";
import { searchFunnel, termDetail, aliasImpact } from "@/modules/search/search-analytics.service";
import { addSearchAlias, deactivateSearchAlias } from "@/modules/search/search-aliases.service";
import { issueSearchReceipt, resetReceiptsForTests } from "@/modules/search/search-receipts";
import { sanitizeQueryForAnalytics } from "@/modules/search/sanitize";
import { ingestBrowserEvent, resetAnalyticsLimiterForTests } from "@/modules/analytics/collect";
import { executeConfirmedTool } from "@/modules/ai/tools";
import { validateInterpretation } from "@/modules/ai/interpretation";
import { buildInsightContext } from "@/modules/ai/context-builder";
import { seedSearchScenarios } from "../../scripts/e2e/search-scenarios";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000252", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const leitor: SessionUser = { id: "00000000-0000-4000-8000-000000000253", email: "f@x", name: "f", roles: ["financeiro"], permissions: [...roles.financeiro] };
const id: Record<string, string> = {};
let found: SearchInsight[] = []; let insufficient: { subject: string; reason: string }[] = [];

async function publish(s: string) {
  const p = await db.product.findUniqueOrThrow({ where: { sku: s }, include: { offers: true } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  for (const o of p.offers) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
  await addImage(admin, p.id, { url: `/uploads/${p.id}.jpg`, alt: "foto" });
  await updateProduct(admin, p.id, { weightGrams: 10, heightMm: 10, widthMm: 10, lengthMm: 10 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: 50 });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra
  id[s] = p.id;
}
const bySubject = (q: string) => found.filter((i) => i.subject === q);

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  for (const s of ["RCV-MRV208N", "RCV-DH7508", "PIX-P39-OUT"]) await publish(s);
  await seedSearchScenarios(db as never, { mrv208: id["RCV-MRV208N"], dh7508: id["RCV-DH7508"], pixel: id["PIX-P39-OUT"] });
  const r = await computeSearchInsights(resolveRange({ periodo: "30d" } as never));
  found = r.insights; insufficient = r.insufficient;
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("24B.2.5 — detectores (cenários controlados)", () => {
  it("cenário 1: “receiver” — a busca v2 já leva às placas receptoras, então NÃO há sugestão (tratado)", async () => {
    expect(bySubject("receiver")).toEqual([]);
    const { searchProducts } = await import("@/modules/search/search.service");
    const ids = (await searchProducts("receiver")).ids;
    expect(ids).toEqual(expect.arrayContaining([id["RCV-MRV208N"], id["RCV-DH7508"]]));
  });
  it("cenário 1b: “cartao rx” → candidato forte para a CATEGORIA placas receptoras, com funil de evidência", () => {
    const [c] = bySubject("cartao rx");
    expect(c?.type).toBe("alias_candidato");
    expect(c.search?.target).toMatchObject({ type: "category", name: "Placas receptoras" });
    expect(c.search).toMatchObject({ zeroSessions: 60, cartSessions: 8, purchaseSessions: 2 });
    expect(c.evidence.find((e) => e.label === "Clicaram no destino depois")?.value).toMatch(/^40 /);
    expect(c.confidence).toBe("alta");
    expect(c.title).toMatch(/^Possível alias/);                                       // sugestão, não fato
  });
  it("cenário 2: 3 buscas por “xpto” NÃO viram insight — só “dados insuficientes”", () => {
    expect(bySubject("xpto")).toEqual([]);
    expect(insufficient.some((x) => x.subject.includes("xpto"))).toBe(true);
  });
  it("cenário 3: CTR do celular despenca com computador estável → “possível problema”, nunca “bug”", () => {
    const m = found.find((i) => i.id === "anomalia_busca:ctr:mobile");
    expect(m).toBeTruthy();
    expect(m!.title).toMatch(/^Possível problema na busca no celular/);
    expect(`${m!.title} ${m!.description}`).not.toMatch(/\bbug\b|quebrad/i);
    expect(found.find((i) => i.id === "anomalia_busca:ctr:desktop")).toBeUndefined();
  });
  it("cenário 4: “controladora” → clique em placa receptora vira HIPÓTESE (é nome de outra categoria), não sinônimo", () => {
    const [c] = bySubject("controladora");
    expect(c?.search?.termIsOtherCategory).toBe("Controladoras");
    expect(c.description).toMatch(/não necessariamente sinônimo/);
    expect(c.suggestedAction).toMatch(/termo relacionado/);
  });
  it("cenário 5: busca recorrente sem alternativa → possível oportunidade de catálogo (sem mandar comprar)", () => {
    const [o] = bySubject("processadora vx600");
    expect(o?.type).toBe("oportunidade_catalogo");
    expect(o.description).toMatch(/não indica sozinho que vale comprar/);
  });
  it("cenário 6: envenenamento (1 sessão × 500 buscas + robôs) não gera nada", () => {
    expect(found.some((i) => (i.subject ?? "").includes("banana"))).toBe(false);
  });
  it("cenário 7: resultado com poucos cliques", () => {
    expect(bySubject("cabo flat")[0]?.type).toBe("busca_pouco_clique");
  });
  it("tudo entra no motor de insights e no Centro de Atenção — um item POR CONSULTA", async () => {
    const r = await getInsights(leitor, { periodo: "30d" });
    expect(r.insights.some((i) => i.type === "alias_candidato")).toBe(true);
    const a = await getAttentionItems(leitor, { periodo: "30d", estado: "todos" });
    const termo = a.items.filter((i) => i.family === "busca_termo");
    expect(termo.length).toBeGreaterThanOrEqual(2);                                     // receiver e controladora separados
    expect(new Set(termo.map((i) => i.id)).size).toBe(termo.length);
    // filtro por produto não traz insight de busca (é do site todo)
    expect((await getInsights(leitor, { periodo: "30d", produto: id["RCV-MRV208N"] })).insights.some((i) => i.type.startsWith("busca") || i.type === "alias_candidato")).toBe(false);
  });
  it("funil com denominadores explícitos e drill-down do termo", async () => {
    const r = resolveRange({ periodo: "30d" } as never);
    const f = await searchFunnel(leitor, r);
    expect(f.suspiciousSessions).toBe(1);                                               // a sessão "banana" ficou fora
    expect(f.rates.ctr).toBeCloseTo(f.clicked / f.withResults, 5);
    const d = await termDetail(leitor, "receiver", r);
    expect(d.reformulatedTo[0]).toEqual({ q: "placa receptora", sessions: 70 });
    expect(d.clicked.map((c) => c.productId).sort()).toEqual([id["RCV-DH7508"], id["RCV-MRV208N"]].sort());
  });
});

describe("24B.2.5 — ação de alias (ferramenta tipada, confirmação humana, auditoria, verificação)", () => {
  it("sem confirmação humana ou com leitor: recusado", async () => {
    const cat = await db.category.findUniqueOrThrow({ where: { slug: "placas-receptoras" } });
    const input = { term: "Receiver", kind: "english_name", target: { type: "category", categoryId: cat.id }, reason: "teste" };
    await expect(executeConfirmedTool(admin, "addSearchAlias", input, { confirmedByHuman: false })).rejects.toThrow(/confirmação/);
    await expect(executeConfirmedTool(leitor, "addSearchAlias", input, { confirmedByHuman: true })).rejects.toThrow();
    await expect(executeConfirmedTool(admin, "setPrice", {}, { confirmedByHuman: true })).rejects.toThrow(/desconhecida/);
  });
  it("adiciona, verifica a busca, é idempotente (Cartão RX = CARTAO rx), detecta conflito e desfaz com histórico", async () => {
    const cat = await db.category.findUniqueOrThrow({ where: { slug: "placas-receptoras" } });
    const r = await executeConfirmedTool(admin, "addSearchAlias", { term: "Cartão RX", kind: "synonym", target: { type: "category", categoryId: cat.id }, reason: "evidência do insight", insightId: "alias_candidato:abc" }, { confirmedByHuman: true, insightId: "alias_candidato:abc" }) as { status: string; id: string; verification: { verified: boolean } };
    expect(r.status).toBe("added"); expect(r.verification.verified).toBe(true);
    expect((await addSearchAlias(admin, { term: "CARTAO rx", kind: "synonym", target: { type: "category", categoryId: cat.id } })).status).toBe("duplicate");
    const conflito = await addSearchAlias(admin, { term: "cartão rx", kind: "synonym", target: { type: "product", productId: id["PIX-P39-OUT"] } });
    expect(conflito.status).toBe("conflict");
    const audits = await db.auditLog.findMany({ where: { entityId: r.id }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => a.action)).toEqual(["search.alias.added", "search.alias.verified"]);
    expect(audits[0].after).toMatchObject({ source: "insight", insightId: "alias_candidato:abc", kind: "synonym", termNormalized: "cartao rx" });
    expect(await db.auditLog.count({ where: { action: "ai.tool.executed" } })).toBe(1);
    // o candidato some (tratado) — fecha o ciclo detectar → agir
    const again = await computeSearchInsights(resolveRange({ periodo: "30d" } as never));
    expect(again.insights.some((i) => i.subject === "cartao rx")).toBe(false);
    const impacto = await aliasImpact(leitor, { termNormalized: "cartao rx", createdAt: new Date() });
    expect(impacto.before.searches).toBeGreaterThan(0);
    await deactivateSearchAlias(admin, { id: r.id, reason: "teste de rollback" });
    const row = await db.searchAlias.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ isActive: false, deactivatedBy: admin.id });
    await expect(deactivateSearchAlias(admin, { id: r.id })).rejects.toThrow(/já está desativado/);
    expect(await db.searchAlias.count()).toBeGreaterThan(0);                              // nada apagado
  });
});

describe("24B.2.5 — eventos com recibo (anti-poisoning) e privacidade", () => {
  const ctx = (sid: string) => ({ sessionId: sid, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120", optOut: false, ip: "203.0.113.5", siteHost: "localhost" });
  it("busca só conta com recibo do servidor; uma vez; clique só em produto que estava na tela; reformulação derivada", async () => {
    resetReceiptsForTests();
    const sid = crypto.randomUUID(); resetAnalyticsLimiterForTests(sid, "203.0.113.5");
    const s1 = issueSearchReceipt({ ...(() => { const s = sanitizeQueryForAnalytics("recptora"); return { query: s.query, redacted: s.redacted }; })(), results: 0, productIds: [], engine: "v2", ms: 5, page: 1, didYouMean: true, problemLike: false });
    expect((await ingestBrowserEvent(ctx(sid), { type: "search_submitted", eventId: crypto.randomUUID(), searchId: crypto.randomUUID() })).accepted).toBe(false);   // recibo inventado
    expect((await ingestBrowserEvent(ctx(sid), { type: "search_submitted", eventId: crypto.randomUUID(), searchId: s1 })).accepted).toBe(true);
    expect((await ingestBrowserEvent(ctx(sid), { type: "search_submitted", eventId: crypto.randomUUID(), searchId: s1 })).accepted).toBe(false);                     // replay
    const s2 = issueSearchReceipt({ query: "placa receptora", redacted: false, results: 2, productIds: [id["RCV-MRV208N"], id["RCV-DH7508"]], engine: "v2", ms: 5, page: 1, didYouMean: false, problemLike: false });
    await ingestBrowserEvent(ctx(sid), { type: "search_submitted", eventId: crypto.randomUUID(), searchId: s2 });
    expect((await ingestBrowserEvent(ctx(sid), { type: "search_result_clicked", eventId: crypto.randomUUID(), searchId: s2, productId: id["PIX-P39-OUT"] })).accepted).toBe(false);   // não estava na tela
    expect((await ingestBrowserEvent(ctx(sid), { type: "search_result_clicked", eventId: crypto.randomUUID(), searchId: s2, productId: id["RCV-DH7508"] })).accepted).toBe(true);
    const evs = await db.analyticsEvent.findMany({ where: { sessionId: sid }, orderBy: { occurredAt: "asc" } });
    expect(evs.map((e) => e.type).sort()).toEqual(["search_reformulated", "search_result_clicked", "search_submitted", "search_submitted", "search_zero_result"]);
    expect(evs.find((e) => e.type === "search_reformulated")!.meta).toMatchObject({ from: "recptora", to: "placa receptora", fromZero: 1 });
    expect(evs.find((e) => e.type === "search_result_clicked")!.meta).toMatchObject({ rank: 2 });
  });
  it("consulta com e-mail/telefone é redigida ANTES de gravar; IP nunca é gravado", async () => {
    resetReceiptsForTests();
    const sid = crypto.randomUUID(); resetAnalyticsLimiterForTests(sid, "203.0.113.5");
    const s = sanitizeQueryForAnalytics("maria@exemplo.com (11) 98888-7777 receiver");
    const rid = issueSearchReceipt({ query: s.query, redacted: s.redacted, results: 0, productIds: [], engine: "v2", ms: 1, page: 1, didYouMean: false, problemLike: false });
    await ingestBrowserEvent(ctx(sid), { type: "search_submitted", eventId: crypto.randomUUID(), searchId: rid });
    const all = JSON.stringify(await db.analyticsEvent.findMany({ where: { sessionId: sid } }));
    expect(all).not.toMatch(/maria|98888|203\.0\.113/);
    expect(all).toMatch(/\[email\] \[telefone\] receiver/);
  });
});

describe("24B.2.5 — IA: contexto agregado e guarda de afirmações", () => {
  it("contexto da busca é agregado, marca termo que é outra categoria e avisa amostra pequena", async () => {
    const c = found.find((i) => i.subject === "controladora")!;
    const built = await buildInsightContext(leitor, c, resolveRange({ periodo: "30d" } as never));
    const busca = built.context.busca as Record<string, unknown>;
    expect(busca.termo_e_nome_de_outra_categoria).toBe("Controladoras");
    expect(JSON.stringify(built.context)).not.toMatch(/session_id|sessionId|"sc"/);
    expect(String(busca.observacao)).toMatch(/NÃO prova sinônimo/);
  });
  const base = { summary: "Resumo", evidence: [], interpretation: "x", confidence: "baixa", confidence_reason: "amostra", recommended_actions: [{ category: "revisar_vocabulario_busca", text: "Revisar" }], caveats: [] };
  it("recusa “é sinônimo” e “bug confirmado”; aceita “não é sinônimo” e hipótese", () => {
    expect(validateInterpretation({ ...base, interpretation: "Controladora é sinônimo de placa receptora." }, "{}")).toMatchObject({ ok: false });
    expect(validateInterpretation({ ...base, summary: "Há um bug confirmado no celular." }, "{}")).toMatchObject({ ok: false });
    expect(validateInterpretation({ ...base, interpretation: "Controladora não é sinônimo; pode indicar confusão de nomes." }, "{}")).toMatchObject({ ok: true });
    expect(validateInterpretation({ ...base, interpretation: "Possível problema no celular; não há bug confirmado." }, "{}")).toMatchObject({ ok: true });
  });
});
