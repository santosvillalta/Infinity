/**
 * Revisão do #102 (Revisor 2, `fd737f9`, comentário 6361487328) — escrito ANTES das correções (R-08_L4 §10):
 *  - M-1 corte fiscal pela data MAIS TARDIA do pedido (pagamento, nota, estorno, entrega…), também no comprador sem conta;
 *  - M-2 trava do job própria (nenhuma chave de advisory lock repetida em `src/`);
 *  - M-3 chave PRIVACY_RETENTION: o padrão é ENSAIO (não apaga); só `on` apaga; a prontidão avisa;
 *  - M-4 "Atendido" de exclusão/cópia só com o registro do comando;
 *  - M-5 backup não observado (listagem falhou) nunca é "pronto";
 *  - baixas: arquivo só depois da reconferência sob a trava, lista de fora exportada sempre, erro de um item não para a rodada, banco
 *    restaurado sem reaplicar → recusa, teto de tempo curto, IP indisponível não vira o balde, IP nos 3 jeitos de entrar, prazo/data no painel.
 */
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser } from "./helpers/stage26";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Auth from "@/modules/customers/customer-auth.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { runReadiness } from "@/modules/ops/readiness";
import { hashPassword } from "@/lib/password";
import type { SessionUser } from "@/modules/auth/rbac";

type Opts = Record<string, unknown> & { now?: Date; dbNow?: Date; dryRun?: boolean };
type Out = { status: string; reason?: string; dryRun: boolean; counts: Record<string, { done: number; deferred: number; remaining: number; errors?: number }> };
const R = async () => (await import("@/modules/privacy/privacy-retention.service")) as unknown as {
  runRetention: (o: Opts) => Promise<Out>; retentionCutoffs: (now: Date) => Record<string, Date>; RETENTION: Record<string, number> };
const Q = async () => (await import("@/modules/privacy/privacy-requests.service")) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
const job = async () => (await import("@/jobs/privacy-retention")) as unknown as { run: () => Promise<{ status: string; mode?: string; counts?: Out["counts"] }> };

const ANON_RE = /^removido-[0-9a-f]{24}@anonimizado\.invalid$/;
const DAY = 86_400_000;
const mailer = new RecordingSender();
const run = async (o: Opts) => (await R()).runRetention({ dbNow: o.now, ...o });
let adm: SessionUser;

/** pedido entregue com TODAS as datas dele num instante (`at`), para o corte fiscal depender só do que o teste mexer */
async function datedOrder(email: string, at: string) {
  const cu = await customer(email);
  const o = await orderFor(cu, email, "delivered");
  await db.$executeRaw`UPDATE orders SET placed_at = ${at}::timestamptz, paid_at = ${at}::timestamptz, shipped_at = ${at}::timestamptz, delivered_at = ${at}::timestamptz WHERE id = ${o.orderId}::uuid`;
  await db.$executeRaw`UPDATE payments SET created_at = ${at}::timestamptz, updated_at = ${at}::timestamptz WHERE order_id = ${o.orderId}::uuid`;
  await db.$executeRaw`UPDATE shipments SET posted_at = ${at}::timestamptz, delivered_at = ${at}::timestamptz, created_at = ${at}::timestamptz WHERE order_id = ${o.orderId}::uuid`;
  // BAIXA-3 da conferência do #102: as transações e o rastreio também (senão a data real do teste entraria na referência fiscal)
  await db.$executeRaw`UPDATE payment_transactions SET occurred_at = ${at}::timestamptz WHERE payment_id IN (SELECT id FROM payments WHERE order_id = ${o.orderId}::uuid)`;
  await db.$executeRaw`UPDATE shipment_tracking_events SET occurred_at = ${at}::timestamptz WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ${o.orderId}::uuid)`;
  return { ...o, customerId: cu };
}
const snapName = async (id: string) => ((await db.order.findUniqueOrThrow({ where: { id } })).customerSnapshot as { name: string }).name;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  adm = await staffUser("admin", "adm-l4r@exemplo.com", "Administração L4R");
  setEmailSenderForTests(mailer);
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = (await import("node:os")).tmpdir();
});
afterAll(() => { setEmailSenderForTests(null); delete process.env.PRIVACY_RETENTION; delete process.env.CUSTOMER_LOGIN_IP_LOG; });

