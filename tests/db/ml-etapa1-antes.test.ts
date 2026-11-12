/**
 * PROVA DO "ANTES" (CLAUDE.md, regra de segurança, item 1) — roda contra o código da `main` 6ca15ac8 e FALHA pelo motivo certo.
 * Depois da correção, os mesmos cenários vivem em `ml-oauth.test.ts` (R-158/R-159) e `ml-read-mirror.test.ts` (variações),
 * escritos sobre a API nova. Log em docs/evidence/ml-etapa1/before.log.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { encryptJson, decryptJson } from "@/lib/crypto";
import { MercadoLivreChannel, type MlTokens } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import { FakeMl } from "./helpers/fake-ml";

const PROVIDER = "mercado_livre";
/** o mesmo guarda-tokens da main (marketplace.service `tokenStore`, não exportado): lê e grava a linha cifrada */
const dbStore = { async load() { const r = await db.integration.findUnique({ where: { provider: PROVIDER } }); return r?.configEncrypted ? decryptJson<MlTokens>(r.configEncrypted) : null; },
  async save(t: MlTokens) { await db.integration.update({ where: { provider: PROVIDER }, data: { configEncrypted: encryptJson(t), status: "connected" } }); } };

beforeAll(async () => { await truncateAll(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("ANTES — Mercado Livre Etapa 1", () => {
  it("R-158: duas leituras com o token vencido renovam UMA vez só e as duas funcionam", async () => {
    const ml = new FakeMl();
    const t = ml.seedTokens();
    await db.integration.create({ data: { provider: PROVIDER, kind: "channel", isEnabled: true, status: "connected",
      configEncrypted: encryptJson({ accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: new Date(Date.now() - 1000).toISOString() }) } });
    const a = new MercadoLivreChannel(dbStore, "cid", "csecret", ml.fetch);
    const b = new MercadoLivreChannel(dbStore, "cid", "csecret", ml.fetch);   // o worker e o painel: dois processos
    const r = await Promise.allSettled([a.getAccount(), b.getAccount()]);
    expect(ml.refreshCalls()).toBe(1);
    expect(r.map((x) => x.status)).toEqual(["fulfilled", "fulfilled"]);
  });

  it("R-159: conta de outro site/ID não vira 'conectada'", async () => {
    // a main aceita qualquer token colado: não há conferência de site nem de conta esperada (ML_EXPECTED_USER_ID não existe)
    const { envSchema } = await import("@config/env");
    expect(Object.keys(envSchema.shape)).toContain("ML_EXPECTED_USER_ID");
  });

  it("anúncio com 2 variações vira 2 variações (não um item só)", async () => {
    const store = { async load() { return { accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: "123" }; }, async save() {} };
    const item = { id: "MLB1", title: "Receiving Card", price: 100, available_quantity: 7, status: "active", permalink: "https://x",
      variations: [{ id: 11, available_quantity: 3, price: 100, attribute_combinations: [{ id: "MODEL", value_name: "DH7508" }], attributes: [{ id: "SELLER_SKU", value_name: "RCV-DH7508" }] },
        { id: 12, available_quantity: 4, price: 100, attribute_combinations: [{ id: "MODEL", value_name: "DH7512" }], attributes: [] }] };
    const f = (async (u: string) => String(u).includes("/items/search") ? new Response(JSON.stringify({ results: ["MLB1"], paging: { total: 1 } }))
      : String(u).includes("/users/me") ? new Response(JSON.stringify({ id: 123, site_id: "MLB" }))
      : new Response(JSON.stringify([{ code: 200, body: item }]))) as unknown as typeof fetch;
    const ch = new MercadoLivreChannel(store, "c", "s", f);
    const page = await ch.listListings();
    const l = page.items[0] as unknown as { variations?: unknown[] };
    expect(l.variations).toHaveLength(2);
  });
});
