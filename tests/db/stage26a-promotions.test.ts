/**
 * Etapa 26A.4 — CENTRAL DE PROMOÇÕES (banco `_test`). Prova: snapshot da origem do preço no pedido; rascunho não muda
 * preço; prévia de impacto (bloqueios, avisos que pedem ciência, impressão digital); publicar exige a MESMA prévia;
 * versão otimista; pausar/reativar/encerrar/cancelar agendamento/descartar; RBAC; mass assignment; regras no banco;
 * desempenho × base; sugestões explicáveis que NÃO alteram nada; calendário.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { admin as admin25, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { resolveUnitPrice } from "@/modules/pricing/pricing.service";
import { setProductCost } from "@/modules/costs/costs.service";
import * as P from "@/modules/promotions/promotions.service";
import { promotionPerformance, promotionsSummary } from "@/modules/promotions/promotion-performance";
import { getSuggestions } from "@/modules/promotions/suggestions";
import { createCommercialEvent, deactivateCommercialEvent, listCalendar } from "@/modules/promotions/calendar";
import { setGatewayForTests } from "@/modules/payments/payments.service";

let boss: SessionUser; let cid = ""; const email = "cli26a-promo@exemplo.com";
const DAY = 86_400_000;
// janela FIXA por arquivo: prévia e salvar precisam receber exatamente o mesmo rascunho (é o que a tela envia)
const T0 = Date.now();
const draft = (extra: Record<string, unknown> = {}) => ({ name: "Semana do pixel (teste)", type: "percent", value: 20, startsAt: new Date(T0 - DAY), endsAt: new Date(T0 + 6 * DAY), scope: "products", productIds: [ctx.productId], ...extra });
const price = async () => (await resolveUnitPrice({ offerId: ctx.off100, channelCode: "site", quantity: 1 })).unitPriceCents;
async function publish(extra: Record<string, unknown> = {}, ack?: string[]) {
  const pv = await P.previewPromotion(boss, draft(extra));
  return P.savePromotion(boss, { mode: "publish", draft: draft(extra), fingerprint: pv.fingerprint, ack: ack ?? pv.acks.map((a) => a.code) });
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  boss = await staffUser("admin", "adm26a-promo@x.test", "Admin Promo");
  cid = await customer(email);
  await setProductCost(admin25, { productId: ctx.productId, unitCostCents: 30, note: "custo de teste" });   // 30¢/un → pack 100 = R$ 30,00
}, 180_000);
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26A.4 — rascunho, prévia e publicação", () => {
  it("RASCUNHO não muda o preço; publicar muda; o pedido grava origem do preço, promoção e preço regular", async () => {
    expect(await price()).toBe(4975);
    const d1 = await P.savePromotion(boss, { mode: "draft", draft: draft() });
    expect(d1.status).toBe("draft");
    expect(await price()).toBe(4975);                                                              // nada mudou para o cliente
    await P.discardDraft(boss, { id: d1.id, version: d1.version });
    const pub = await publish();
    expect(pub.status).toBe("active");
    expect(await price()).toBe(3980);
    const o = await orderFor(cid, email, "paid");
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect([item.priceSource, item.promotionId, item.regularUnitPriceCents, item.unitPriceCents]).toEqual(["promotion", pub.id, 4975, 3980]);
    const s = await promotionsSummary(boss, { from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) });
    expect(s).toMatchObject({ orders: 1, units: 1, revenueCents: 3980, discountCents: 995 });
    const p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await P.endPromotion(boss, { id: p.id, version: p.version });
    expect(await price()).toBe(4975);
  });
  it("prévia: BLOQUEIA prejuízo e preço zero; pede CIÊNCIA de margem baixa e loja inteira; avisa sem estoque/sobreposição", async () => {
    const loss = await P.previewPromotion(boss, draft({ value: 45 }));                             // 2.736 < custo 3.000
    expect(loss.blockers.map((b) => b.code)).toContain(`loss:${ctx.off100}`);
    const zero = await P.previewPromotion(boss, draft({ type: "fixed", value: 99_999 }));
    expect(zero.blockers.some((b) => b.code.startsWith("price_zero"))).toBe(true);
    const low = await P.previewPromotion(boss, draft({ value: 35 }));                               // margem ≈ 7% < 10%
    expect(low.blockers).toEqual([]);
    expect(low.acks.map((a) => a.code)).toContain(`low_margin:${ctx.off100}`);
    expect(low.rows[0]).toMatchObject({ regularCents: 4975, promoCents: 3234, willApply: true });
    const all = await P.previewPromotion(boss, draft({ scope: "all", productIds: [] }));
    expect(all.acks.map((a) => a.code)).toContain("scope:all");
    await expect(P.savePromotion(boss, { mode: "publish", draft: draft({ value: 45 }), fingerprint: loss.fingerprint })).rejects.toThrow(/Não é possível publicar/);
  });
  it("publicar exige a MESMA impressão digital (impacto não mudou) e a ciência de cada aviso", async () => {
    const pv = await P.previewPromotion(boss, draft({ value: 35 }));
    await expect(P.savePromotion(boss, { mode: "publish", draft: draft({ value: 35 }) })).rejects.toThrow(/impacto mudou/);
    await expect(P.savePromotion(boss, { mode: "publish", draft: draft({ value: 35 }), fingerprint: pv.fingerprint, ack: [] })).rejects.toThrow(/Confirme que está ciente/);
    await setProductCost(admin25, { productId: ctx.productId, unitCostCents: 31, note: "custo mudou" });  // o impacto muda entre a prévia e o salvar
    await expect(P.savePromotion(boss, { mode: "publish", draft: draft({ value: 35 }), fingerprint: pv.fingerprint, ack: pv.acks.map((a) => a.code) })).rejects.toThrow(/impacto mudou/);
    await setProductCost(admin25, { productId: ctx.productId, unitCostCents: 30, note: "volta" });
    expect(await db.promotion.count({ where: { isActive: true, endsAt: { gt: new Date() } } })).toBe(0);    // nada foi publicado
  });
  it("impressão digital CANÔNICA: o mesmo rascunho com campos vazios omitidos ou explícitos (outra ordem) dá a mesma impressão", async () => {
    const d = draft(); const n = P.promotionDraftSchema.parse(d);
    const a = await P.previewPromotion(boss, d);
    const b = await P.previewPromotion(boss, { suggestionType: null, description: null, categoryId: null, ...n });   // regressão: a ordem das chaves mudava a impressão
    expect(b.fingerprint).toBe(a.fingerprint);
    expect((await P.previewPromotion(boss, draft({ value: 21 }))).fingerprint).not.toBe(a.fingerprint);
  });
  it("versão otimista: duas edições do mesmo rascunho → a segunda recebe 'alterado por outra pessoa'", async () => {
    const d = await P.savePromotion(boss, { mode: "draft", draft: draft({ name: "Rascunho concorrente" }) });
    await P.savePromotion(boss, { mode: "draft", id: d.id, version: d.version, draft: draft({ name: "Edição A" }) });
    await expect(P.savePromotion(boss, { mode: "draft", id: d.id, version: d.version, draft: draft({ name: "Edição B" }) })).rejects.toThrow(/alterada por outra pessoa/);
    expect((await db.promotion.findUniqueOrThrow({ where: { id: d.id } })).name).toBe("Edição A");
    const cur = await db.promotion.findUniqueOrThrow({ where: { id: d.id } });
    await P.discardDraft(boss, { id: d.id, version: cur.version });
  });
  it("ciclo: pausar (preço volta) → reativar exige prévia → encerrar é IRREVERSÍVEL (não edita mais); agendada → cancelar agendamento vira rascunho", async () => {
    const pub = await publish({ name: "Ciclo" });
    let p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await P.pausePromotion(boss, { id: p.id, version: p.version });
    expect(await price()).toBe(4975);
    p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await expect(P.resumePromotion(boss, { id: p.id, version: p.version, fingerprint: "0".repeat(32) })).rejects.toThrow(/impacto mudou/);
    const pv = await P.previewPromotion(boss, P.draftOf({ ...p, items: [{ productId: ctx.productId }] }), { excludeId: p.id });
    await P.resumePromotion(boss, { id: p.id, version: p.version, fingerprint: pv.fingerprint, ack: pv.acks.map((a) => a.code) });
    expect(await price()).toBe(3980);
    p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await P.endPromotion(boss, { id: p.id, version: p.version });
    p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await expect(P.savePromotion(boss, { mode: "publish", id: p.id, version: p.version, draft: draft() })).rejects.toThrow(/encerrada não é editada/);
    await expect(P.pausePromotion(boss, { id: p.id, version: p.version })).rejects.toThrow(/Não é possível pausar/);
    await expect(P.discardDraft(boss, { id: p.id, version: p.version })).rejects.toThrow(/Só rascunho/);
    const fut = await publish({ name: "Futura", startsAt: new Date(T0 + 3 * DAY), endsAt: new Date(T0 + 9 * DAY) });
    expect(fut.status).toBe("scheduled");
    const f = await db.promotion.findUniqueOrThrow({ where: { id: fut.id } });
    expect((await P.unschedulePromotion(boss, { id: f.id, version: f.version })).status).toBe("draft");
    const h = await db.auditLog.findMany({ where: { entityId: pub.id }, orderBy: { createdAt: "asc" }, select: { action: true } });
    expect(h.map((x) => x.action)).toEqual(["promotion.published", "promotion.paused", "promotion.resumed", "promotion.ended"]);
  });
});

describe("26A.4 — segurança", () => {
  it("RBAC: financeiro e atendimento não criam, publicam nem pausam; sugestões exigem products.write", async () => {
    for (const r of ["financeiro", "atendimento"] as const) {
      const u: SessionUser = { id: randomUUID(), email: "x@x", name: r, roles: [r], permissions: [...roles[r]] };
      await expect(P.savePromotion(u, { mode: "draft", draft: draft() })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(P.previewPromotion(u, draft())).rejects.toBeInstanceOf(ForbiddenError);
      await expect(P.pausePromotion(u, { id: randomUUID(), version: 1 })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(getSuggestions(u)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });
  it("mass assignment: isActive/publishedAt/version/createdById no rascunho → recusados; o banco recusa ativa sem publicação e % > 90", async () => {
    for (const extra of [{ isActive: true }, { publishedAt: new Date() }, { version: 9 }, { createdById: randomUUID() }]) {
      await expect(P.savePromotion(boss, { mode: "draft", draft: draft(extra) }), JSON.stringify(extra)).rejects.toBeInstanceOf(ZodError);
    }
    await expect(P.savePromotion(boss, { mode: "draft", draft: draft(), status: "active" })).rejects.toBeInstanceOf(ZodError);
    await expect(db.promotion.create({ data: { name: "x", type: "percent", value: 10, startsAt: new Date(), isActive: true, scope: "all" } })).rejects.toThrow(/active_published_chk/);
    await expect(db.promotion.create({ data: { name: "x", type: "percent", value: 95, startsAt: new Date(), isActive: false, scope: "all" } })).rejects.toThrow(/value_chk/);
  });
  it("nome/descrição com controle e marcação ficam como TEXTO limpo (sem caracteres invisíveis)", async () => {
    const d = await P.savePromotion(boss, { mode: "draft", draft: draft({ name: "Oferta\u0000 <b>forte</b>‮", description: "linha1\nlinha2" }) });
    const p = await db.promotion.findUniqueOrThrow({ where: { id: d.id } });
    expect([p.name, p.description]).toEqual(["Oferta <b>forte</b>", "linha1 linha2"]);           // a tela escapa o texto (React)
    await P.discardDraft(boss, { id: d.id, version: p.version });
  });
});

describe("26A.4 — desempenho, sugestões e calendário", () => {
  it("desempenho: vendas COM a promoção pelo snapshot; janela × base; recomendação 'dados insuficientes' com pouca amostra", async () => {
    const pub = await publish({ name: "Desempenho" });
    await orderFor(cid, email, "paid"); await orderFor(cid, email, "paid", 2);
    const perf = await promotionPerformance(boss, pub.id);
    expect(perf.influenced).toMatchObject({ orders: 2, units: 3 });
    expect(perf.current!.units).toBeGreaterThanOrEqual(3);
    expect(perf.recommendation.code).toBe("insufficient");
    const p = await db.promotion.findUniqueOrThrow({ where: { id: pub.id } });
    await P.endPromotion(boss, { id: p.id, version: p.version });
    await expect(P.discardDraft(boss, { id: p.id, version: p.version + 1 })).rejects.toThrow(/Só rascunho/);
  });
  it("sugestões são SÓ leitura, explicáveis e respeitam a margem mínima (nada criado, nada alterado)", async () => {
    const before = { promos: await db.promotion.count(), prices: await db.channelPrice.findMany({ select: { regularPriceCents: true } }) };
    const s = await getSuggestions(boss);
    expect(await db.promotion.count()).toBe(before.promos);
    expect(await db.channelPrice.findMany({ select: { regularPriceCents: true } })).toEqual(before.prices);
    for (const x of s.suggestions) {
      expect(x.reason.length).toBeGreaterThan(20);
      if (x.discount) expect(x.discount.value).toBeLessThanOrEqual(25);
      if (x.discount?.maxSafePercent != null) expect(x.discount.value).toBeLessThanOrEqual(x.discount.maxSafePercent);
      expect(x.impact.note).toMatch(/Não é previsão de aumento|preço permanente/);
    }
    expect(s.suggestions.length + s.empty.length).toBeGreaterThan(0);
  });
  it("calendário: datas do sistema + evento manual (validado, auditado, desativável)", async () => {
    const e = await createCommercialEvent(boss, { name: "Feira do setor (teste)", kind: "sector", startsOn: "2026-11-02", endsOn: "2026-11-04", prepDays: 10 });
    await expect(createCommercialEvent(boss, { name: "x", startsOn: "2026-11-02", endsOn: "2026-11-01" })).rejects.toThrow();
    await expect(createCommercialEvent(boss, { name: "Longo", startsOn: "2026-01-01", endsOn: "2026-12-31" })).rejects.toThrow(/120 dias/);
    const cal = await listCalendar(boss, new Date("2026-10-01T12:00:00Z"));
    expect(cal.find((x) => x.name === "Black Friday")!.start).toBe("2026-11-27");
    expect(cal.find((x) => x.id === e.id)!.phase).toBe("futuro");
    await deactivateCommercialEvent(boss, { id: e.id });
    expect((await listCalendar(boss, new Date("2026-10-01T12:00:00Z"))).some((x) => x.id === e.id)).toBe(false);
    expect(await db.auditLog.count({ where: { entityId: e.id } })).toBe(2);
  });
});