describe("M-1 — corte fiscal pela data MAIS TARDIA do pedido", () => {
  let late: { orderId: string }; let nye: { orderId: string };
  beforeAll(async () => {
    process.env.PRIVACY_RETENTION = "on";
    // pedido em 30/12/2026, pago em 02/01/2027, nota em 03/01/2027, estorno concluído em 15/03/2027 → guarda até 31/12/2032
    late = await datedOrder("fiscal-tardio@exemplo.com", "2026-12-30T15:00:00Z");
    await db.$executeRaw`UPDATE orders SET paid_at = '2027-01-02T12:00:00Z' WHERE id = ${late.orderId}::uuid`;
    const docKey = `documents/${late.orderId}/${randomUUID()}.pdf`;
    await getPrivateFileStorage().put(docKey, Buffer.from("%PDF"));   // ALTA-1: o arquivo existe na pasta (a rodada confere)
    await db.orderDocument.create({ data: { orderId: late.orderId, kind: "nfe_danfe", title: "Nota", storageKey: docKey, contentType: "application/pdf", sizeBytes: 13, source: "test_fixture", issuedAt: new Date("2027-01-03T12:00:00Z"),
      createdAt: new Date("2027-01-03T12:00:00Z") } });   // item 1 da conferência de cd142b2: sem isto, a data real entraria (o teste quebraria em 2028)
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: late.orderId } });
    await db.paymentRefund.create({ data: { orderId: late.orderId, paymentId: pay.id, amountCents: 100, status: "succeeded", mode: "gateway", reason: "adjustment", idempotencyKey: randomUUID(),
      completedAt: new Date("2027-03-15T12:00:00Z"), effectsAppliedAt: new Date("2027-03-15T12:00:00Z"), createdAt: new Date("2027-03-15T12:00:00Z") } });
    // pedido às 23h30 de 31/12/2026 em Brasília (02h30 de 01/01/2027 em UTC): é venda de 2026 → sai a partir de 2032
    nye = await datedOrder("fiscal-reveillon@exemplo.com", "2027-01-01T02:30:00Z");
  });
  it("a referência fiscal de cada pedido é exatamente a data montada (nenhuma data real entra: o teste não depende do ano)", async () => {
    const { fiscalReferenceOf } = (await R()) as unknown as { fiscalReferenceOf: (id: string) => Promise<Date | null> };
    expect((await fiscalReferenceOf(late.orderId))?.toISOString()).toBe("2027-03-15T12:00:00.000Z");
    expect((await fiscalReferenceOf(nye.orderId))?.toISOString()).toBe("2027-01-01T02:30:00.000Z");
  });
  it("09/01/2032: o pedido com pagamento/nota/estorno em 2027 FICA; o da virada (2026 em Brasília) sai", async () => {
    await run({ now: new Date("2032-01-09T12:00:00Z") });
    expect(await snapName(late.orderId)).toBe("Cliente Teste");
    expect(await snapName(nye.orderId)).toBe("Cliente removido");
  });
  it("09/01/2033: o pedido de 2027 (pela data mais tardia) sai", async () => {
    await run({ now: new Date("2033-01-09T12:00:00Z") });
    expect(await snapName(late.orderId)).toBe("Cliente removido");
  });
  it("comprador sem conta com estorno concluído no ano seguinte: fica até a guarda vencer pela data do estorno", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    const p = await placeOrder(t, null, { name: "Sem Conta Fiscal", email: "sem-conta-fiscal@exemplo.com", phone: "11933334444",
      address: { zip: "04567-000", street: "Rua", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
    const { customerId } = await db.order.findUniqueOrThrow({ where: { id: p.orderId }, select: { customerId: true } });
    await db.$executeRaw`UPDATE orders SET status = 'refunded', placed_at = '2030-06-01T12:00:00Z', paid_at = '2030-06-01T12:00:00Z' WHERE id = ${p.orderId}::uuid`;
    const pay = await db.payment.create({ data: { orderId: p.orderId, gateway: "teste", method: "pix", status: "refunded", amountCents: 100, externalId: `ext-${p.orderId}` } });
    await db.$executeRaw`UPDATE payments SET created_at = '2030-06-01T12:00:00Z', updated_at = '2030-06-01T12:00:00Z' WHERE id = ${pay.id}::uuid`;
    await db.paymentRefund.create({ data: { orderId: p.orderId, paymentId: pay.id, amountCents: 100, status: "succeeded", mode: "gateway", reason: "adjustment", idempotencyKey: randomUUID(),
      completedAt: new Date("2031-02-10T12:00:00Z"), effectsAppliedAt: new Date("2031-02-10T12:00:00Z"), createdAt: new Date("2031-02-10T12:00:00Z"), updatedAt: new Date("2031-02-10T12:00:00Z") } });
    await db.$executeRaw`UPDATE payments SET refund_effects_due_at = NULL WHERE id = ${pay.id}::uuid`;   // efeitos do estorno já aplicados (senão o L2 adia, com razão)
    await db.$executeRaw`UPDATE customers SET created_at = '2030-06-01T12:00:00Z', updated_at = '2030-06-01T12:00:00Z' WHERE id = ${customerId}::uuid`;
    const { fiscalReferenceOf } = (await R()) as unknown as { fiscalReferenceOf: (id: string) => Promise<Date | null> };
    expect((await fiscalReferenceOf(p.orderId))?.toISOString(), "nenhuma data real (o teste não depende do ano)").toBe("2031-02-10T12:00:00.000Z");
    await run({ now: new Date("2036-01-09T12:00:00Z") });   // pela data do PEDIDO (2030) já sairia; pelo estorno (2031) fica
    expect((await db.customer.findUniqueOrThrow({ where: { id: customerId } })).deletedAt).toBeNull();
    await run({ now: new Date("2037-01-09T12:00:00Z") });
    expect((await db.customer.findUniqueOrThrow({ where: { id: customerId } })).email).toMatch(ANON_RE);
  });
});

