/**
 * Mercado Livre, Etapa 1 — PR E1-b "Ver anúncios e vendas no painel" (MERCADO_LIVRE_INTEGRACAO.md §6.3–§6.8 e §20). Só leitura.
 * Nenhum teste chama o ML real. O cenário "anúncio com variações vira um item só" falhava na main (docs/evidence/ml-etapa1/before.log).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { encryptJson } from "@/lib/crypto";
import * as Mirror from "@/modules/marketplace/ml-mirror.service";
import { MercadoLivreChannel } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import { mapBulk, mapItem, mapOrder } from "@/integrations/marketplace/mercadolivre/mercadolivre-mappers";
import { ChannelError } from "@/modules/marketplace/ports/sales-channel";
import type { BulkResult, ExternalListingFull, ExternalOrderFull, ListingMirrorReader, ScanCursor } from "@/modules/marketplace/ports/listing-mirror";
import { JOBS } from "@/jobs/runner";
import { memoryTokenStore } from "./helpers/fake-ml";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000f", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };

const item = (over: Record<string, unknown> = {}) => ({ id: "MLB1", title: "Receiving Card", price: 100, available_quantity: 7, status: "active", permalink: "https://produto.mercadolivre.com.br/MLB-1",
  listing_type_id: "gold_pro", shipping: { logistic_type: "cross_docking" }, attributes: [{ id: "SELLER_SKU", value_name: "RCV-DH7508" }], ...over });
const variacoes = [{ id: 11, available_quantity: 3, price: 100, attribute_combinations: [{ id: "MODEL", value_name: "DH7508" }], attributes: [{ id: "SELLER_SKU", value_name: "RCV-DH7508" }] },
  { id: 12, available_quantity: 4, price: 100, attribute_combinations: [{ id: "MODEL", value_name: "DH7512" }], attributes: [] }];

/** Leitor falso do espelho: controla páginas, falhas, demora e conta chamadas. */
class FakeMirror implements ListingMirrorReader {
  listings: ExternalListingFull[] = []; orders: ExternalOrderFull[] = []; hiddenFromSearch = new Set<string>();
  fail: ChannelError | null = null; delayMs = 0; calls = { ids: 0, bulk: 0, getOrder: 0, search: 0 };
  async listListingIds(): Promise<{ ids: string[]; next: ScanCursor | null; total: number | null }> {
    this.calls.ids += 1; if (this.fail) throw this.fail;
    return { ids: this.listings.map((l) => l.externalId), next: null, total: this.listings.length };
  }
  async getListings(ids: string[]): Promise<BulkResult> {
    this.calls.bulk += 1; if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    return { ok: this.listings.filter((l) => ids.includes(l.externalId)), failed: [] };
  }
  async getOrder(id: string) { this.calls.getOrder += 1; const o = this.orders.find((x) => x.externalOrderId === id); if (!o) throw new ChannelError("invalid_response", "x"); return o; }
  async searchOrders(_q?: { updatedFrom: Date; offset: number }): Promise<{ items: ExternalOrderFull[]; nextOffset: number | null; total: number | null }> { void _q; this.calls.search += 1; if (this.fail) throw this.fail; const items = this.orders.filter((o) => !this.hiddenFromSearch.has(o.externalOrderId)); return { items, nextOffset: null, total: items.length }; }
}
const fake = new FakeMirror();
const L = (id: string, o: Partial<ExternalListingFull> = {}): ExternalListingFull => ({ ...mapItem(item({ id }))!, ...o });
const O = (id: string, status: string, updatedMin: number, o: Partial<ExternalOrderFull> = {}): ExternalOrderFull => ({ externalOrderId: id, packId: null, status, statusDetail: null, tags: [],
  orderedAt: new Date("2026-11-12T10:00:00Z"), closedAt: status === "paid" ? new Date("2026-11-12T10:01:00Z") : null, updatedAt: new Date(Date.UTC(2026, 10, 12, 10, updatedMin)),
  shippingId: "41", buyer: { id: "555", nickname: "COMPRADOR1" },
  items: [{ externalItemId: "MLB1", externalVariationId: null, sellerSku: "RCV-DH7508", title: "Receiving Card", quantity: 1, unitPriceCents: 19750, saleFeeCents: 3160 }], ...o });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await db.productAlias.updateMany({ where: { status: "pending_confirmation" }, data: { status: "resolved" } });
  env.ML_CHANNEL_MODE = "real";
  Mirror.setMirrorReaderForTests(fake);
  await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected", accountInfo: { id: "123", nickname: "X", siteId: "MLB", connectedAt: "2026-11-12T00:00:00Z" },
    configEncrypted: encryptJson({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: "123" }) } });
});
beforeEach(async () => { fake.fail = null; fake.delayMs = 0; await db.marketplaceSyncState.deleteMany({}); });
afterAll(async () => { Mirror.setMirrorReaderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("E1-b — adapter: variações, /items/bulk, SELLER_SKU, scan, pedidos (sem ML real)", () => {
  const store = () => memoryTokenStore({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: "123" });
  it("anúncio com 2 variações vira 2 variações, lido por /items/bulk (nunca /items?ids=)", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => { urls.push(String(u));
      return String(u).includes("/items/search") ? new Response(JSON.stringify({ results: ["MLB1"], paging: { total: 1 } }))
        : new Response(JSON.stringify([{ status_code: 200, body: item({ variations: variacoes }) }])); }) as unknown as typeof fetch;
    const ch = new MercadoLivreChannel(store(), "c", "s", f);
    const ids = await ch.listListingIds({ mode: "offset", offset: 0 });
    const r = await ch.getListings(ids.ids);
    expect(r.ok[0]!.variations).toHaveLength(2);
    expect(r.ok[0]!.variations.map((v) => [v.externalVariationId, v.sellerSku, v.attributesLabel])).toEqual([["11", "RCV-DH7508", "DH7508"], ["12", null, "DH7512"]]);
    expect(urls.some((u) => u.includes("/items/bulk?ids=MLB1"))).toBe(true);
    expect(urls.some((u) => /\/items\?ids=/.test(u))).toBe(false);
    expect(urls.some((u) => u.includes("/users/me"))).toBe(false);                 // a conta vem do token guardado
  });

  it("SKU: SELLER_SKU é o oficial; seller_custom_field só reserva; os dois diferentes ⇒ divergência", () => {
    const a = mapItem(item({ attributes: [{ id: "SELLER_SKU", value_name: "P2.9" }], seller_custom_field: "P3.9" }))!;
    expect([a.sellerSku, a.sellerCustomField]).toEqual(["P2.9", "P3.9"]);
    const b = mapItem(item({ attributes: [], seller_custom_field: "SO-NO-CAMPO" }))!;
    expect(b.sellerSku).toBeNull();
  });

  it("/items/bulk com item que falha (status_code ≠ 200): o resto do lote vale; o que não veio entra em 'failed'", () => {
    const r = mapBulk([{ status_code: 200, body: item({ id: "MLB1" }) }, { status_code: 404, body: { id: "MLB2" } }, { code: 200, body: item({ id: "MLB9" }) }], ["MLB1", "MLB2", "MLB3"]);
    expect(r.ok.map((x) => x.externalId)).toEqual(["MLB1"]);                        // MLB9 não foi pedido: descartado
    expect(r.failed).toEqual([{ id: "MLB2", status: 404 }, { id: "MLB3", status: 0 }]);
  });

  it("Full, pausado e fechado: logística e situação guardadas; link de anúncio só do domínio do ML", () => {
    const full = mapItem(item({ shipping: { logistic_type: "fulfillment" }, status: "paused", sub_status: ["out_of_stock"], permalink: "https://evil.example/x" }))!;
    expect(full).toMatchObject({ isFulfillment: true, status: "paused", subStatus: ["out_of_stock"], permalink: null });
    expect(mapItem(item({ status: "closed" }))!.status).toBe("closed");
  });

  it("mais de 1.000 anúncios: passa de offset para scan com scroll_id; scroll vazio termina", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => { urls.push(String(u));
      if (String(u).includes("search_type=scan") && !String(u).includes("scroll_id")) return new Response(JSON.stringify({ results: ["MLB5"], scroll_id: "abc123" }));
      if (String(u).includes("scroll_id=abc123")) return new Response(JSON.stringify({ results: [], scroll_id: "abc124" }));
      return new Response(JSON.stringify({ results: Array.from({ length: 100 }, (_, i) => `MLB${1000 + i}`), paging: { total: 1500 } })); }) as unknown as typeof fetch;
    const ch = new MercadoLivreChannel(store(), "c", "s", f);
    const p1 = await ch.listListingIds({ mode: "offset", offset: 900 });
    expect(p1.next).toEqual({ mode: "scan", scrollId: null });
    const p2 = await ch.listListingIds(p1.next!);
    expect(p2).toMatchObject({ ids: ["MLB5"], next: { mode: "scan", scrollId: "abc123" } });
    expect((await ch.listListingIds(p2.next!)).next).toBeNull();
  });

  it("resposta parcial 206 vira 'indisponível' (nada de meia verdade gravada); 429 traz Retry-After", async () => {
    const r206 = new MercadoLivreChannel(store(), "c", "s", (async () => new Response(JSON.stringify({ id: 1 }), { status: 206 })) as unknown as typeof fetch);
    await expect(r206.getOrder("1")).rejects.toMatchObject({ kind: "unavailable" });
    const r429 = new MercadoLivreChannel(store(), "c", "s", (async () => new Response("{}", { status: 429, headers: { "retry-after": "120" } })) as unknown as typeof fetch);
    await expect(r429.getOrder("1")).rejects.toMatchObject({ kind: "rate_limited", retryAfterSeconds: 120 });
  });

  it("pedido: pack_id, item sem SKU, e do comprador SÓ id e apelido (LGPD)", () => {
    const o = mapOrder({ id: 2000000001, pack_id: 3000000001, status: "paid", date_created: "2026-11-12T10:00:00Z", date_last_updated: "2026-11-12T10:05:00Z",
      buyer: { id: 555, nickname: "COMPRADOR1", first_name: "Fulano", last_name: "De Tal", email: "x@y.com", phone: { number: "999" }, billing_info: { doc_number: "123" } },
      order_items: [{ item: { id: "MLB1", title: "x", variation_id: 11 }, quantity: 2, unit_price: 10.5, sale_fee: 1.2 }] })!;
    expect(o).toMatchObject({ externalOrderId: "2000000001", packId: "3000000001", items: [{ sellerSku: null, externalVariationId: "11", quantity: 2, unitPriceCents: 1050, saleFeeCents: 120 }] });
    expect(Object.keys(o.buyer!).sort()).toEqual(["id", "nickname"]);
    expect(JSON.stringify(o)).not.toMatch(/Fulano|x@y\.com|999|123"/);
  });
});

