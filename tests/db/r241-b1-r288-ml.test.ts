/**
 * R-241 B-1, acertos da r288 (M1) — venda do Mercado Livre cancelada com o aviso da venda "reservado".
 * Caso 7 da revisão: o e-mail "Nova venda" SAIU, a gravação de "enviado" não passou, o pedido foi cancelado 10 min depois.
 * Antes: o aviso de cancelamento só saía se a venda estivesse `sent` → nunca saía (o dono podia despachar).
 * Banco `_test`, serviços reais, e-mail em memória. Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import { encryptJson } from "@/lib/crypto";
import * as Mirror from "@/modules/marketplace/ml-mirror.service";
import type { ExternalOrderFull } from "@/modules/marketplace/ports/listing-mirror";
import { deliver, retryDeliveries } from "@/modules/notifications/deliveries.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";

const ACCOUNT = "123456789";
const CONNECTED_AT = new Date(Date.now() - 6 * 3600_000);
const MIN = 60_000;
const O = (id: string, status: string, o: Partial<ExternalOrderFull> = {}): ExternalOrderFull => {
  const at = o.orderedAt ?? new Date(Date.now() - 10 * MIN);
  return { externalOrderId: id, packId: null, status, statusDetail: null, tags: [], sellerId: ACCOUNT, orderedAt: at, closedAt: status === "paid" ? at : null,
    updatedAt: new Date(at.getTime() + (status === "cancelled" ? 120_000 : 60_000)), shippingId: "41", buyer: { id: "555", nickname: "COMPRADOR1" },
    items: [{ externalItemId: "MLB1", externalVariationId: null, sellerSku: "RCV-DH7508", title: "Receiving Card DH7508", quantity: 2, unitPriceCents: 19750, saleFeeCents: 3160 }], ...o };
};
const notices = (template = "owner_ml_sale") => db.notificationDelivery.findMany({ where: { template }, orderBy: { createdAt: "asc" } });
let channelId = "";
const sent: EmailMessage[] = [];
const sender = { id: "teste", isConfigured: () => true, send: async (m: EmailMessage) => { sent.push(m); return { id: null }; } };
const subjects = () => sent.map((m) => m.subject.slice(0, 22));

/** Banco que rejeita só a gravação de "enviado" (a falta de conexão livre depois do envio). */
const breakSent = async () => {
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r288ml_f() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'sem gravar'; END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS r288ml_g ON notification_deliveries`);
  await db.$executeRawUnsafe(`CREATE TRIGGER r288ml_g BEFORE UPDATE ON notification_deliveries FOR EACH ROW WHEN (NEW.status = 'sent') EXECUTE FUNCTION r288ml_f()`);
};
const unbreak = () => db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS r288ml_g ON notification_deliveries`);

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  env.ML_CHANNEL_MODE = "real";
  channelId = (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id;
  await db.integration.create({ data: { provider: "mercado_livre", kind: "channel", isEnabled: true, status: "connected",
    accountInfo: { id: ACCOUNT, nickname: "LOJA", siteId: "MLB", connectedAt: CONNECTED_AT.toISOString() },
    configEncrypted: encryptJson({ accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600_000).toISOString(), userId: ACCOUNT }) } });
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: "dono@exemplo.com" }, create: { key: "notifications.owner_email", value: "dono@exemplo.com", type: "string", group: "notifications", label: "x" } });
}, 180_000);
beforeEach(async () => {
  sent.length = 0; setEmailSenderForTests(sender as never);
  await db.notificationDelivery.deleteMany({}); await db.marketplaceOrderItem.deleteMany({}); await db.marketplaceOrder.deleteMany({});
});
afterEach(async () => { await unbreak(); });
afterAll(async () => { await unbreak(); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS r288ml_f()`); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-241 B-1 r288 M1 — cancelamento de venda do Mercado Livre cujo aviso saiu e não foi gravado", () => {
  it("caso 7: e-mail da venda saiu, 'enviado' não gravou, cancelada 10 min depois → o dono RECEBE o cancelamento", async () => {
    const t0 = Date.now();
    await Mirror.upsertMirrorOrder(channelId, O("9300000099", "paid"));
    const [n] = await notices(); expect(n).toBeTruthy();
    await breakSent();
    await db.notificationDelivery.update({ where: { id: n!.id }, data: { nextAttemptAt: new Date(t0 - MIN) } });          // já passou os 3 min de espera
    expect(await deliver(n!.id, { recordRetryMs: [10] })).toBe("sent");                                                    // saiu; a gravação caiu
    await unbreak();
    expect(sent).toHaveLength(1);
    expect((await notices())[0]).toMatchObject({ status: "pending", attempts: 1 });                                       // reservado, ainda "pendente"
    await retryDeliveries(new Date(t0 + 6 * MIN));                                                                         // o job não reenvia na hora
    expect(sent).toHaveLength(1);

    await Mirror.upsertMirrorOrder(channelId, O("9300000099", "cancelled", { updatedAt: new Date() }));                    // cancelada
    expect(await notices("owner_ml_sale_cancelled")).toHaveLength(1);                                                      // antes: 0 (nunca saía)
    expect(subjects().filter((s) => /cancelada/i.test(s))).toHaveLength(1);                                                // e SAIU o e-mail
    for (const m of [11, 61, 130]) await retryDeliveries(new Date(t0 + m * MIN));
    expect(subjects().filter((s) => /cancelada/i.test(s))).toHaveLength(1);                                                // uma só vez
    expect(subjects().filter((s) => /Nova venda/i.test(s)).length).toBeLessThanOrEqual(1);                                 // a venda não sai de novo (pedido cancelado não vira "nova venda")
  }, 60_000);

  it("ordem trocada: cancelamento ANTES de qualquer tentativa de envio da venda → nenhum dos dois e-mails (o dono nunca viu a venda)", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000100", "paid"));
    const [n] = await notices(); expect(n).toMatchObject({ attempts: 0 });
    await Mirror.upsertMirrorOrder(channelId, O("9300000100", "cancelled", { updatedAt: new Date() }));
    expect(await notices("owner_ml_sale_cancelled")).toHaveLength(0);
    await retryDeliveries(new Date(Date.now() + 10 * MIN));                                                                // a venda confere o pedido na hora e vê "cancelado"
    expect(sent).toHaveLength(0);
  }, 60_000);

  it("a tentativa da venda falhou por motivo conhecido de 'não enviado' (sem destinatário) → não manda cancelamento de venda que ninguém viu", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000101", "paid"));
    const [n] = await notices();
    await db.notificationDelivery.update({ where: { id: n!.id }, data: { status: "failed", lastError: "entity_missing", attempts: 1 } });
    await Mirror.upsertMirrorOrder(channelId, O("9300000101", "cancelled", { updatedAt: new Date() }));
    expect(await notices("owner_ml_sale_cancelled")).toHaveLength(0);
    expect(sent).toHaveLength(0);
  }, 60_000);

  it("regressão: venda enviada e gravada → cancelamento sai como antes", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000102", "paid"));
    const [n] = await notices();
    await db.notificationDelivery.update({ where: { id: n!.id }, data: { nextAttemptAt: new Date(Date.now() - MIN) } });
    expect(await deliver(n!.id)).toBe("sent");
    expect((await notices())[0]).toMatchObject({ status: "sent" });
    await Mirror.upsertMirrorOrder(channelId, O("9300000102", "cancelled", { updatedAt: new Date() }));
    expect(subjects().filter((s) => /cancelada/i.test(s))).toHaveLength(1);
  }, 60_000);
});