describe("M-2 — nenhuma chave de trava (advisory lock) repetida em src/", () => {
  it("as chaves numéricas são únicas e a do job não é a da varredura de alertas (22_021)", async () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) { if (n !== "__tests__" && n !== "generated") walk(f); } else if (/\.tsx?$/.test(n)) files.push(f); } };
    walk("src");
    const keys: [string, number][] = [];
    for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/(?:LOCK\w*|lockKey)\s*[:=]\s*(\d[\d_]*)\b/g)) keys.push([f, Number(m[1]!.replace(/_/g, ""))]);
    const seen = new Map<number, string>(); const dup: string[] = [];
    for (const [f, k] of keys) { if (seen.has(k)) dup.push(`${k}: ${seen.get(k)} × ${f}`); else seen.set(k, f); }
    expect(dup, "chaves de trava repetidas").toEqual([]);
    expect((await import("@/jobs/privacy-retention")).PRIVACY_RETENTION_LOCK).not.toBe(22_021);
    expect(keys.length).toBeGreaterThan(14);
  });
});

describe("M-3 — PRIVACY_RETENTION: o padrão é ENSAIO; só `on` apaga", () => {
  let q = "";
  beforeAll(async () => {
    const r = await db.quote.create({ data: { name: "Chave", email: "chave-l4@exemplo.com", phone: "1", status: "expired", validUntil: new Date(Date.now() - 400 * DAY) } });
    await db.$executeRaw`UPDATE quotes SET created_at = now() - interval '420 days', updated_at = now() - interval '400 days' WHERE id = ${r.id}::uuid`;
    q = r.id;
  });
  it("sem a chave (padrão): o job roda como ENSAIO e não muda nada; a auditoria diz o modo", async () => {
    delete process.env.PRIVACY_RETENTION;
    const r = await (await job()).run();
    expect(r.mode).toBe("ensaio");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q } })).email).toBe("chave-l4@exemplo.com");
    const a = await db.auditLog.findFirst({ where: { action: "privacy.retention.run" }, orderBy: { createdAt: "desc" } });
    expect((a?.after as { dryRun?: boolean; modo?: string })?.dryRun).toBe(true);
  });
  it("o serviço recusa limpar de verdade sem a chave ligada (defesa em profundidade)", async () => {
    process.env.PRIVACY_RETENTION = "ensaio";
    const r = await (await R()).runRetention({});
    expect(r.status).toBe("refused");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q } })).email).toBe("chave-l4@exemplo.com");
  });
  it("`off`: o job não faz nada; `on`: limpa", async () => {
    process.env.PRIVACY_RETENTION = "off";
    expect((await (await job()).run()).mode).toBe("off");
    process.env.PRIVACY_RETENTION = "on";
    await (await job()).run();
    expect((await db.quote.findUniqueOrThrow({ where: { id: q } })).email).toMatch(ANON_RE);
  });
  it("prontidão PRIVACY_RETENTION: em produção, AVISO enquanto não for `on`", async () => {
    const c = async (env: Record<string, string>) => (await runReadiness({ NODE_ENV: "production", APP_ENV: "", ...env } as never)).checks.find((x) => x.id === "PRIVACY_RETENTION");
    expect((await c({}))?.status).toBe("WARNING");
    expect((await c({ PRIVACY_RETENTION: "ensaio" }))?.status).toBe("WARNING");
    expect((await c({ PRIVACY_RETENTION: "on" }))?.status).toBe("READY");
  });
  it("o comando de verdade (sem --ensaio) é recusado sem a chave ligada", async () => {
    process.env.PRIVACY_RETENTION = "ensaio"; process.env.PRIVACY_RETENTION_CONFIRM = "LIMPAR";
    const cli = (await import("../../scripts/ops/privacy-retention-cli")) as { runPrivacyRetention: (a: string[], d?: object) => Promise<number> };
    const err: string[] = [];
    expect(await cli.runPrivacyRetention([], { out: () => undefined, err: (s: string) => err.push(s), interactive: false })).toBe(1);
    expect(err.join("\n")).toMatch(/PRIVACY_RETENTION=on/);
    process.env.PRIVACY_RETENTION = "on";
  });
});

