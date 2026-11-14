import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { getStock } from "@/modules/inventory/inventory.service";
import { applyMercadoLivreSales, getImportReport } from "@/modules/imports/imports.service";
import * as Mk from "@/modules/marketplace/marketplace.service";
import { ChannelError, type SalesChannelReader, type ExternalListing, type ExternalOrder, type Page } from "@/modules/marketplace/ports/sales-channel";
import { MercadoLivreChannel, type MlTokens } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import { encryptJson, decryptJson, maskSecret } from "@/lib/crypto";
import * as Conn from "@/modules/marketplace/ml-connection.service";
import { FixtureMercadoLivreAuth } from "@/integrations/marketplace/mercadolivre/fixture/fixture-ml";
import { memoryTokenStore } from "./helpers/fake-ml";
import { env } from "@config/env";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000f", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };

/** Leitor falso: controla páginas, erros e conta chamadas. Nenhum teste toca a API real. */
class FakeReader implements SalesChannelReader {
  id = "mercado_livre";
  configured = true;
  listingsPages: Page<ExternalListing>[] = [];
  ordersPages: Page<ExternalOrder>[] = [];
  failAt: { listings?: number; orders?: number } = {};
  error: ChannelError = new ChannelError("unavailable", "Mercado Livre indisponível no momento.");
  calls = { account: 0, listings: 0, orders: 0 };
  isConfigured() { return this.configured; }
  async getAccount() { this.calls.account += 1; if (!this.configured) throw new ChannelError("not_configured", "x"); return { id: "123", nickname: "INFINITYLED", siteId: "MLB", email: "conta@exemplo.com" }; }
  async listListings() {
    const page = this.calls.listings; this.calls.listings += 1;
    if (this.failAt.listings === page) throw this.error;
    return this.listingsPages[page] ?? { items: [], total: null, nextOffset: null };
  }
  async listOrders() {
    const page = this.calls.orders; this.calls.orders += 1;
    if (this.failAt.orders === page) throw this.error;
    return this.ordersPages[page] ?? { items: [], total: null, nextOffset: null };
  }
}
const fake = new FakeReader();
const listing = (id: string, sku: string | null, qty: number): ExternalListing => ({ externalId: id, title: `Anúncio ${id}`, sku, priceCents: 4975, promoPriceCents: null, availableQuantity: qty, status: "active", permalink: `https://produto.ml/${id}` });
const order = (id: string, dia: string, itens: { sku: string; qty: number; price: number; fee: number; ship: number }[]): ExternalOrder => ({
  externalOrderId: id, orderedAt: new Date(`${dia}T15:00:00-03:00`), status: "paid",
  items: itens.map((i, n) => ({ externalItemId: `MLB${n}`, sku: i.sku, title: "item", quantity: i.qty, unitPriceCents: Math.round(i.price * 100), feeCents: Math.round(i.fee * 100), shippingCents: Math.round(i.ship * 100) })),
});

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await db.productAlias.updateMany({ where: { status: "pending_confirmation" }, data: { status: "resolved" } });
  Mk.setChannelReaderForTests(fake);
  env.ML_CHANNEL_MODE = "real";   // o modo de TESTE do .env local (capturas) não vale aqui
  Mk.setMlLegacyReadForTests(true);   // a leitura antiga (desligada até o E1-b — r227 M-4) é o que esta suíte exercita
});
afterAll(async () => { Mk.setChannelReaderForTests(null); Mk.setMlLegacyReadForTests(null); await truncateAll(); await db.$disconnect(); });

