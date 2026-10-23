/**
 * Conferência do delta do #102 (Revisor 2, `a517427`, comentário 6362606663) — escrito ANTES das correções (R-08_L4 §11):
 *  - ALTA-1 o worker não enxergava a pasta dos arquivos privados: "não existe" virava "apagado". A rodada de verdade RECUSA quando a pasta não
 *    existe ou quando nenhum dos arquivos conhecidos está nela; o compose monta a pasta no worker e no migrate;
 *  - MÉDIA-B a data de referência fiscal usava `updated_at` (o rastreio e a conciliação reescrevem): só datas de EVENTO; e o envio parado (pago,
 *    nunca entregue) não segura a guarda para sempre — vencida a guarda fiscal, só as pré-condições de DINHEIRO valem;
 *  - BAIXA-3 o teste não depende do ano real: a referência fiscal dos pedidos montados é exatamente a data escolhida;
 *  - BAIXA-4 a frase "não apaga nem exporta" aparece no painel do "Mudar a situação".
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";

type Out = { status: string; reason?: string; counts: Record<string, { done: number; deferred: number }> };
const R = async () => (await import("@/modules/privacy/privacy-retention.service")) as unknown as {
  runRetention: (o: Record<string, unknown>) => Promise<Out>; fiscalReferenceOf?: (orderId: string) => Promise<Date | null> };
const run = async (o: Record<string, unknown>) => (await R()).runRetention({ dbNow: o.now, ...o });
const mailer = new RecordingSender();
const snapName = async (id: string) => ((await db.order.findUniqueOrThrow({ where: { id } })).customerSnapshot as { name: string }).name;

/** pedido com TODAS as datas de evento num instante `at` (pedido, pagamento, transações, envio, rastreio) */
async function datedOrder(email: string, at: string, state: "delivered" | "shipped" = "delivered") {
  const cu = await customer(email);
  const o = await orderFor(cu, email, state);
  await db.$executeRaw`UPDATE orders SET placed_at = ${at}::timestamptz, paid_at = ${at}::timestamptz, shipped_at = ${at}::timestamptz,
    delivered_at = CASE WHEN status = 'delivered' THEN ${at}::timestamptz END WHERE id = ${o.orderId}::uuid`;
  await db.$executeRaw`UPDATE payments SET created_at = ${at}::timestamptz WHERE order_id = ${o.orderId}::uuid`;
  await db.$executeRaw`UPDATE payment_transactions SET occurred_at = ${at}::timestamptz WHERE payment_id IN (SELECT id FROM payments WHERE order_id = ${o.orderId}::uuid)`;
  await db.$executeRaw`UPDATE shipments SET created_at = ${at}::timestamptz, posted_at = ${at}::timestamptz,
    delivered_at = CASE WHEN delivered_at IS NOT NULL THEN ${at}::timestamptz END WHERE order_id = ${o.orderId}::uuid`;
  await db.$executeRaw`UPDATE shipment_tracking_events SET occurred_at = ${at}::timestamptz WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ${o.orderId}::uuid)`;
  return o;
}
/** o rastreio e a conciliação reescrevem `updated_at` "agora" (aqui: 20/12/2031, perto da rodada de 2032) — não é evento da venda */
async function touchedByJobs(orderId: string) {
  await db.$executeRaw`UPDATE shipments SET updated_at = '2031-12-20T12:00:00Z' WHERE order_id = ${orderId}::uuid`;
  await db.$executeRaw`UPDATE payments SET updated_at = '2031-12-20T12:00:00Z' WHERE order_id = ${orderId}::uuid`;
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests(mailer);
  process.env.PRIVACY_RETENTION = "on";
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = tmpdir();
});
afterAll(() => { setEmailSenderForTests(null); delete process.env.PRIVACY_RETENTION; });