describe("M-4 — 'Atendido' de exclusão/cópia só com o registro do comando", () => {
  it("exclusão: o painel recusa 'Atendido'; cópia: só depois do arquivo gerado; correção: livre", async () => {
    const S = await Q();
    const del = await S.recordPrivacyRequest!(db, { kind: "anonymize", channel: "email", email: "m4-a@exemplo.com" }) as { id: string };
    await expect(S.changeRequestStatusFromPanel!(adm, { id: del.id, status: "done" })).rejects.toThrow(/ops:privacy-anonymize/);
    const exp = await S.recordPrivacyRequest!(db, { kind: "export", channel: "email", email: "m4-b@exemplo.com" }) as { id: string };
    await expect(S.changeRequestStatusFromPanel!(adm, { id: exp.id, status: "done" })).rejects.toThrow(/ops:privacy-export/);
    await S.updateRequestFromCommand!(db, exp.id, { status: "in_progress", detail: { exportedAt: new Date().toISOString() } });
    await S.changeRequestStatusFromPanel!(adm, { id: exp.id, status: "done" });
    const cor = await S.recordPrivacyRequest!(db, { kind: "correction", channel: "email", email: "m4-c@exemplo.com" }) as { id: string };
    await S.changeRequestStatusFromPanel!(adm, { id: cor.id, status: "done" });
    expect((await db.privacyRequest.findUniqueOrThrow({ where: { id: del.id } })).status).toBe("open");
  });
  it("o aviso de impacto diz que o botão não apaga nem exporta", async () => {
    const { ADMIN_ACTIONS } = await import("@config/admin-actions");
    expect(JSON.stringify(ADMIN_ACTIONS["privacy.request_status" as keyof typeof ADMIN_ACTIONS])).toMatch(/não apaga nem exporta/);
  });
  it("comando sobre pedido JÁ fechado não muda nada e diz isso (B-5)", async () => {
    const S = await Q();
    const r = await S.recordPrivacyRequest!(db, { kind: "correction", channel: "email", email: "m4-d@exemplo.com" }) as { id: string };
    await S.changeRequestStatusFromPanel!(adm, { id: r.id, status: "cancelled" });
    expect(await S.updateRequestFromCommand!(db, r.id, { status: "done", detail: { x: 1 } })).toBe(false);
    expect((await db.privacyRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("cancelled");
  });
  it("prazo no dia do vencimento (à tarde): 'Vence hoje', não 'Atrasado 0 dia(s)'; recebimento 'amanhã' recusado (B-3, B-4)", async () => {
    const S = await Q();
    const r = await S.recordPrivacyRequest!(db, { kind: "access", channel: "email", email: "m4-e@exemplo.com", receivedAt: new Date("2026-10-08T15:00:00Z") }) as { id: string };
    const list = await S.listPrivacyRequests!(adm, { filter: "open" }, new Date("2026-10-23T20:00:00Z")) as { id: string; overdue: boolean; daysLeft: number }[];
    const row = list.find((x) => x.id === r.id)!;
    expect(row.daysLeft).toBe(0); expect(row.overdue).toBe(false);
    const tomorrow = new Date(Date.now() - 3 * 3_600_000 + DAY).toISOString().slice(0, 10);
    await expect(S.registerRequestFromPanel!(adm, { email: "m4-f@exemplo.com", kind: "access", receivedAt: tomorrow })).rejects.toThrow(/futuro/);
  });
});

describe("M-5 — backup não observado nunca é 'pronto'", () => {
  const PROD = { NODE_ENV: "production", APP_ENV: "" };
  const GD = { BACKUP_TARGET: "gdrive", BACKUP_KEEP_MONTHLY: "11" };
  const check = async (env: Record<string, string>) => (await runReadiness({ ...PROD, ...env } as never)).checks.find((c) => c.id === "BACKUP_RETENTION_MAX");
  beforeEach(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "backup." } } }); });
  it("modo app sem observação do destino: BLOQUEADO (desconhecido não é 'no máximo 12 meses')", async () => {
    expect((await check(GD))?.status).toBe("BLOCKED");
    await db.auditLog.create({ data: { actorType: "system", action: "backup.retention.observed", entityType: "backup", after: { oldestBackupAt: null, destination: "gdrive" } } });
    expect((await check(GD))?.status).toBe("BLOCKED");
  });
  it("observação recente dentro do teto: pronto; falha da retenção DEPOIS dela: BLOQUEADO", async () => {
    await db.auditLog.create({ data: { actorType: "system", action: "backup.retention.observed", entityType: "backup", after: { oldestBackupAt: new Date(Date.now() - 200 * DAY).toISOString(), destination: "gdrive" }, createdAt: new Date(Date.now() - 60_000) } });
    expect((await check(GD))?.status).toBe("READY");
    await db.auditLog.create({ data: { actorType: "system", action: "backup.retention.failed", entityType: "backup", after: { destination: "gdrive", reason: "listagem" } } });
    expect((await check(GD))?.status).toBe("BLOCKED");
  });
  it("modo provider (S3) declarado, sem observação: AVISO (nunca 'pronto')", async () => {
    expect((await check({ BACKUP_TARGET: "s3", BACKUP_LIFECYCLE_DECLARED_AT: "2026-10-20", BACKUP_LIFECYCLE_DECLARED_BY: "Eduardo (dono)" }))?.status).toBe("WARNING");
  });
});

