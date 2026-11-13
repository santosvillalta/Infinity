/**
 * PR D — e-mail ao dono "Nova venda no Mercado Livre" (pedido do dono, 12/11/2026: "o mercado livre nao tem me avisado no momento que
 * eu tenho uma venda, entao quero que voce me envie notificação quando eu venda algo"). MERCADO_LIVRE_INTEGRACAO.md §22.
 * Disparo: quando o pedido do ML entra PAGO no espelho (aviso/webhook ou leitura periódica), independente do autoRegisterSales.
 * 1 e-mail por venda (o carrinho/pack_id agrupa), idempotente; nada para venda antiga ou da 1ª leitura; teto por hora; interruptor.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import { encryptJson } from "@/lib/crypto";
import * as Mirror from "@/modules/marketplace/ml-mirror.service";
import type { ExternalOrderFull } from "@/modules/marketplace/ports/listing-mirror";

const ACCOUNT = "123456789";
const CONNECTED_AT = new Date(Date.now() - 6 * 3600_000);
const O = (id: string, status: string, o: Partial<ExternalOrderFull> = {}): ExternalOrderFull => {
  const at = o.orderedAt ?? new Date(Date.now() - 10 * 60_000);
  return { externalOrderId: id, packId: null, status, statusDetail: null, tags: [], sellerId: ACCOUNT, orderedAt: at, closedAt: status === "paid" ? at : null,
    updatedAt: new Date(at.getTime() + (status === "cancelled" ? 120_000 : 60_000)), shippingId: "41", buyer: { id: "555", nickname: "COMPRADOR1" },
    items: [{ externalItemId: "MLB1", externalVariationId: null, sellerSku: "RCV-DH7508", title: "Receiving Card DH7508", quantity: 2, unitPriceCents: 19750, saleFeeCents: 3160 }], ...o };
};
const notices = (template = "owner_ml_sale") => db.notificationDelivery.findMany({ where: { template }, orderBy: { createdAt: "asc" } });
let channelId = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  env.ML_CHANNEL_MODE = "real";
  channelId = (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id;
  await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected",
    accountInfo: { id: ACCOUNT, nickname: "LOJA", siteId: "MLB", connectedAt: CONNECTED_AT.toISOString() },
    configEncrypted: encryptJson({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: ACCOUNT }) } });
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: "dono@exemplo.com" }, create: { key: "notifications.owner_email", value: "dono@exemplo.com", type: "string", group: "notifications", label: "x" } });
});
beforeEach(async () => { await db.notificationDelivery.deleteMany({}); await db.marketplaceOrderItem.deleteMany({}); await db.marketplaceOrder.deleteMany({}); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("PR D — quando dispara o e-mail de venda do ML", () => {
  it("venda PAGA nova (depois de conectar) ⇒ 1 aviso; a mesma venda lida de novo ⇒ continua 1", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000001", "paid"));
    await Mirror.upsertMirrorOrder(channelId, O("9300000001", "paid", { updatedAt: new Date() }));
    const n = await notices();
    expect(n).toHaveLength(1);
    expect(n[0]!.eventKey).toBe("owner.ml_sale:order:9300000001");
  });

  it("carrinho (pack_id) com 2 pedidos ⇒ 1 aviso só", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000002", "paid", { packId: "9400000001" }));
    await Mirror.upsertMirrorOrder(channelId, O("9300000003", "paid", { packId: "9400000001" }));
    expect((await notices()).map((x) => x.eventKey)).toEqual(["owner.ml_sale:pack:9400000001"]);
  });

  it("pedido ainda sem pagamento não avisa; avisa quando passa a pago", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000004", "payment_required"));
    expect(await notices()).toHaveLength(0);
    await Mirror.upsertMirrorOrder(channelId, O("9300000004", "paid", { updatedAt: new Date() }));
    expect(await notices()).toHaveLength(1);
  });

  it("venda ANTERIOR à conexão (1ª leitura) e venda velha achada tarde não disparam e-mail em massa", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000005", "paid", { orderedAt: new Date(CONNECTED_AT.getTime() - 3600_000) }));
    await Mirror.upsertMirrorOrder(channelId, O("9300000006", "paid", { orderedAt: new Date(Date.now() - 3 * 86_400_000) }));
    expect(await notices()).toHaveLength(0);
  });
});
