/**
 * Etapa 23D.3B — acompanhamento do Centro de Atenção: estados, histórico, reabertura por nova evidência,
 * duração observada (só observações registradas), detalhe, resumo da Visão Geral e segurança.
 * Datas futuras são SIMULADAS chamando a sincronização com `now` explícito — nunca inserindo histórico falso.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { TRACKING } from "@config/attention";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { adjustStock, getStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { getAttentionItems, getAttentionSummary, observeAttention, type AttentionItem } from "@/modules/attention/attention.service";
import { changeAttentionState, syncDetections, getAttentionDetail, getHistory, resetAttentionLimiterForTests } from "@/modules/attention/tracking.service";

let admin: SessionUser; let leitor: SessionUser;
const estoque: SessionUser = { id: "00000000-0000-4000-8000-0000000d3b01", email: "e@x", name: "e", roles: ["estoque"], permissions: [...roles.estoque] };
const HORA = 3_600_000, DIA = 86_400_000;
let P = ""; let Q = ""; let Z = "";
const OBS = {};                                                       // padrão = 30 dias = recorte de observação

const gw = { id: "mercadopago", isConfigured: () => true, createPayment: async (i: { idempotencyKey: string }) => ({ externalId: `mp-${i.idempotencyKey}`, status: "approved" as const }),
  getPayment: async (e: string) => ({ externalId: e, status: "approved" as const }), refund: async (e: string) => ({ externalId: e, refundedCents: 0, status: "refunded" as const }), cancel: async () => {},
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }) };
async function funil(productId: string, c: { view: number; cart?: number; checkout?: number; payment?: number; purchase?: number }, at = new Date(Date.now() - HORA)) {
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
async function comprar(productId: string, qty: number) {
  const offerId = (await db.productOffer.findFirstOrThrow({ where: { productId }, orderBy: { packQty: "asc" } })).id;
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qty);
  const o = await placeOrder(t, null, { name: "Cliente Acomp", email: `c-${randomUUID()}@exemplo.com`, phone: "11999990000", address: { zip: "01001-000", street: "Rua de Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
  await Pay.payOrder({ orderId: o.orderId, method: "pix" });
}
const item = (items: AttentionItem[], productId: string, family: string) => items.find((i) => i.product?.id === productId && i.family === family)!;
const all = async (u = admin, extra: Record<string, unknown> = {}) => (await getAttentionItems(u, { ...OBS, estado: "todos", ...extra })).items;
const change = (id: string, to: string, version: number, note?: string, u = admin) => changeAttentionState(u, { attentionId: id, to, version, ...(note ? { note } : {}) });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id))!;
  leitor = { ...admin, id: "00000000-0000-4000-8000-0000000d3b02", permissions: admin.permissions.filter((p) => p !== "attention.write") };
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw as never); setAiProviderForTests(null);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  P = await publish("PIX-P39-OUT", 50); Q = await publish("PCB-P39", 35000); Z = await publish("PIX-P29", 30);
  await comprar(Q, 5);
  const s = await getStock(Q);
  // 5 un. em 30 dias com 1 disponível → ~6 dias de cobertura (ruptura crítica no recorte de observação)
  await adjustStock(admin, { productId: Q, kind: "correcao", quantity: s.reserved + 1, reason: "cenário" });
  await funil(Q, { view: 60, cart: 30, checkout: 25, payment: 20, purchase: 15 });
  await funil(P, { view: 80, cart: 40, checkout: 10, payment: 8, purchase: 1 });
  const antigo = new Date(Date.now() - 70 * DIA);
  await db.product.update({ where: { id: Z }, data: { createdAt: antigo } });
  await db.auditLog.updateMany({ where: { entityId: Z, action: "product.status.changed" }, data: { createdAt: antigo } });
});
afterAll(async () => { setAiProviderForTests(undefined); Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("23D.3B — detecção, estados e histórico", () => {
  it("sem observação registrada: duração declarada como ausente e nada é gravado fora do recorte de observação", async () => {
    const r = await getAttentionItems(admin, { periodo: "7d" });
    expect(await db.attentionItem.count()).toBe(0);                                   // 7 dias só lê
    expect(r.items.every((i) => i.reasons.includes("Duração: Sem histórico de observação registrado ainda."))).toBe(true);
  });

  it("primeira observação: registra 'aberto' + evento 'detectado' uma única vez (idempotente no dia, também em paralelo)", async () => {
    await Promise.all([all(), all(), getAttentionSummary(admin, {})]);
    const rows = await db.attentionItem.findMany();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.state === "aberto" && r.observedDays === 1)).toBe(true);
    for (const r of rows) expect(await db.attentionEvent.count({ where: { attentionId: r.attentionId, type: "detectado" } })).toBe(1);
    expect(JSON.stringify(rows)).not.toMatch(/"(sessions|revenueCents|unitsSold|daysOfCover|rate|evidence|metrics)"/);  // sem métricas copiadas
  });

  it("aberto → em análise → acompanhado → resolvido: versões, responsável, histórico e auditoria", async () => {
    const q = item(await all(), Q, "ruptura");
    let t = await change(q.id, "em_analise", q.tracking!.version);
    t = await change(q.id, "acompanhado", t.version, "Pedido de reposição feito ao fornecedor");
    t = await change(q.id, "resolvido", t.version);
    expect(t).toMatchObject({ state: "resolvido", updatedBy: admin.id });
    expect(t.resolvedAt).toBeInstanceOf(Date);
    expect((t.resolutionSignature as { types: string[] }).types).toContain("risco_estoque");
    const h = await getHistory(q.id);
    expect(h.map((x) => x.type)).toEqual(["detectado", "em_analise", "acompanhado", "resolvido"]);
    expect(h[2]).toMatchObject({ actor: admin.name, note: "Pedido de reposição feito ao fornecedor", fromState: "em_analise", toState: "acompanhado" });
    expect(await db.auditLog.count({ where: { entityType: "attention_item", entityId: q.id, action: "attention.state.changed" } })).toBe(3);
    const visto = item(await all(), Q, "ruptura");
    expect(visto.tracking!.updatedBy).toBe(admin.name);
  });

  it("transições inválidas são recusadas; ignorar e reabrir funcionam", async () => {
    const q = item(await all(), Q, "ruptura");                                        // resolvido
    await expect(change(q.id, "em_analise", q.tracking!.version)).rejects.toThrow(/Não é possível passar de “resolvido”/);
    await expect(change(q.id, "resolvido", q.tracking!.version)).rejects.toThrow(/Não é possível/);
    const t = await change(q.id, "aberto", q.tracking!.version);
    expect(t.state).toBe("aberto");
    expect((await getHistory(q.id)).at(-1)).toMatchObject({ type: "reaberto", fromState: "resolvido", toState: "aberto" });
    const z = item(await all(), Z, "estoque_parado");
    expect((await change(z.id, "ignorado", z.tracking!.version)).state).toBe("ignorado");
  });

  it("filtro por estado: padrão mostra só em aberto; 'ignorado' e 'todos' funcionam", async () => {
    const ativos = (await getAttentionItems(admin, OBS)).items;
    expect(ativos.some((i) => i.product?.id === Z && i.family === "estoque_parado")).toBe(false);
    expect((await getAttentionItems(admin, { ...OBS, estado: "ignorado" })).items.map((i) => i.product?.id)).toEqual([Z]);
    const r = await getAttentionItems(admin, { ...OBS, estado: "todos" });
    expect(r.byState.ignorado).toBe(1);
  });
});

describe("23D.3B — nova evidência e duração observada", () => {
  it("resolvido que reaparece após a carência é reaberto, com histórico preservado; ignorado continua ignorado mas sinalizado", async () => {
    const q = item(await all(), Q, "ruptura");
    const t = await change(q.id, "resolvido", q.tracking!.version);
    const depois = new Date(t.resolvedAt!.getTime() + (TRACKING.reopenGraceDays + 1) * DIA);
    const atuais = (await getAttentionItems(admin, { periodo: "7d", estado: "todos" })).items;  // cálculo sem gravar
    await syncDetections(atuais, depois);
    const q2 = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: q.id } });
    expect(q2.state).toBe("aberto");
    expect(q2.newEvidenceAt).toBeInstanceOf(Date);
    const h = await getHistory(q.id);
    expect(h.slice(-2).map((x) => x.type)).toEqual(["nova_evidencia", "reaberto"]);
    expect(h.filter((x) => x.type === "resolvido")).toHaveLength(2);                    // resoluções antigas continuam no histórico
    const z = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: item(atuais, Z, "estoque_parado").id } });
    expect(z.state).toBe("ignorado");
    expect(z.newEvidenceAt).toBeInstanceOf(Date);
    const antes = await db.attentionEvent.count();
    await syncDetections(atuais, new Date(depois.getTime() + DIA));                     // sem evento repetido
    expect(await db.attentionEvent.count()).toBe(antes);
    expect((await getAttentionItems(admin, OBS)).items.some((i) => i.product?.id === Z)).toBe(true);  // ignorado com nova evidência aparece
  });

  it("nova evidência também por sinal novo que não existia ao tratar (sem esperar a carência)", async () => {
    const p = item(await all(), P, "conversao");
    const t = await change(p.id, "resolvido", p.tracking!.version);
    await db.attentionItem.update({ where: { attentionId: p.id }, data: { resolutionSignature: { ...(t.resolutionSignature as object), types: ["interesse_sem_conversao"] } } });
    await syncDetections((await getAttentionItems(admin, { periodo: "7d", estado: "todos" })).items, new Date(Date.now() + HORA));
    expect((await db.attentionItem.findUniqueOrThrow({ where: { attentionId: p.id } })).state).toBe("aberto");
  });

  it("duração: dias de observação só contam quando registrados; persistência eleva a urgência e a prioridade", async () => {
    // isola o teste: o anterior já simulou dias futuros para todos os itens; recomeça o registro do Z do zero
    await db.attentionItem.delete({ where: { attentionId: item(await all(), Z, "estoque_parado").id } });
    const z = item(await all(), Z, "estoque_parado");
    expect(z.tracking!.observedDays).toBe(1);
    const antes = z;
    expect(antes).toMatchObject({ urgency: "baixo", priority: "baixa" });
    const calc = (await getAttentionItems(admin, { periodo: "7d", estado: "todos" })).items;
    // base = meio-dia de HOJE em São Paulo (não a hora real): "+2 dias + 1 hora" continua no mesmo dia mesmo rodando às 23h
    const noon = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())}T15:00:00Z`).getTime();
    await syncDetections(calc, new Date(noon + 1 * DIA));
    await syncDetections(calc, new Date(noon + 2 * DIA));
    await syncDetections(calc, new Date(noon + 2 * DIA + HORA));                          // mesmo dia: não conta de novo
    const row = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: z.id } });
    expect(row.observedDays).toBe(3);
    const depois = item(await all(), Z, "estoque_parado");
    expect(depois).toMatchObject({ urgency: "medio", priority: "media" });
    expect(depois.reasons.join(" ")).toMatch(/persiste em 3 dias de observação/);
    expect(depois.duration).toMatch(/Detectado em 3 dia\(s\) de observação/);
    // item tratado não é "empurrado" pela persistência
    await change(z.id, "resolvido", depois.tracking!.version);
    expect(item(await all(), Z, "estoque_parado").priority).toBe("baixa");
  });
});

describe("23D.3B — detalhe, Visão Geral e job", () => {
  it("detalhe: resumo, prioridade, evidências, estado e histórico; marca 'visto' sem mudar o estado; IA ausente não quebra", async () => {
    const q = item(await all(), Q, "ruptura");
    const d = await getAttentionDetail(admin, q.id.replace("atencao:", ""), getAttentionItems);
    expect(d.current!.evidence.length).toBeGreaterThan(0);
    expect(d.current!.ai).toBeUndefined();
    expect(d.history.length).toBeGreaterThan(3);
    const t = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: q.id } });
    expect(t.seenBy).toBe(admin.id);
    expect(t.state).toBe(q.state);                                                     // "visto" não é estado
    await expect(getAttentionDetail(admin, "zzzz", getAttentionItems)).rejects.toThrow(/não encontrad/);
    await expect(getAttentionDetail(admin, "0123456789abcdef", getAttentionItems)).rejects.toThrow(/não encontrad/);
  });

  it("Visão Geral: alta prioridade e 'em análise' batem com o Centro de Atenção; itens levam ao detalhe", async () => {
    const q = item(await all(), Q, "ruptura");
    await change(q.id, "em_analise", q.tracking!.version);
    const s = await getAttentionSummary(admin, {});
    const ativos = (await getAttentionItems(admin, OBS)).items;
    expect(s.altaAtivos).toBe(ativos.filter((i) => i.priority === "alta").length);
    expect(s.emAnalise).toBe(1);
    expect(s.top.length).toBeLessThanOrEqual(3);
    for (const i of s.top) expect((await getAttentionDetail(admin, i.id.replace("atencao:", ""), getAttentionItems)).attentionId).toBe(i.id);
  });

  it("job de observação diária usa ator de sistema sem custos e é idempotente no dia", async () => {
    const antes = await db.attentionEvent.count();
    expect((await observeAttention()).observed).toBeGreaterThan(0);
    await observeAttention();
    expect(await db.attentionEvent.count()).toBe(antes);
  });
});

describe("23D.3B — segurança", () => {
  it("RBAC: ler exige finance.read; alterar exige attention.write", async () => {
    await expect(getAttentionItems(estoque, OBS)).rejects.toBeInstanceOf(ForbiddenError);
    const q = item(await all(leitor), Q, "ruptura");
    await expect(change(q.id, "acompanhado", q.tracking!.version, undefined, leitor)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("IDOR e mass assignment: id inexistente/malformado e campos extras são recusados", async () => {
    await expect(change("atencao:0123456789abcdef", "resolvido", 1)).rejects.toThrow(/não encontrad/);
    await expect(change("qualquer-coisa", "resolvido", 1)).rejects.toThrow();
    const q = item(await all(), Q, "ruptura");
    for (const extra of [{ priority: "baixa" }, { attentionId: q.id, evidence: [] }, { observedDays: 99 }, { state: "resolvido" }]) {
      await expect(changeAttentionState(admin, { attentionId: q.id, to: "acompanhado", version: q.tracking!.version, ...extra })).rejects.toThrow();
    }
    expect((await db.attentionItem.findUniqueOrThrow({ where: { attentionId: q.id } })).state).toBe(q.state);
  });

  it("concorrência: duas mudanças simultâneas na mesma versão → uma vence, a outra recebe conflito", async () => {
    const q = item(await all(), Q, "ruptura");
    const r = await Promise.allSettled([change(q.id, "acompanhado", q.tracking!.version), change(q.id, "resolvido", q.tracking!.version)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(String((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message)).toMatch(/alterado por outra pessoa/);
    // isolamento: o vencedor da corrida é aleatório; se "resolvido" venceu, reabre para os testes seguintes partirem de um estado conhecido
    const depois = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: q.id } });
    if (depois.state === "resolvido") await change(q.id, "aberto", depois.version);
  });

  it("nota: marcação removida, limite de tamanho; limite de mutações por usuário", async () => {
    const q = item(await all(), Q, "ruptura");
    const alvo = q.state === "acompanhado" ? "em_analise" : "acompanhado";
    await change(q.id, alvo, q.tracking!.version, '<script>alert(1)</script><img src=x onerror=alert(2)>ok');
    const nota = (await getHistory(q.id)).at(-1)!.note!;
    expect(nota).not.toMatch(/[<>]/);
    const q2 = item(await all(), Q, "ruptura");
    await expect(change(q2.id, q2.state === "acompanhado" ? "em_analise" : "acompanhado", q2.tracking!.version, "x".repeat(281))).rejects.toThrow(/280/);
    resetAttentionLimiterForTests(admin.id);
    let barrado = false;
    for (let k = 0; k < TRACKING.mutationRate.max + 2 && !barrado; k++) {
      const cur = await db.attentionItem.findUniqueOrThrow({ where: { attentionId: q.id } });
      try { await change(q.id, cur.state === "acompanhado" ? "em_analise" : "acompanhado", cur.version); } catch (e) { barrado = /Muitas alterações/.test((e as Error).message); }
    }
    expect(barrado).toBe(true);
    resetAttentionLimiterForTests(admin.id);
  });

  it("nenhum efeito em estoque, preço, pedido ou promoção; sem PII", async () => {
    const foto = async () => JSON.stringify([await db.product.findMany({ select: { id: true, status: true, stockOnHandCached: true, stockReservedCached: true }, orderBy: { id: "asc" } }),
      await db.channelPrice.findMany({ select: { id: true, regularPriceCents: true }, orderBy: { id: "asc" } }), await db.order.count(), await db.inventoryMovement.count(), await db.promotion.count()]);
    const antes = await foto();
    const q = item(await all(), Q, "ruptura");
    await change(q.id, q.state === "acompanhado" ? "em_analise" : "acompanhado", q.tracking!.version);
    expect(await foto()).toBe(antes);
    const json = JSON.stringify([await all(), await getHistory(q.id)]);
    for (const k of ["@exemplo.com", "Cliente Acomp", "Rua de Teste", "11999990000"]) expect(json).not.toContain(k);
  });
});