describe("baixas da exclusão (A-B2, A-B4, A-B5, A-B6, A-B8, A-B10)", () => {
  const putFile = async (key: string) => { await getPrivateFileStorage().put(key, Buffer.from("x")); return key; };
  const exists = async (key: string) => (await getPrivateFileStorage().get(key)) !== null;
  async function oldQuote(email: string) {
    const q = await db.quote.create({ data: { name: "B", email, phone: "1", status: "expired", validUntil: new Date(Date.now() - 400 * DAY) } });
    await db.$executeRaw`UPDATE quotes SET created_at = now() - interval '420 days', updated_at = now() - interval '400 days' WHERE id = ${q.id}::uuid`;
    const key = await putFile(`quotes/${q.id}/${randomUUID()}.jpg`);
    await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: key, contentType: "image/jpeg", sizeBytes: 1 } });
    return { id: q.id, key };
  }
  beforeAll(() => { process.env.PRIVACY_RETENTION = "on"; });
  it("A-B2: o arquivo só sai DEPOIS da reconferência sob a trava (o item deixou de valer → foto intacta)", async () => {
    const q = await oldQuote("ab2@exemplo.com");
    await (await R()).runRetention({ beforeLock: async (cat: string, id: string) => { if (cat === "quotes" && id === q.id) await db.quote.update({ where: { id }, data: { status: "accepted" } }); } });
    expect(await exists(q.key)).toBe(true);
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("ab2@exemplo.com");
  });
  it("A-B5: um item com erro não para a rodada (as outras categorias seguem); o erro fica contado", async () => {
    const q = await oldQuote("ab5@exemplo.com");
    await db.$executeRaw`INSERT INTO customer_login_events (id, customer_id, ip, method, created_at) VALUES (${randomUUID()}::uuid, ${await customer("ab5-ip@exemplo.com")}::uuid, '198.51.100.9', 'password', now() - interval '300 days')`;
    const r = await (await R()).runRetention({ beforeLock: async (cat: string, id: string) => { if (cat === "quotes" && id === q.id) throw new Error("falha simulada do item"); } });
    expect(r.counts.quotes!.errors).toBeGreaterThanOrEqual(1);
    expect(r.counts.loginIp!.done).toBeGreaterThanOrEqual(1);
  });
  it("A-B4: lápide fora da lista de fora é exportada na rodada mesmo sem anonimização nova", async () => {
    await db.privacyTombstone.create({ data: { id: randomUUID(), anonEmail: `removido-${"a".repeat(24)}@anonimizado.invalid`, exportedAt: null } });
    await (await R()).runRetention({});
    expect(await db.privacyTombstone.count({ where: { exportedAt: null } })).toBe(0);
  });
  it("A-B6: banco restaurado com a marca aberta (lápides não reaplicadas) → a rodada recusa sem mudar nada", async () => {
    const q = await oldQuote("ab6@exemplo.com");
    await db.privacyRestoreMark.create({ data: { id: randomUUID(), source: "manual" } });
    const r = await (await R()).runRetention({});
    expect(r.status).toBe("refused");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("ab6@exemplo.com");
    await db.privacyRestoreMark.deleteMany({});
  });
  it("A-B8: a rodada não segura o worker (teto de tempo ≤ 90 s; transação do item ≤ 30 s)", async () => {
    const { RETENTION } = await R();
    expect(RETENTION.maxRunMs).toBeLessThanOrEqual(90_000);
    expect(RETENTION.itemTxMs).toBeLessThanOrEqual(30_000);
  });
  it("A-B10: 31/08 − 6 meses = 28/02 (não 03/03)", async () => {
    const c = (await R()).retentionCutoffs(new Date("2027-09-07T12:00:00Z"));   // base (− 7 dias de folga) = 31/08
    expect(c.guest!.toISOString().slice(0, 10)).toBe("2027-02-28");
  });
});