describe("ALTA-1 — sem a pasta dos arquivos privados, a limpeza de verdade RECUSA (não conta 'não existe' como 'apagado')", () => {
  let quoteId = ""; let key = "";
  beforeAll(async () => {
    const q = await db.quote.create({ data: { name: "Foto", email: "alta1@exemplo.com", phone: "1", status: "expired", validUntil: new Date("2026-01-01T12:00:00Z") } });
    await db.$executeRaw`UPDATE quotes SET created_at = '2025-12-01T12:00:00Z', updated_at = '2026-01-01T12:00:00Z' WHERE id = ${q.id}::uuid`;
    key = `quotes/${q.id}/${randomUUID()}.jpg`;
    await getPrivateFileStorage().put(key, Buffer.from("foto"));
    await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: key, contentType: "image/jpeg", sizeBytes: 4 } });
    quoteId = q.id;
  });
  it("pasta inexistente (worker sem o volume): o que tem arquivo fica de fora e não muda (item 2 da conferência de cd142b2: rodada PARCIAL)", async () => {
    const r = await run({ now: new Date("2027-09-01T12:00:00Z"), privateRoot: path.join(tmpdir(), `nao-existe-${randomUUID()}`) });
    expect(r.status).toBe("partial");
    expect(r.reason).toMatch(/pasta dos arquivos/);
    expect((await db.quote.findUniqueOrThrow({ where: { id: quoteId } })).email).toBe("alta1@exemplo.com");
  });
  it("pasta vazia (outra pasta, volume errado): nenhum arquivo conhecido está nela → o que tem arquivo fica de fora", async () => {
    const r = await run({ now: new Date("2027-09-01T12:00:00Z"), privateRoot: mkdtempSync(path.join(tmpdir(), "privada-vazia-")) });
    expect(r.status).toBe("partial");
    expect(r.reason).toMatch(/nenhum dos/);
    expect(await getPrivateFileStorage().get(key)).not.toBeNull();
  });
  it("o ensaio não depende da pasta (só conta)", async () => {
    const r = await run({ now: new Date("2027-09-01T12:00:00Z"), dryRun: true, privateRoot: path.join(tmpdir(), `nao-existe-${randomUUID()}`) });
    expect(r.status).toBe("ok");
  });
  it("com a pasta certa, limpa (foto e linha)", async () => {
    await run({ now: new Date("2027-09-01T12:00:00Z") });
    expect(await getPrivateFileStorage().get(key)).toBeNull();
    expect(await db.quoteAttachment.count({ where: { quoteId } })).toBe(0);
  });
  it("compose: o worker e o migrate de produção montam a pasta privada; o worker da demonstração também", () => {
    const prod = readFileSync("docker-compose.prod.yml", "utf8").replace(/\r\n/g, "\n");
    const block = (src: string, s: string) => { const i = src.indexOf(`\n  ${s}:\n`); const rest = src.slice(i + s.length + 5); const j = rest.search(/\n {2}[a-z][\w-]*:\n|\n\S/); return rest.slice(0, j < 0 ? undefined : j); };
    for (const s of ["worker", "migrate"]) {
      expect(block(prod, s), `${s}: volume`).toContain('"private:/data/private"');
      expect(block(prod, s), `${s}: PRIVATE_UPLOAD_DIR`).toContain("PRIVATE_UPLOAD_DIR: /data/private");
    }
    const demo = readFileSync("docker-compose.demo.yml", "utf8").replace(/\r\n/g, "\n");
    expect(block(demo, "worker"), "demo worker: volume").toContain('"demo-private:/data/private"');
  });
});

describe("MÉDIA-B — referência fiscal só por datas de EVENTO; envio parado não segura a guarda para sempre", () => {
  let delivered: { orderId: string }; let stuck: { orderId: string };
  beforeAll(async () => {
    delivered = await datedOrder("fiscal-evento@exemplo.com", "2026-05-10T12:00:00Z");
    stuck = await datedOrder("fiscal-parado@exemplo.com", "2026-05-10T12:00:00Z", "shipped");   // pago e enviado, NUNCA entregue (extraviado)
    await touchedByJobs(delivered.orderId); await touchedByJobs(stuck.orderId);
  });
  it("BAIXA-3: a referência fiscal do pedido montado é exatamente a data escolhida (o teste não depende do ano real)", async () => {
    const { fiscalReferenceOf } = await R();
    expect(typeof fiscalReferenceOf).toBe("function");
    expect((await fiscalReferenceOf!(delivered.orderId))?.toISOString()).toBe("2026-05-10T12:00:00.000Z");
  });
  it("09/01/2032: o `updated_at` reescrito pelo rastreio/conciliação não segura o pedido; o envio parado também sai", async () => {
    await run({ now: new Date("2032-01-09T12:00:00Z") });
    expect(await snapName(delivered.orderId)).toBe("Cliente removido");
    expect(await snapName(stuck.orderId)).toBe("Cliente removido");
  });
  it("mas dinheiro em dúvida continua segurando (estorno desconhecido)", async () => {
    const o = await datedOrder("fiscal-duvida@exemplo.com", "2026-05-10T12:00:00Z", "shipped");
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    await db.paymentRefund.create({ data: { orderId: o.orderId, paymentId: pay.id, amountCents: 100, status: "unknown", mode: "gateway", reason: "adjustment",
      idempotencyKey: randomUUID(), createdAt: new Date("2026-05-11T12:00:00Z"), updatedAt: new Date("2026-05-11T12:00:00Z") } });
    await run({ now: new Date("2032-01-09T12:00:00Z") });
    expect(await snapName(o.orderId)).toBe("Cliente Teste");
  });
});

describe("BAIXA-4 — o painel do 'Mudar a situação' mostra que o botão não apaga nem exporta", () => {
  it("a tela usa o aviso completo (o compacto omite a linha do cliente)", () => {
    const page = readFileSync(path.join("src", "app", "(admin)", "admin", "privacidade", "page.tsx"), "utf8");
    expect(page.includes('<ImpactPanel action="privacy.request_status" compact'), "aviso compacto esconde a frase").toBe(false);
    expect(page.includes('<ImpactPanel action="privacy.request_status"'), "aviso do mudar a situação").toBe(true);
  });
});
