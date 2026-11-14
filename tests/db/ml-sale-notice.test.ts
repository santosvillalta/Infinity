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

describe("PR D — interruptor, teto, cancelamento e conteúdo", () => {
  it("interruptor DESLIGADO ou sem e-mail de avisos ⇒ nada; ligado por padrão (sem configuração)", async () => {
    const { mlSaleNoticesOn, setMlSaleNotices } = await import("@/modules/marketplace/ml-sale-notices.service");
    const { roles } = await import("@config/roles");
    const admin = { id: "00000000-0000-4000-8000-00000000000f", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
    await db.setting.deleteMany({ where: { key: "notifications.owner_ml_sales" } });
    expect(await mlSaleNoticesOn()).toBe(true);
    await setMlSaleNotices(admin, false);
    await Mirror.upsertMirrorOrder(channelId, O("9300000010", "paid"));
    expect(await notices()).toHaveLength(0);
    await setMlSaleNotices(admin, true);
    await db.setting.update({ where: { key: "notifications.owner_email" }, data: { value: "" } });
    await Mirror.upsertMirrorOrder(channelId, O("9300000011", "paid"));
    expect(await notices()).toHaveLength(0);
    await db.setting.update({ where: { key: "notifications.owner_email" }, data: { value: "dono@exemplo.com" } });
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: "notifications.owner_ml_sales" } })).toBe(2);
  });

  it("teto por hora: passou de N e-mails na hora, os seguintes não saem (ficam na tela) e a auditoria registra", async () => {
    const { channelsConfig } = await import("@config/channels");
    const cap = channelsConfig.mercadoLivre.saleNoticeMaxPerHour;
    for (let i = 0; i < cap + 2; i++) await Mirror.upsertMirrorOrder(channelId, O(String(9300000100 + i), "paid"));
    expect(await notices()).toHaveLength(cap);
    expect(await db.auditLog.count({ where: { action: "ml.sale_notice.capped" } })).toBeGreaterThanOrEqual(2);
  });

  it("cancelada DEPOIS de avisada ⇒ e-mail curto de cancelamento; cancelada sem aviso antes ⇒ nada", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9300000020", "paid"));
    await db.notificationDelivery.updateMany({ where: { template: "owner_ml_sale" }, data: { status: "sent" } });   // r231 B-1: o cancelamento só sai se o aviso da venda SAIU
    await Mirror.upsertMirrorOrder(channelId, O("9300000020", "cancelled"));
    expect((await notices("owner_ml_sale_cancelled")).map((x) => x.eventKey)).toEqual(["owner.ml_sale_cancelled:order:9300000020"]);
    await Mirror.upsertMirrorOrder(channelId, O("9300000021", "payment_required"));
    await Mirror.upsertMirrorOrder(channelId, O("9300000021", "cancelled"));
    expect(await notices("owner_ml_sale_cancelled")).toHaveLength(1);
  });

  it("o e-mail: itens, quantidade, valor, envio, apelido; NADA de dado pessoal do comprador; botão só para o painel", async () => {
    const { mlSaleNoticeEmail } = await import("@/modules/notifications/owner-notices");
    const { loadMlSaleView } = await import("@/modules/marketplace/ml-sale-notices.service");
    await Mirror.upsertMirrorOrder(channelId, O("9300000030", "paid", { packId: "9400000030" }));
    await Mirror.upsertMirrorOrder(channelId, O("9300000031", "paid", { packId: "9400000030" }));
    const row = await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9300000030" } });
    const v = await loadMlSaleView(row.id, "sale");
    expect(v).toMatchObject({ orderNumbers: ["9300000030", "9300000031"], packId: "9400000030", buyerNickname: "COMPRADOR1", totalCents: 79000 });
    const mail = mlSaleNoticeEmail(v!);
    expect(mail.subject).toMatch(/^Nova venda no Mercado Livre — Receiving Card DH7508 e mais 1 \(R\$\s790,00\)$/);
    for (const s of ["2 ×", "Receiving Card DH7508", "COMPRADOR1", "carrinho nº 9400000030", "venda nº 9300000030", "/admin/integracoes/mercado-livre/vendas"]) expect(mail.html + mail.text).toContain(s.replace("2 ×", "2"));
    expect(mail.html).not.toMatch(/href="https?:\/\/(?!infinityled|localhost)/);                  // nenhum link para fora do site
    // venda que deixou de valer antes do envio não sai como "nova venda"
    await db.marketplaceOrder.update({ where: { id: row.id }, data: { status: "cancelled" } });
    expect(await loadMlSaleView(row.id, "sale")).toBeNull();
  });

  it("LGPD: o comprador no espelho e no e-mail é só id + apelido, mesmo se o ML mandasse mais", async () => {
    const { mlSaleNoticeEmail } = await import("@/modules/notifications/owner-notices");
    const { loadMlSaleView } = await import("@/modules/marketplace/ml-sale-notices.service");
    await Mirror.upsertMirrorOrder(channelId, O("9300000040", "paid", { buyer: { id: "777", nickname: "APELIDO" } }));
    const row = await db.marketplaceOrder.findFirstOrThrow({ where: { externalOrderId: "9300000040" } });
    const mail = mlSaleNoticeEmail((await loadMlSaleView(row.id, "sale"))!);
    expect(mail.text).toContain("APELIDO");
    expect(mail.text).not.toContain("777");                                                         // nem o id interno do comprador
  });
});