describe("D-12 — IP nos 3 jeitos de entrar; IP indisponível não vira o balde (B-B1, B-B2)", () => {
  const events = (id: string) => db.$queryRaw<{ ip: string | null; method: string }[]>`SELECT ip, method FROM customer_login_events WHERE customer_id = ${id}::uuid ORDER BY created_at`;
  beforeAll(() => { process.env.CUSTOMER_LOGIN_IP_LOG = "on"; });
  it("senha: o balde `ip-indisponivel:<origem>` do limite vira nulo", async () => {
    const email = "ip-balde@exemplo.com"; const id = await customer(email);
    await db.customer.update({ where: { id }, data: { passwordHash: await hashPassword("Senha-Forte-L4R-123!") } });
    Auth.resetCustomerAuthLimitsForTests("ip-indisponivel:x-real-ip", email);
    expect((await Auth.logInWithPassword({ email, password: "Senha-Forte-L4R-123!" }, { ip: "ip-indisponivel:x-real-ip" })).status).toBe("ok");
    expect(await events(id)).toEqual([{ ip: null, method: "password" }]);
  });
  it("código de confirmação do e-mail (cadastro novo): grava o IP com `email_code`", async () => {
    const email = "ip-codigo@exemplo.com"; const IP = "198.51.100.31";
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    const s = await Auth.signUp({ name: "Código", email, password: "Senha-Forte-L4R-456!", confirm: "Senha-Forte-L4R-456!" }, { ip: IP });
    expect(s.status).toBe("sent");
    await new Promise((r) => setTimeout(r, 50));
    const msg = mailer.sent.filter((m) => m.to === email).at(-1)!;
    const code = /\b(\d{6})\b/.exec(msg.text)![1]!;
    const r = await Auth.confirmEmail({ code }, (s as { ticket: unknown }).ticket as never, { ip: IP });
    expect(r.ok).toBe(true);
    expect(await events((r as { customerId: string }).customerId)).toEqual([{ ip: IP, method: "email_code" }]);
  });
  it("Google (Gmail entra direto; fora do Gmail, o caminho do código — `privacy-l4-join.test.ts`): grava o IP com `google`", async () => {
    const r = await Auth.signInWithVerifiedEmail({ email: "ip.google.ficticio@gmail.com", name: "Google" }, "google", { ip: "198.51.100.32" });
    expect(r.ok).toBe(true);
    expect(await events((r as { customerId: string }).customerId)).toEqual([{ ip: "198.51.100.32", method: "google" }]);
  });
  it("toda chamada de createSession e de signInWithVerifiedEmail em src/ passa o IP (o caminho do código do Google, do #101, também terá de passar)", () => {
    const src = readFileSync(path.join("src", "modules", "customers", "customer-auth.service.ts"), "utf8");
    const calls = [...src.matchAll(/createSession\((?!tx: )([^)]*)\)/g)].map((m) => m[1]!);
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls) expect(c, `createSession(${c})`).toMatch(/[{ ,]ip[:,} ]/);
    const all: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (/\.tsx?$/.test(n)) all.push(f); } };
    walk("src");
    for (const f of all) for (const m of readFileSync(f, "utf8").matchAll(/signInWithVerifiedEmail\(([^;]*?)\);/g))
      if (!/export async function/.test(m[0])) expect(m[1], `${f}: signInWithVerifiedEmail sem o IP da requisição`).toMatch(/\{ ip: ctx\.ip \}/);
    // junção com o #101: o caminho do código chama a função interna — também com o IP da requisição (nunca `null` fixo)
    const internal = [...src.matchAll(/verifiedSignIn\(([^;]*?)\);/g)].map((m) => m[1]!).filter((a) => !/^i, via, false, login$/.test(a));
    expect(internal.length).toBeGreaterThanOrEqual(1);
    for (const a of internal) expect(a, `verifiedSignIn(${a})`).toMatch(/\{ ip: ctx\.ip \}/);
  });
});
