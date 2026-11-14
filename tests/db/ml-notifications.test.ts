/**
 * Mercado Livre, Etapa 1 — PR C "Avisos do Mercado Livre" (MERCADO_LIVRE_INTEGRACAO.md §5.3, §6.8 "Webhook" e §21). R-160, R-174.
 * O ML não assina o aviso: nada do corpo é confiado; o worker busca o recurso pela API (aqui, um leitor falso — nunca o ML real).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import { channelsConfig } from "@config/channels";
import { encryptJson } from "@/lib/crypto";
import * as N from "@/modules/marketplace/ml-notifications.service";
import * as Mirror from "@/modules/marketplace/ml-mirror.service";
import { ChannelError } from "@/modules/marketplace/ports/sales-channel";
import type { BulkResult, ExternalListingFull, ExternalOrderFull, ListingMirrorReader } from "@/modules/marketplace/ports/listing-mirror";

const ACCOUNT = "123456789"; const APP = "5550001";
const aviso = (o: Record<string, unknown> = {}) => JSON.stringify({ _id: "x1", resource: "/orders/2000000001", user_id: Number(ACCOUNT), topic: "orders_v2", application_id: Number(APP), attempts: 1, sent: "2026-11-12T10:00:00.000Z", received: "2026-11-12T10:00:00.000Z", ...o });

class Reader implements ListingMirrorReader {
  orders = new Map<string, ExternalOrderFull>(); fail: ChannelError | null = null; calls: string[] = []; missed: unknown[] = [];
  async listListingIds() { return { ids: [], next: null, total: 0 }; }
  async getListings(ids: string[]): Promise<BulkResult> { this.calls.push(`items ${ids}`); if (this.fail) throw this.fail;
    const l: ExternalListingFull = { externalId: ids[0]!, title: "Anúncio", status: "active", subStatus: [], permalink: null, sellerId: ACCOUNT, listingType: null, logisticType: null, isFulfillment: false,
      userProductId: null, familyId: null, priceCents: 100, promoPriceCents: null, availableQuantity: 1, sellerSku: null, sellerCustomField: null, variations: [] };
    return { ok: [l], failed: [] }; }
  async getOrder(id: string) { this.calls.push(`order ${id}`); if (this.fail) throw this.fail; const o = this.orders.get(id); if (!o) throw new ChannelError("invalid_response", "x"); return o; }
  async searchOrders() { return { items: [], nextOffset: null, total: 0 }; }
  async getMissedNotifications() { return this.missed; }
}
const reader = new Reader();
const order = (id: string, status: string, min: number, seller = ACCOUNT): ExternalOrderFull => ({ externalOrderId: id, packId: null, status, statusDetail: null, tags: [], sellerId: seller,
  orderedAt: new Date("2026-11-12T10:00:00Z"), closedAt: null, updatedAt: new Date(Date.UTC(2026, 10, 12, 10, min)), shippingId: null, buyer: { id: "9", nickname: "C" },
  items: [{ externalItemId: "MLB1", externalVariationId: null, sellerSku: null, title: "x", quantity: 1, unitPriceCents: 100, saleFeeCents: null }] });

const prevClient = env.ML_CLIENT_ID;
beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  env.ML_CLIENT_ID = APP; env.ML_CHANNEL_MODE = "real";
  Mirror.setMirrorReaderForTests(reader);
  await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected", accountInfo: { id: ACCOUNT, nickname: "X", siteId: "MLB" },
    configEncrypted: encryptJson({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: ACCOUNT }) } });
});
beforeEach(async () => { N.setMlNotificationsEnabledForTests(true); reader.fail = null; reader.calls = []; N.resetMlNotificationLimitsForTests("10.0.0.1"); await db.webhookInbox.deleteMany({}); });
afterAll(async () => { N.setMlNotificationsEnabledForTests(null); Mirror.setMirrorReaderForTests(null); env.ML_CLIENT_ID = prevClient; await truncateAll(); await db.$disconnect(); });

describe("PR C — receber o aviso (nada do corpo é confiado; nenhuma chamada ao ML na requisição)", () => {
  it("DESLIGADO por padrão: o interruptor do código vem falso; desligado ⇒ 200 e descarta", async () => {
    expect(channelsConfig.mercadoLivre.notificationsEnabled).toBe(false);
    N.setMlNotificationsEnabledForTests(false);
    expect(await N.acceptMercadoLivreNotification(aviso(), { ip: "10.0.0.1" })).toEqual({ httpStatus: 200, stored: false, reason: "disabled" });
    expect(await db.webhookInbox.count()).toBe(0);
  });

  it("corpo grande (413), JSON inválido (400), tópico fora da lista e resource com caminho estranho (200, não grava)", async () => {
    expect((await N.acceptMercadoLivreNotification(aviso({ pad: "x".repeat(9000) }), { ip: null })).httpStatus).toBe(413);
    expect((await N.acceptMercadoLivreNotification("{nao é json", { ip: null })).httpStatus).toBe(400);
    expect((await N.acceptMercadoLivreNotification("[1,2]", { ip: null })).httpStatus).toBe(400);
    for (const resource of ["/orders/../users/me", "/orders/123?x=1", "https://evil.example/orders/1", "/users/123", "/orders/abc", "/items/../../oauth/token"])
      expect(await N.acceptMercadoLivreNotification(aviso({ resource }), { ip: null })).toMatchObject({ httpStatus: 200, stored: false, reason: "resource_shape" });
    expect(await N.acceptMercadoLivreNotification(aviso({ topic: "questions" }), { ip: null })).toMatchObject({ stored: false, reason: "topic_not_handled" });
    expect(await db.webhookInbox.count()).toBe(0);
    expect(reader.calls).toEqual([]);
  });

  it("user_id de OUTRA conta ou application_id de OUTRO app: gravado como 'ignored' e nunca processado", async () => {
    expect(await N.acceptMercadoLivreNotification(aviso({ user_id: 999, sent: "a" }), { ip: null })).toMatchObject({ stored: true, reason: "ignored" });
    expect(await N.acceptMercadoLivreNotification(aviso({ application_id: 777, sent: "b" }), { ip: null })).toMatchObject({ stored: true, reason: "ignored" });
    expect(await N.processMercadoLivreInboxTick()).toEqual({ processed: 0 });
    expect(reader.calls).toEqual([]);
    const rows = await db.webhookInbox.findMany({ orderBy: { receivedAt: "asc" } });
    expect(rows.map((r) => [r.status, r.error, r.signatureValid])).toEqual([["ignored", "user_id", false], ["ignored", "application_id", false]]);
  });

  it("a MESMA notificação 50×: uma linha só; só o mínimo é gravado (nada de cabeçalho, IP ou campo extra)", async () => {
    const r = await Promise.all(Array.from({ length: 50 }, () => N.acceptMercadoLivreNotification(aviso({ extra: "ignorar", buyer: { email: "x@y.com" } }), { ip: null })));
    expect(r.filter((x) => x.stored)).toHaveLength(1);
    expect(r.filter((x) => x.reason === "duplicate" || x.reason === "coalesced")).toHaveLength(49);   // repetição: pela chave única ou já coalescida (r228 M-4 a) — ambas descartam sem gravar
    const row = await db.webhookInbox.findFirstOrThrow();
    expect(Object.keys(row.body as object).sort()).toEqual(["application_id", "attempts", "resource", "sent", "topic", "user_id"]);
    expect(JSON.stringify(row)).not.toContain("x@y.com");
    expect(row.headers).toEqual({});
  });

  it("limite por IP confiável e TETO GLOBAL (vale mesmo sem IP confiável — M-5)", async () => {
    let limited = 0;
    for (let i = 0; i < 125; i++) if ((await N.acceptMercadoLivreNotification(aviso({ sent: `ip-${i}` }), { ip: "10.0.0.1" })).reason === "ip_limited") limited += 1;
    expect(limited).toBe(5);
    await db.webhookInbox.createMany({ data: Array.from({ length: N.ML_NOTIFICATION_GLOBAL_PER_MINUTE }, (_, i) => ({ provider: "mercado_livre", externalId: `g${i}`, headers: {}, body: {}, signatureValid: false })) });
    expect(await N.acceptMercadoLivreNotification(aviso({ sent: "depois-do-teto" }), { ip: null })).toMatchObject({ httpStatus: 200, stored: false, reason: "global_limited" });
  });
});

describe("PR C — processar (worker-ml): busca o recurso pela API e só confia nela", () => {
  it("fora de ordem (cancelado chega antes do pago): o espelho fica com o que a API diz agora", async () => {
    reader.orders.set("2000000001", order("2000000001", "cancelled", 30));
    await N.acceptMercadoLivreNotification(aviso({ sent: "1" }), { ip: null });
    // r228 M-4 (a): o 2º aviso do MESMO pedido é coalescido (uma releitura, com o estado de agora) — o resultado final é o mesmo
    expect(await N.acceptMercadoLivreNotification(aviso({ sent: "2" }), { ip: null })).toMatchObject({ reason: "coalesced" });
    expect(await N.processMercadoLivreInboxTick()).toMatchObject({ processed: 1 });
    expect((await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "2000000001" } })).status).toBe("cancelled");
    expect(await db.webhookInbox.count({ where: { status: "processed" } })).toBe(1);
  });

  it("pedido de OUTRO vendedor devolvido pela API: ignorado, nada gravado", async () => {
    reader.orders.set("2000000002", order("2000000002", "paid", 5, "4242"));
    await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000002", sent: "3" }), { ip: null });
    expect(await N.processMercadoLivreInboxTick()).toMatchObject({ ignored: 1 });
    expect(await db.marketplaceOrder.count({ where: { externalOrderId: "2000000002" } })).toBe(0);
  });

  it("ML fora do ar no job: fica na fila (sem perder) e volta depois; 429 respeita o Retry-After", async () => {
    reader.orders.set("2000000003", order("2000000003", "paid", 6));
    await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000003", sent: "4" }), { ip: null });
    reader.fail = new ChannelError("unavailable", "fora");
    expect(await N.processMercadoLivreInboxTick()).toMatchObject({ retried: 1 });
    const r1 = await db.webhookInbox.findFirstOrThrow({ where: { status: "received" } });
    expect(r1.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await N.processMercadoLivreInboxTick()).toEqual({ processed: 0 });                      // ainda esperando: nem chama
    reader.fail = new ChannelError("rate_limited", "429", 600);
    expect(await N.processMercadoLivreInboxTick({ now: new Date(Date.now() + 3_600_000) })).toMatchObject({ retried: 1 });
    const r2 = await db.webhookInbox.findFirstOrThrow({ where: { status: "received" } });
    expect(r2.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 3_600_000 + 590_000);
    reader.fail = null;
    expect(await N.processMercadoLivreInboxTick({ now: new Date(Date.now() + 7_200_000) })).toMatchObject({ processed: 1 });
  });

  it("muitas falhas seguidas ⇒ 'failed' (o poll de 10 min cobre — R-174); dois workers nunca pegam a mesma linha", async () => {
    await N.acceptMercadoLivreNotification(aviso({ resource: "/items/MLB77", topic: "items", sent: "5" }), { ip: null });
    reader.fail = new ChannelError("timeout", "t");
    for (let i = 0; i < 9; i++) await N.processMercadoLivreInboxTick({ now: new Date(Date.now() + (i + 1) * 3_600_000) });
    expect((await db.webhookInbox.findFirstOrThrow()).status).toBe("failed");
    reader.fail = null; await db.webhookInbox.deleteMany({});
    await N.acceptMercadoLivreNotification(aviso({ resource: "/items/MLB78", topic: "items", sent: "6" }), { ip: null });
    const [a, b] = await Promise.all([N.processMercadoLivreInboxTick(), N.processMercadoLivreInboxTick()]);
    expect([a, b].map((x) => ("processed" in x ? Number(x.processed) : 0)).reduce((acc: number, n: number) => acc + n, 0)).toBe(1);
    expect(reader.calls.filter((c) => c === "items MLB78")).toHaveLength(1);
  });

  it("avisos perdidos (missed_feeds) entram pelo MESMO caminho de validação", async () => {
    reader.missed = [JSON.parse(aviso({ resource: "/orders/2000000009", sent: "m1" })), JSON.parse(aviso({ resource: "/users/1", sent: "m2" })), "lixo"];
    expect(await N.pullMissedFeedsTick()).toEqual({ stored: 1, rejected: 2 });
  });
});

describe("r228 — correções da revisão forte do #229 (avisos forjados e dono do recurso)", () => {
  it("M-4 (d): o teto global conta também os 'ignored' (aviso forjado com ids errados) e vira sinal de operação", async () => {
    await db.webhookInbox.createMany({ data: Array.from({ length: N.ML_NOTIFICATION_GLOBAL_PER_MINUTE }, (_, i) => ({ provider: "mercado_livre", externalId: `forjado${i}`, headers: {}, body: {}, signatureValid: false, status: "ignored" })) });
    expect(await N.acceptMercadoLivreNotification(aviso({ user_id: 999, sent: "301" }), { ip: null })).toMatchObject({ stored: false, reason: "global_limited" });
  });

  it("M-4 (a): dois avisos do MESMO recurso (o 'sent' varia) ⇒ uma linha pendente só; depois de processada, um aviso novo entra", async () => {
    expect(await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000050", sent: "a" }), { ip: null })).toMatchObject({ stored: true });
    for (const sent of ["b", "c", "d"]) expect(await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000050", sent }), { ip: null })).toMatchObject({ stored: false, reason: "coalesced" });
    expect(await db.webhookInbox.count({ where: { status: "received" } })).toBe(1);
    await db.webhookInbox.updateMany({ data: { status: "processed" } });
    expect(await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000050", sent: "e" }), { ip: null })).toMatchObject({ stored: true });
  });

  it("M-4 (b): recurso que NÃO existe (404) falha de vez na 1ª tentativa (não é tentado 8 vezes)", async () => {
    await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000060", sent: "z" }), { ip: null });
    reader.fail = new ChannelError("not_found", "404");
    expect(await N.processMercadoLivreInboxTick()).toMatchObject({ failed: 1 });
    expect((await db.webhookInbox.findFirstOrThrow()).status).toBe("failed");
    expect(reader.calls).toHaveLength(1);
  });

  it("M-4 (c): com poucas fichas no balde, o ml-inbox PULA o tick (o poll e a renovação têm prioridade)", async () => {
    await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000070", sent: "y" }), { ip: null });
    await db.mlRateBucket.upsert({ where: { provider: "mercado_livre" }, update: { tokens: 3 }, create: { provider: "mercado_livre", tokens: 3, refilledAt: new Date() } });
    expect(await N.processMercadoLivreInboxTick()).toEqual({ skipped: "bucket_reserved" });
    expect(reader.calls).toEqual([]);
    await db.mlRateBucket.deleteMany({});
  });

  it("M-4 (e): retenção — linhas RESOLVIDAS do ML com mais de 14 dias saem; as pendentes, as recentes e as do Mercado Pago ficam", async () => {
    const velho = new Date(Date.now() - 20 * 86_400_000);
    await db.webhookInbox.createMany({ data: [
      { provider: "mercado_livre", externalId: "r1", headers: {}, body: {}, signatureValid: false, status: "processed", receivedAt: velho },
      { provider: "mercado_livre", externalId: "r2", headers: {}, body: {}, signatureValid: false, status: "ignored", receivedAt: velho },
      { provider: "mercado_livre", externalId: "r3", headers: {}, body: {}, signatureValid: false, status: "received", receivedAt: velho },
      { provider: "mercado_livre", externalId: "r4", headers: {}, body: {}, signatureValid: false, status: "processed" },
      { provider: "mercadopago", externalId: "r5", headers: {}, body: {}, signatureValid: true, receivedAt: velho },
    ] });
    expect(await N.purgeMercadoLivreInbox()).toEqual({ deleted: 2 });
    expect((await db.webhookInbox.findMany({ select: { externalId: true }, orderBy: { externalId: "asc" } })).map((x) => x.externalId)).toEqual(["r3", "r4", "r5"]);
  });

  it("B-1: recurso devolvido SEM o dono (sellerId ausente) NÃO é gravado — falha fechada ('seller_unknown')", async () => {
    reader.orders.set("2000000080", order("2000000080", "paid", 5, null as unknown as string));
    await N.acceptMercadoLivreNotification(aviso({ resource: "/orders/2000000080", sent: "x" }), { ip: null });
    expect(await N.processMercadoLivreInboxTick()).toMatchObject({ ignored: 1 });
    expect(await db.marketplaceOrder.count({ where: { externalOrderId: "2000000080" } })).toBe(0);
    expect((await db.webhookInbox.findFirstOrThrow()).error).toBe("seller_unknown");
  });

  it("o painel não conta os avisos forjados (ignored)", async () => {
    await N.acceptMercadoLivreNotification(aviso({ user_id: 999, sent: "painel" }), { ip: null });
    const { roles } = await import("@config/roles");
    const stats = await N.mercadoLivreNotificationStats({ id: "00000000-0000-4000-8000-00000000000f", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] });
    expect(stats.today).toBe(0);
  });
});