describe("Etapa 20 — integração Mercado Livre (somente leitura)", () => {
  it("sem credenciais: estado 'não configurado', nunca simulado como conectado", async () => {
    fake.configured = false;
    const s = await Mk.getIntegrationStatus(admin);
    expect(s.state).toBe("not_configured");
    expect(s.account).toBeNull();
    await expect(Mk.syncListings(admin)).rejects.toThrow(ChannelError);
    await expect(Mk.previewOrdersFromApi(admin, new Date())).rejects.toThrow(/não configurado/i);
    // conectar sem ML_CLIENT_ID também é recusado (E1-a: não existe mais "colar token" — R-161)
    expect((Mk as Record<string, unknown>).connectMercadoLivre).toBeUndefined();
    await expect(Conn.startMercadoLivreConnect({ ...admin, sessionId: "00000000-0000-4000-8000-0000000000aa" })).rejects.toThrow(/não configurado/i);
    fake.configured = true;
  });

  it("token: cifrado no banco, renovado pelo refresh e nunca exposto em log/erro/auditoria", async () => {
    const tokens: MlTokens = { accessToken: "APP_USR-super-secreto", refreshToken: "TG-refresh-secreto", expiresAt: new Date(Date.now() - 1000).toISOString() };
    const cifrado = encryptJson(tokens);
    expect(Buffer.from(cifrado).toString("utf8")).not.toContain("APP_USR");
    expect(decryptJson<MlTokens>(cifrado)).toMatchObject({ accessToken: "APP_USR-super-secreto" });
    expect(maskSecret("APP_USR-super-secreto")).toBe("***21");

    // renovação: token expirado dispara refresh e salva o novo
    const store = memoryTokenStore(tokens);
    const chamadas: string[] = [];
    const channel = new MercadoLivreChannel(store, "client", "secret", (async (url: string, init?: RequestInit) => {
      chamadas.push(`${init?.method ?? "GET"} ${url}`);
      if (String(url).includes("/oauth/token")) return new Response(JSON.stringify({ access_token: "APP_USR-novo", refresh_token: "TG-novo", expires_in: 21600, user_id: 123 }), { status: 200 });
      return new Response(JSON.stringify({ id: 123, nickname: "INFINITYLED", site_id: "MLB" }), { status: 200 });
    }) as unknown as typeof fetch);
    const conta = await channel.getAccount();
    expect(conta).toMatchObject({ id: "123", nickname: "INFINITYLED" });
    expect(store.current!.accessToken).toBe("APP_USR-novo");
    expect(chamadas.some((c) => c.startsWith("POST https://api.mercadolibre.com/oauth/token"))).toBe(true);
    // token expirado sem refresh → erro claro, sem vazar segredo na mensagem
    const semRefresh = new MercadoLivreChannel(memoryTokenStore({ accessToken: "a", refreshToken: null, expiresAt: new Date(Date.now() - 1000).toISOString() }), "c", "s", (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch);
    await expect(semRefresh.getAccount()).rejects.toMatchObject({ kind: "reconnect_required" });
    await expect(semRefresh.getAccount()).rejects.not.toThrow(/APP_USR/);
  });

  it("conectar/desconectar grava token cifrado e audita sem o segredo", async () => {
    await expect(Conn.startMercadoLivreConnect({ ...atend, sessionId: "00000000-0000-4000-8000-0000000000aa" })).rejects.toThrow(ForbiddenError);
    const originalId = process.env.ML_CLIENT_ID; const originalSecret = process.env.ML_CLIENT_SECRET;
    process.env.ML_CLIENT_ID = "cid"; process.env.ML_CLIENT_SECRET = "csecret";
    // env é validado na carga do módulo: usamos o caminho direto do store para o restante da suíte
    await db.integration.upsert({ where: { provider: "mercado_livre" }, update: { configEncrypted: encryptJson({ accessToken: "APP_USR-token", refreshToken: "TG-1", expiresAt: new Date(Date.now() + 3600_000).toISOString() }), isEnabled: true, status: "connected" },
      create: { provider: "mercado_livre", kind: "channel", configEncrypted: encryptJson({ accessToken: "APP_USR-token", refreshToken: "TG-1", expiresAt: new Date(Date.now() + 3600_000).toISOString() }), isEnabled: true, status: "connected" } });
    const row = await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } });
    expect(Buffer.from(row.configEncrypted!).toString("utf8")).not.toContain("APP_USR");
    await Mk.disconnectMercadoLivre(admin);
    expect((await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } })).configEncrypted).toBeNull();
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "integration.disconnected" } });
    expect(JSON.stringify(log)).not.toContain("APP_USR");
    process.env.ML_CLIENT_ID = originalId; process.env.ML_CLIENT_SECRET = originalSecret;
  });

  it("status vem do BANCO (o painel não chama o ML ao abrir — §5.4) e falhas gravadas viram estado (não exceção)", async () => {
    Conn.setMercadoLivreAuthForTests(new FixtureMercadoLivreAuth());
    try {
      const tk = encryptJson({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: "123" });
      const conta = { id: "123", nickname: "INFINITYLED", siteId: "MLB" };
      await db.integration.upsert({ where: { provider: "mercado_livre" }, update: { configEncrypted: tk, isEnabled: true, status: "connected", accountInfo: conta },
        create: { provider: "mercado_livre", kind: "channel", isEnabled: true, configEncrypted: tk, status: "connected", accountInfo: conta } });
      const chamadas = fake.calls.account;
      const ok = await Mk.getIntegrationStatus(admin);
      expect(ok.state).toBe("connected");
      expect(ok.account).toMatchObject({ id: "123", nickname: "INFINITYLED" });
      expect(fake.calls.account).toBe(chamadas);                                 // nenhuma chamada ao ML
      for (const kind of ["rate_limited", "timeout", "unavailable", "invalid_response", "token_expired"] as const) {
        await db.integration.update({ where: { provider: "mercado_livre" }, data: { status: kind, lastError: "falhou" } });
        const s = await Mk.getIntegrationStatus(admin);
        expect(s.state).toBe(kind);
        expect(s.lastError).toBeTruthy();
      }
      await db.integration.update({ where: { provider: "mercado_livre" }, data: { status: "connected", lastError: null } });
    } finally { Conn.setMercadoLivreAuthForTests(null); }
  });

  it("anúncios: paginação, idempotência e nenhum estoque virtual virando estoque físico", async () => {
    fake.calls.listings = 0;
    fake.listingsPages = [
      { items: [listing("MLB1", "DH", 9999), listing("MLB2", "SEM-ALIAS-1", 10000)], total: 3, nextOffset: 50 },
      { items: [listing("MLB3", "P3.9", 9995)], total: 3, nextOffset: null },
    ];
    const r1 = await Mk.syncListings(admin, { pageSize: 50 });
    expect(r1.created).toBe(3); expect(r1.partial).toBe(false);
    expect(fake.calls.listings).toBe(2);                                  // duas páginas lidas
    const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
    const mlb1 = await db.marketplaceListing.findUniqueOrThrow({ where: { channelId_externalId: { channelId: channel.id, externalId: "MLB1" } } });
    expect(mlb1.externalStock).toBe(9999);
    expect(mlb1.productId).not.toBeNull();                                // vinculado pelo alias "DH"
    const mlb2 = await db.marketplaceListing.findUniqueOrThrow({ where: { channelId_externalId: { channelId: channel.id, externalId: "MLB2" } } });
    expect(mlb2.productId).toBeNull();                                    // sem alias: fica para revisão
    expect(mlb2.needsReview).toBe(true);
    expect(await db.productAlias.findUnique({ where: { alias: "SEM-ALIAS-1" } })).toBeNull(); // nenhum alias criado
    expect(await db.product.findFirst({ where: { sku: "SEM-ALIAS-1" } })).toBeNull();

    // estoque físico continua zero mesmo com 9999/10000 anunciados
    const dh = await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } });
    expect((await getStock(dh.id)).onHand).toBe(0);
    expect(await db.inventoryMovement.count()).toBe(0);
    // nenhum preço de site criado a partir do anúncio
    expect(await db.channelPrice.count({ where: { channel: { code: "site" } } })).toBe(0);

    // segunda leitura: atualiza, não duplica
    fake.calls.listings = 0;
    const r2 = await Mk.syncListings(admin, { pageSize: 50 });
    expect(r2.created).toBe(0); expect(r2.updated).toBe(3);
    expect(await db.marketplaceListing.count({ where: { channelId: channel.id, externalId: { startsWith: "MLB" } } })).toBe(3);
    expect(await db.auditLog.count({ where: { action: "integration.listings.synced" } })).toBe(2);
  });

  it("resposta parcial na paginação de anúncios preserva o que veio e reporta o erro", async () => {
    fake.calls.listings = 0;
    fake.listingsPages = [{ items: [listing("MLB9", "DH", 5)], total: 2, nextOffset: 50 }];
    fake.failAt.listings = 1; fake.error = new ChannelError("rate_limited", "Limite de requisições do Mercado Livre atingido. Tente em instantes.", 30);
    const r = await Mk.syncListings(admin, { pageSize: 50 });
    expect(r.partial).toBe(true);
    expect(r.lastError).toMatch(/Limite de requisições/);
    expect(r.created).toBe(1);                                            // a primeira página não é descartada
    expect((await db.integration.findUniqueOrThrow({ where: { provider: "mercado_livre" } })).status).toBe("rate_limited");
    fake.failAt = {};
  });

  it("pedidos: paginação, agrupamento -A/-B e entrega ao pipeline da Etapa 18 (prévia, sem aplicar)", async () => {
    fake.calls.orders = 0;
    fake.ordersPages = [
      { items: [order("9000000001", "2026-10-20", [{ sku: "DH", qty: 1, price: 197.5, fee: 35.55, ship: -0.99 }])], total: 2, nextOffset: 50 },
      { items: [order("9000000002", "2026-10-21", [{ sku: "DH", qty: 1, price: 197.5, fee: 30, ship: 12 }, { sku: "P3.9", qty: 2, price: 332.5, fee: 60, ship: 0 }])], total: 2, nextOffset: null },
    ];
    const pedidosAntes = await db.channelOrder.count();
    const r = await Mk.previewOrdersFromApi(admin, new Date("2026-10-01"), { pageSize: 50 });
    expect(fake.calls.orders).toBe(2);
    expect(r.rows).toBe(3);
    expect(r.counts).toMatchObject({ errors: 0, ordersNew: 2 });
    expect(await db.channelOrder.count()).toBe(pedidosAntes);             // prévia não aplica
    const rel = await getImportReport(admin, r.importId!);
    expect(rel.fileName).toContain("mercadolivre-api");
    // confirmação usa o pipeline existente
    await applyMercadoLivreSales(admin, r.importId!);
    const pedido = await db.channelOrder.findFirstOrThrow({ where: { externalOrderId: "9000000002" }, include: { items: true } });
    expect(pedido.items).toHaveLength(2);
    expect(pedido.items.map((i) => i.externalLineRef).sort()).toEqual(["-A", "-B"]);
    const negativo = await db.channelOrderItem.findFirstOrThrow({ where: { channelOrder: { externalOrderId: "9000000001" } } });
    expect(negativo.shippingCostCents).toBe(-99);                          // frete negativo preservado
    expect(negativo.unitPriceCents).toBe(19750);
    expect(negativo.marketplaceFeeCents).toBe(3555);
    expect(await db.auditLog.count({ where: { action: "integration.orders.read" } })).toBeGreaterThanOrEqual(1);
  });

  it("segunda leitura dos mesmos pedidos não duplica (idempotência do pipeline)", async () => {
    fake.calls.orders = 0;
    const antes = await db.channelOrder.count();
    const r = await Mk.previewOrdersFromApi(admin, new Date("2026-10-01"), { pageSize: 50 });
    expect(r.counts).toMatchObject({ ordersDuplicated: 2, ordersNew: 0 });
    const aplicado = await applyMercadoLivreSales(admin, r.importId!);
    expect(aplicado.created.channelOrders).toHaveLength(0);
    expect(aplicado.skipped.duplicated).toHaveLength(2);
    expect(await db.channelOrder.count()).toBe(antes);
  });

  it("pedido com SKU sem alias vira NEEDS_REVIEW e não entra", async () => {
    fake.calls.orders = 0;
    fake.ordersPages = [{ items: [order("9000000003", "2026-10-22", [{ sku: "SKU-DESCONHECIDO", qty: 1, price: 10, fee: 1, ship: 1 }])], total: 1, nextOffset: null }];
    const r = await Mk.previewOrdersFromApi(admin, new Date("2026-10-01"), { pageSize: 50 });
    expect(r.counts).toMatchObject({ errors: 1, ordersNew: 0 });
    const rel = await getImportReport(admin, r.importId!);
    expect(rel.rows.find((x) => x.status === "error")!.problem).toContain("NEEDS_REVIEW");
    await applyMercadoLivreSales(admin, r.importId!);
    expect(await db.channelOrder.findFirst({ where: { externalOrderId: "9000000003" } })).toBeNull();
    expect(await db.product.findFirst({ where: { sku: "SKU-DESCONHECIDO" } })).toBeNull();
  });

  it("erros da API: timeout, 401, 429, 5xx e JSON inválido viram ChannelError tipado", async () => {
    const store = memoryTokenStore({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString() });
    const resposta = (status: number, body = "{}") => new MercadoLivreChannel(store, "c", "s", (async () => new Response(body, { status })) as unknown as typeof fetch);
    await expect(resposta(401).getAccount()).rejects.toMatchObject({ kind: "token_expired" });
    await expect(resposta(403).getAccount()).rejects.toMatchObject({ kind: "unauthorized" });
    await expect(resposta(429).getAccount()).rejects.toMatchObject({ kind: "rate_limited" });
    await expect(resposta(500).getAccount()).rejects.toMatchObject({ kind: "unavailable" });
    await expect(resposta(200, "não é json").getAccount()).rejects.toMatchObject({ kind: "invalid_response" });
    await expect(resposta(200, "[]").getAccount()).rejects.toMatchObject({ kind: "invalid_response" }); // sem id
    const travado = new MercadoLivreChannel(store, "c", "s", (() => new Promise((_, rej) => setTimeout(() => rej(new Error("abort")), 5))) as unknown as typeof fetch);
    await expect(travado.getAccount()).rejects.toMatchObject({ kind: "timeout" });
  });

  it("RBAC: apenas integrations.write opera a integração", async () => {
    for (const fn of [() => Mk.getIntegrationStatus(atend), () => Mk.syncListings(atend), () => Mk.previewOrdersFromApi(atend, new Date()), () => Mk.disconnectMercadoLivre(atend), () => Mk.getIntegrationsOverview(atend)]) {
      await expect(fn()).rejects.toThrow(ForbiddenError);
    }
  });

  it("panorama das outras integrações reflete o estado real, sem expor segredo", async () => {
    const overview = await Mk.getIntegrationsOverview(admin);
    expect(overview.map((o) => o.provider).sort()).toEqual(["melhorenvio", "mercadopago", "resend", "storage"]);
    expect(overview.every((o) => typeof o.configured === "boolean")).toBe(true);
    expect(JSON.stringify(overview)).not.toMatch(/token|secret|key/i);
  });

  it("nenhuma chamada de escrita ao Mercado Livre existe no código", () => {
    const arquivos: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const full = join(dir, f);
      if (statSync(full).isDirectory()) { if (!full.includes("generated")) walk(full); } else if (full.endsWith(".ts") || full.endsWith(".tsx")) arquivos.push(full); } };
    walk("src");
    // r227 M-3: TODA a pasta do adapter do ML e todo arquivo que usa o HTTP dele (não só os que citam o host da API)
    const mlFiles = arquivos.filter((f) => f.replace(/\\/g, "/").includes("src/integrations/marketplace/mercadolivre/")
      || /mercadolivre-http|api\.mercadolibre\.com/.test(readFileSync(f, "utf8")));
    expect(mlFiles.length).toBeGreaterThanOrEqual(4);
    let postsTotal = 0;
    for (const f of mlFiles) {
      const src = readFileSync(f, "utf8");
      // o único POST permitido é o de /oauth/token (em mercadolivre-http.ts); nada de PUT/DELETE/PATCH nem POST em itens/pedidos
      expect(src, f).not.toMatch(/method:\s*["'`](PUT|DELETE|PATCH)["'`]/i);
      expect(src, f).not.toMatch(/\.(put|patch|delete)\s*\(/);
      const posts = [...src.matchAll(/method:\s*["'`]POST["'`]/gi)];
      if (posts.length) expect(f.replace(/\\/g, "/"), "POST só no HTTP do ML").toMatch(/mercadolivre-http\.ts$/);
      postsTotal += posts.length;
      expect(src).not.toMatch(/\/items\/\$\{[^}]+\}`?,\s*\{\s*method/);
      for (const k of ["pushPrice", "pushStock", "publishListing", "pauseListing"]) expect(src).not.toContain(k);
    }
    expect(postsTotal).toBe(1);
    // o HTTP do ML não expõe chamada crua: de fora, só `get` e `oauthToken`
    const http = readFileSync("src/integrations/marketplace/mercadolivre/mercadolivre-http.ts", "utf8");
    expect(http).toMatch(/private async raw\(/);
    expect(http).toMatch(/url !== `\$\{ML_API\}\/oauth\/token`/);
    // a porta não declara nenhum método de escrita
    const port = readFileSync("src/modules/marketplace/ports/sales-channel.ts", "utf8");
    for (const k of ["update", "create", "publish", "pause", "delete", "push"]) expect(port.toLowerCase()).not.toMatch(new RegExp(`${k}\\w*\\(`));
  });
});