describe("r231 — correções da rerrevisão (A-1, M-1, M-2, B-1) com remetente que CAPTURA o envio (como o Resend), não o console", () => {
  type Mail = { to: string; subject: string; text: string; html: string };
  const sent: Mail[] = [];
  const capture = { id: "resend", async send(m: Mail) { sent.push(m); return { id: "x" }; } };
  const failing = { id: "resend", async send() { throw new Error("smtp fora"); } };
  /** o job retry-notifications depois do prazo de espera: entrega o que venceu */
  const runDue = async (afterMs = 4 * 60_000) => { const { retryDeliveries } = await import("@/modules/notifications/deliveries.service"); return retryDeliveries(new Date(Date.now() + afterMs)); };
  const RAW = (id: number, packId: number | null, items: object[], status = "paid") => ({ id, ...(packId ? { pack_id: packId } : {}), status, date_created: new Date(Date.now() - 600_000).toISOString(),
    date_closed: new Date(Date.now() - 600_000).toISOString(), date_last_updated: new Date(Date.now() - 500_000).toISOString(), seller: { id: Number(ACCOUNT) }, buyer: { id: 555, nickname: "COMPRADOR1" }, order_items: items });
  const item = (id: string, title: string, q: number, price: number | undefined, fee = 1) => ({ item: { id, title }, quantity: q, ...(price != null ? { unit_price: price } : {}), sale_fee: fee });

  beforeEach(async () => { sent.length = 0; const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service"); setEmailSenderForTests(capture as never); });
  afterAll(async () => { const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service"); setEmailSenderForTests(null); });

  it("A-1 (P1): carrinho com 2 pedidos gravados em SEQUÊNCIA ⇒ NADA sai na hora; depois do prazo sai UM e-mail com o carrinho inteiro e o total certo", async () => {
    const { mapOrder } = await import("@/integrations/marketplace/mercadolivre/mercadolivre-mappers");
    await Mirror.upsertMirrorOrder(channelId, mapOrder(RAW(9600000001, 9700000001, [item("MLB1", "Receiving Card DH7508", 2, 197.5)]))!);
    expect(sent).toHaveLength(0);                                                       // não manda só o 1º pedido
    await Mirror.upsertMirrorOrder(channelId, mapOrder(RAW(9600000002, 9700000001, [item("MLB2", "Fonte 5V", 1, 50)]))!);
    expect(sent).toHaveLength(0);
    expect(await runDue(60_000)).toBeDefined();                                         // antes do prazo: ainda nada
    expect(sent).toHaveLength(0);
    await runDue();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain("445,00");
    expect(sent[0]!.text).toContain("Receiving Card DH7508"); expect(sent[0]!.text).toContain("Fonte 5V");
    expect(sent[0]!.text).toContain("carrinho nº 9700000001 (2 pedidos)");
  });

  it("M-1 (P2): item sem preço ⇒ o e-mail diz 'desconhecido' (assunto, total e aviso), nunca a soma parcial; a tela também (total E tarifa)", async () => {
    const { mapOrder } = await import("@/integrations/marketplace/mercadolivre/mercadolivre-mappers");
    await Mirror.upsertMirrorOrder(channelId, mapOrder(RAW(9600000010, null, [item("MLB1", "Receiving Card", 1, 197.5, 31.6), item("MLB2", "Fonte", 1, undefined, 5)]))!);
    await runDue();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain("total desconhecido"); expect(sent[0]!.subject).not.toContain("197,50");
    expect(sent[0]!.text).toContain("desconhecido"); expect(sent[0]!.text).toContain("confira o valor no Mercado Livre");
    // tela (M-1): tarifa também desconhecida — teste de tela sobre a linha da tarifa
    const src = (await import("node:fs")).readFileSync("src/app/(admin)/admin/integracoes/mercado-livre/vendas/page.tsx", "utf8");
    expect(src).toMatch(/o\.itemsGrossCents != null && o\.items\.every\(\(i\) => i\.saleFeeCents != null\)/);
    expect(src).toContain('"desconhecida"');
    const { listMirrorOrders } = await import("@/modules/marketplace/ml-mirror.service");
    const { roles } = await import("@config/roles");
    const rows = (await listMirrorOrders({ id: "00000000-0000-4000-8000-00000000000f", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] }, { days: 7, filter: "todas" })).rows;
    const r = rows.find((x) => x.externalOrderId === "9600000010")!;
    expect(r.itemsGrossCents).toBeNull();                                               // a tela mostra "desconhecido" no total e na tarifa
  });

  it("B-1 (P3): o aviso da venda NÃO saiu (envio falhou) e a venda foi cancelada ⇒ NÃO sai o e-mail de cancelamento", async () => {
    const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service");
    setEmailSenderForTests(failing as never);
    await Mirror.upsertMirrorOrder(channelId, O("9600000020", "paid"));
    await runDue();
    expect((await db.notificationDelivery.findFirstOrThrow({ where: { template: "owner_ml_sale" } })).status).not.toBe("sent");
    setEmailSenderForTests(capture as never);
    await Mirror.upsertMirrorOrder(channelId, O("9600000020", "cancelled"));
    expect(sent).toEqual([]);
    expect(await db.notificationDelivery.count({ where: { template: "owner_ml_sale_cancelled" } })).toBe(0);
  });

  it("cancelamento de venda JÁ avisada ⇒ e-mail curto na hora (venda simples)", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9600000030", "paid"));
    await runDue();
    expect(sent).toHaveLength(1);
    await Mirror.upsertMirrorOrder(channelId, O("9600000030", "cancelled"));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.subject).toBe("Venda cancelada no Mercado Livre — venda nº 9600000030");
    expect((await db.notificationDelivery.findFirstOrThrow({ where: { template: "owner_ml_sale_cancelled" } })).eventKey).toBe("owner.ml_sale_cancelled:order:9600000030");
  });

  it("M-2 (P9): cancelou UM pedido de um carrinho de 2 ⇒ 'os outros continuam valendo' (nunca 'não envie' o carrinho); cancelou os dois ⇒ e-mail de cada um, o último sem lista", async () => {
    await Mirror.upsertMirrorOrder(channelId, O("9600000040", "paid", { packId: "9700000040" }));
    await Mirror.upsertMirrorOrder(channelId, O("9600000041", "paid", { packId: "9700000040" }));
    await runDue();
    expect(sent).toHaveLength(1);
    await Mirror.upsertMirrorOrder(channelId, O("9600000041", "cancelled", { packId: "9700000040" }));
    const parcial = sent[1]!;
    expect(parcial.subject).toContain("Pedido cancelado"); expect(parcial.subject).toContain("9600000041");
    expect(parcial.text).toContain("Os outros continuam valendo"); expect(parcial.text).toContain("9600000040");
    expect(parcial.text).not.toMatch(/não envie/i);
    await Mirror.upsertMirrorOrder(channelId, O("9600000040", "cancelled", { packId: "9700000040" }));
    expect(sent[2]!.subject).toContain("Venda cancelada"); expect(sent[2]!.text).toMatch(/não envie/i);
    expect(sent[2]!.text).not.toContain("A carrinho");
  });
});