describe("E1-b — espelho no banco (ticks)", () => {
  it("anúncios: variações, vínculo só por alias RESOLVIDO, Full marcado; nada de produto/alias/estoque/preço criado; idempotente", async () => {
    fake.listings = [L("MLB1", { variations: mapItem(item({ variations: variacoes }))!.variations }), L("MLB2", { isFulfillment: true, logisticType: "fulfillment", sellerSku: "SEM-ALIAS-X" }),
      L("MLB3", { sellerSku: "P2.9", sellerCustomField: "P3.9" })];
    const antes = { produtos: await db.product.count(), aliases: await db.productAlias.count(), mov: await db.inventoryMovement.count(), precos: await db.channelPrice.count() };
    const r1 = await Mirror.mirrorListingsTick();
    expect(r1).toMatchObject({ created: 3, updated: 0, failed: 0, done: true });
    const ch = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    const mlb1 = await db.marketplaceListing.findUniqueOrThrow({ where: { channelId_externalId: { channelId: ch.id, externalId: "MLB1" } }, include: { variants: { orderBy: { variationKey: "asc" } } } });
    expect(mlb1.hasVariations).toBe(true);
    expect(mlb1.variants.map((v) => [v.variationKey, v.sellerSku, !!v.productId])).toEqual([["11", "RCV-DH7508", false], ["12", null, false]]);
    const mlb2 = await db.marketplaceListing.findUniqueOrThrow({ where: { channelId_externalId: { channelId: ch.id, externalId: "MLB2" } }, include: { variants: true } });
    expect(mlb2).toMatchObject({ logisticType: "fulfillment", productId: null, needsReview: true });
    expect(mlb2.variants[0]).toMatchObject({ variationKey: "", stockLocations: { fulfillment: true } });
    const mlb3 = await db.marketplaceListing.findUniqueOrThrow({ where: { channelId_externalId: { channelId: ch.id, externalId: "MLB3" } } });
    expect(mlb3).toMatchObject({ skuMismatch: true, needsReview: true });
    expect({ produtos: await db.product.count(), aliases: await db.productAlias.count(), mov: await db.inventoryMovement.count(), precos: await db.channelPrice.count() }).toEqual(antes);
    const r2 = await Mirror.mirrorListingsTick();
    expect(r2).toMatchObject({ created: 0, updated: 3 });
    expect(await db.marketplaceListingVariant.count({ where: { listing: { externalId: { in: ["MLB1", "MLB2", "MLB3"] } } } })).toBe(4);
  });

  it("vínculo pelo SELLER_SKU com alias resolvido; vínculo já feito NÃO é trocado por uma leitura nova", async () => {
    const alias = await db.productAlias.findFirstOrThrow({ where: { status: "resolved", productId: { not: null } } });
    fake.listings = [L("MLB4", { sellerSku: alias.alias })];
    await Mirror.mirrorListingsTick();
    const v = await db.marketplaceListingVariant.findFirstOrThrow({ where: { listing: { externalId: "MLB4" } } });
    expect(v).toMatchObject({ productId: alias.productId, needsReview: false });
    fake.listings = [L("MLB4", { sellerSku: "OUTRO-SKU-QUALQUER" })];
    await Mirror.mirrorListingsTick();
    expect((await db.marketplaceListingVariant.findFirstOrThrow({ where: { listing: { externalId: "MLB4" } } })).productId).toBe(alias.productId);
  });

  it("pedidos: carrinho (pack_id com 2 pedidos), item sem SKU, comprador mínimo; NADA no Financeiro (autoRegisterSales desligado)", async () => {
    const vendasAntes = await db.channelOrder.count();
    const daVariacao11 = [{ externalItemId: "MLB1", externalVariationId: "11", sellerSku: "RCV-DH7508", title: "Receiving Card", quantity: 1, unitPriceCents: 19750, saleFeeCents: 3160 }];
    fake.orders = [O("9100000001", "paid", 1, { packId: "9200000001", items: daVariacao11 }), O("9100000002", "paid", 2, { packId: "9200000001" }),
      O("9100000003", "paid", 3, { items: [{ externalItemId: "MLB77", externalVariationId: null, sellerSku: null, title: "CI Circuito Integrado", quantity: 1, unitPriceCents: 500, saleFeeCents: null }] })];
    const r = await Mirror.pollOrdersTick();
    expect(r).toMatchObject({ created: 3 });
    expect(await db.marketplaceOrder.count({ where: { packId: "9200000001" } })).toBe(2);
    const semSku = await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9100000003" }, include: { items: true } });
    expect(semSku.items[0]).toMatchObject({ sellerSku: null, variantId: null, saleFeeCents: null });
    expect(semSku.itemsGrossCents).toBe(500);
    expect(semSku).toMatchObject({ buyerShippingCents: null, sellerShippingCents: null, refundedCents: null });   // desconhecido ≠ zero (§5.8)
    expect(Object.keys(semSku.buyerRef as object).sort()).toEqual(["id", "nickname"]);
    expect(await db.channelOrder.count()).toBe(vendasAntes);
    const comVariante = await db.marketplaceOrderItem.findFirstOrThrow({ where: { order: { externalOrderId: "9100000001" } } });
    expect(comVariante.variantId).not.toBeNull();                                   // ligado à variação 11 do MLB1
  });

  it("fora de ordem: 'cancelado' gravado não volta para 'pago' com uma leitura mais VELHA; o cancelado escondido da busca aparece pela releitura", async () => {
    fake.orders = [O("9100000010", "paid", 10)];
    await Mirror.pollOrdersTick();
    // o ML cancelou (atualizado às 10:20) — a busca do vendedor esconde cancelados: só a releitura vê
    fake.orders = [O("9100000010", "cancelled", 20)]; fake.hiddenFromSearch.add("9100000010");
    await Mirror.pollOrdersTick();
    expect((await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9100000010" } })).status).toBe("cancelled");
    // chega uma leitura atrasada de "pago" (10:10): ignorada
    const ch = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    expect(await Mirror.upsertMirrorOrder(ch.id, O("9100000010", "paid", 10))).toBe("stale");
    expect((await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9100000010" } })).status).toBe("cancelled");
    fake.hiddenFromSearch.clear();
  });

  it("a mesma leitura 50× não duplica nada (idempotência)", async () => {
    const ch = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    const o = O("9100000020", "paid", 30);
    const r = await Promise.all(Array.from({ length: 50 }, () => Mirror.upsertMirrorOrder(ch.id, o)));
    expect(r.filter((x) => x === "created")).toHaveLength(1);
    expect(await db.marketplaceOrder.count({ where: { externalOrderId: "9100000020" } })).toBe(1);
    expect(await db.marketplaceOrderItem.count({ where: { order: { externalOrderId: "9100000020" } } })).toBe(1);
  });

  it("429 com Retry-After: grava next_attempt_at, o tick seguinte PULA (sem sleep) e nada se perde", async () => {
    fake.fail = new ChannelError("rate_limited", "x", 120);
    const r = await Mirror.pollOrdersTick();
    expect(r).toMatchObject({ error: "rate_limited", retryInSeconds: 120 });
    const st = await db.marketplaceSyncState.findFirstOrThrow();
    expect(st.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 100_000);
    fake.fail = null; const calls = fake.calls.search;
    expect(await Mirror.pollOrdersTick()).toEqual({ skipped: "waiting" });
    expect(fake.calls.search).toBe(calls);
    expect(await Mirror.pollOrdersTick({ now: new Date(Date.now() + 121_000) })).toMatchObject({ created: expect.any(Number) });
  });

  it("ML lento: o tick respeita o teto de tempo e não avança o cursor da página incompleta", async () => {
    fake.listings = Array.from({ length: 60 }, (_, i) => L(`MLB${5000 + i}`)); fake.delayMs = 120;
    const t0 = Date.now();
    const r = await Mirror.mirrorListingsTick({ maxMs: 100 });
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(r).toMatchObject({ done: false });
    const st = await db.marketplaceSyncState.findFirstOrThrow();
    expect(st.listingsCursor).toEqual({ mode: "offset", offset: 0 });
  });

  it("sem conexão ou com a conta errada: o tick não chama o ML", async () => {
    const calls = { ...fake.calls };
    const prev = env.ML_EXPECTED_USER_ID; env.ML_EXPECTED_USER_ID = "999";
    try { expect(await Mirror.pollOrdersTick()).toEqual({ skipped: "wrong_account" }); } finally { env.ML_EXPECTED_USER_ID = prev; }
    expect(fake.calls.search).toBe(calls.search);
  });

  it("A-1: os jobs do ML NÃO estão no laço do worker da loja (um ML lento não atrasa expire-reservations)", () => {
    expect(JOBS.map((j) => j.name).filter((n) => n.startsWith("ml-"))).toEqual([]);
  });

  it("dois worker-ml (deploy sobreposto) nunca rodam o mesmo job ao mesmo tempo; importar o ml-runner não sobe o worker", async () => {
    const { ML_JOBS } = await import("@/jobs/ml-runner");
    const { runWithLock } = await import("@/jobs/runner");
    expect(ML_JOBS.map((j) => j.name)).toEqual(["ml-inbox", "ml-token-refresh", "ml-orders-poll", "ml-listings-scan", "ml-missed-feeds", "ml-inbox-purge"]);
    expect(new Set([...ML_JOBS, ...JOBS].map((j) => j.lockKey)).size).toBe(ML_JOBS.length + JOBS.length);   // travas próprias
    fake.listings = [L("MLB6000")]; fake.delayMs = 400;
    const scan = ML_JOBS.find((j) => j.name === "ml-listings-scan")!;
    const [a, b] = await Promise.all([runWithLock(scan), runWithLock(scan)]);
    expect([a.status, b.status].sort()).toEqual(["ok", "skipped"]);
  });

  it("telas: listas do espelho com filtros e contagens (só leitura)", async () => {
    const a = await Mirror.listMirrorListings(admin, { filter: "divergencia" });
    expect(a.rows.every((r) => r.skuMismatch)).toBe(true);
    expect(a.counts.full).toBeGreaterThanOrEqual(1);
    const v = await Mirror.listMirrorOrders(admin, { days: 90, filter: "sem-produto", now: new Date("2026-11-13T00:00:00Z") });
    expect(v.rows.some((r) => r.externalOrderId === "9100000003")).toBe(true);
  });
});

describe("r228 — correções da revisão forte do #228", () => {
  const abertos = (ids: string[]) => ids.map((id, i) => O(id, "paid", 5 + i));

  it("M-1: pedido que dá 404/403 na releitura NÃO trava os outros: eles são relidos e o tick termina bem", async () => {
    await db.marketplaceOrderItem.deleteMany({}); await db.marketplaceOrder.deleteMany({});   // só estes 3 pedidos abertos existem
    fake.orders = abertos(["9500000001", "9500000002", "9500000003"]);
    await Mirror.pollOrdersTick();                                                       // grava os 3 como pagos
    await db.marketplaceOrder.updateMany({ where: { externalOrderId: { startsWith: "95" } }, data: { lastFetchedAt: new Date(Date.now() - 86_400_000) } });
    await db.marketplaceOrder.update({ where: { channelId_externalOrderId: { channelId: (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id, externalOrderId: "9500000001" } }, data: { lastFetchedAt: new Date(Date.now() - 2 * 86_400_000) } });
    // o primeiro da fila passa a dar 404; o segundo, 403; o terceiro foi cancelado no ML
    const original = fake.getOrder.bind(fake);
    fake.getOrder = async (id: string) => {
      if (id === "9500000001") throw new ChannelError("not_found", "404");
      if (id === "9500000002") throw new ChannelError("unauthorized", "403");
      return O(id, "cancelled", 40);
    };
    fake.hiddenFromSearch = new Set(["9500000001", "9500000002", "9500000003"]);
    const r = await Mirror.pollOrdersTick();
    fake.getOrder = original; fake.hiddenFromSearch.clear();
    expect(r).toMatchObject({ rereadFailed: 2, reread: 1, updated: 1 });
    expect((await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9500000003" } })).status).toBe("cancelled");
    expect((await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } })).status).toBe("connected");   // a conexão NÃO vira erro
  });

  it("M-1: falha do CANAL (limite/fora do ar) na releitura continua parando o tick e gravando a espera", async () => {
    fake.orders = abertos(["9500000010"]);
    await Mirror.pollOrdersTick();
    await db.marketplaceSyncState.updateMany({ data: { nextAttemptAt: null } });
    const original = fake.getOrder.bind(fake);
    fake.getOrder = async () => { throw new ChannelError("rate_limited", "429", 120); };
    const r = await Mirror.pollOrdersTick();
    fake.getOrder = original;
    expect(r).toMatchObject({ error: "rate_limited", retryInSeconds: 120 });
  });

  it("M-2: o tick corta no meio (teto de tempo) ⇒ a busca CONTINUA do mesmo ponto e a venda da 2ª página, mais antiga, NÃO se perde", async () => {
    const velha = O("9500000020", "paid", 3);     // atualizada às 10:03
    const nova = O("9500000021", "paid", 50);     // atualizada às 10:50 (1ª página, maior que a da 2ª)
    const pages = [{ items: [nova], nextOffset: 50, total: 2 }, { items: [velha], nextOffset: null, total: 2 }];
    const calls: number[] = [];
    const original = fake.searchOrders.bind(fake);
    fake.searchOrders = async (q: { updatedFrom: Date; offset: number }) => { calls.push(q.offset); if (q.offset === 0) await new Promise((r) => setTimeout(r, 150)); return pages[q.offset === 0 ? 0 : 1]!; };
    await Mirror.pollOrdersTick({ maxMs: 100 });                                   // só chega a ler a 1ª página
    let st = await db.marketplaceSyncState.findFirstOrThrow();
    expect(st.ordersOffset).toBe(50);
    expect(st.ordersFrom).not.toBeNull();
    expect(await db.marketplaceOrder.count({ where: { externalOrderId: "9500000020" } })).toBe(0);
    const from1 = st.ordersFrom!.getTime();
    await Mirror.pollOrdersTick();                                                  // continua da 2ª página, com o MESMO `from`
    fake.searchOrders = original;
    expect(calls).toEqual([0, 50]);
    expect(await db.marketplaceOrder.count({ where: { externalOrderId: "9500000020" } })).toBe(1);
    st = await db.marketplaceSyncState.findFirstOrThrow();
    expect([st.ordersFrom, st.ordersOffset]).toEqual([null, null]);                 // busca terminada
    expect(from1).toBeGreaterThan(0);
  });

  it("M-3: item sem preço válido ⇒ total e tarifa DESCONHECIDOS (null), nunca a soma só dos itens que vieram", async () => {
    const o = mapOrder({ id: 9500000030, status: "paid", date_created: "2026-11-12T10:00:00Z", date_last_updated: "2026-11-12T10:05:00Z", buyer: { id: 1, nickname: "X" },
      order_items: [{ item: { id: "MLB1", title: "A" }, quantity: 1, unit_price: 100, sale_fee: 10 }, { item: { id: "MLB2", title: "B" }, quantity: 2 /* sem unit_price */, sale_fee: 5 }] })!;
    expect(o.itemsIncomplete).toBe(true);
    expect(o.items).toHaveLength(1);
    const ch = (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id;
    await Mirror.upsertMirrorOrder(ch, o);
    const row = await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9500000030" } });
    expect(row.itemsGrossCents).toBeNull();
    const ok = mapOrder({ id: 9500000031, status: "paid", date_created: "2026-11-12T10:00:00Z", order_items: [{ item: { id: "MLB1", title: "A" }, quantity: 1, unit_price: 100 }] })!;
    expect(ok.itemsIncomplete).toBe(false);
  });

  it("M-3: a tela diz 'desconhecido' no total e na tarifa quando faltar item", async () => {
    const src = (await import("node:fs")).readFileSync("src/app/(admin)/admin/integracoes/mercado-livre/vendas/page.tsx", "utf8");
    expect(src).toContain('"desconhecido"');
    expect(src).toMatch(/itemsGrossCents != null/);
  });

  it("B-4: a pré-condição de LGPD vale ANTES DE CONECTAR a conta (o 'Ler agora' também grava o comprador) — está no guia e no plano", async () => {
    const plano = (await import("node:fs")).readFileSync("docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md", "utf8");
    expect(plano).toContain("**antes de conectar a conta**");
    expect(plano).toContain("apelido do comprador");
  });
});
