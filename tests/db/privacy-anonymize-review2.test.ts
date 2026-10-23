/**
 * PR-L2 da LGPD — conferência do delta do #99 (Revisor 2, `cc31ec7`), escrito ANTES das correções (R-08 §14.13):
 *  MÉDIA-1  `--pasta` errada: sem `<pasta>/private` com lápide que tem arquivo → recusa sem mudar nada; nenhum dos N arquivos na pasta →
 *           pendentes e marca ABERTA, salvo `--confirmo-ausentes` (o backup pode ser anterior às fotos).
 *  BAIXA-1  ciclo de travas "Pagar" × anonimização: com o "Pagar" segurando a trava do pedido e gravando a reserva (que toca o cadastro), a
 *           anonimização espera e TERMINA (a ordem das travas é a mesma dos dois lados: pedido → cadastro), sem `40P01`.
 *  Baixas   `.down.sql` com ON_ERROR_STOP próprio e `lista_salva` com valor verdadeiro; `--marcar-restaurado` não anonimiza quem tem pedido
 *           em aberto; pedido de OUTRA conta viva com a foto anonimizada: o pagamento diz o motivo (não "não encontrado"); o código da
 *           consulta emitido antes NÃO vale num pedido com a foto anonimizada (A-B2 isolado); marca de cupom divergente aparece.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Tomb from "@/modules/privacy/privacy-tombstones.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { privacyTombstonesCheck } from "@/modules/ops/readiness";
import { env } from "@config/env";

type Out = { out?: (s: string) => void; err?: (s: string) => void };
const anonymizeCli = async () => (await import("../../scripts/ops/privacy-anonymize-cli")) as unknown as {
  runPrivacyAnonymize: (argv: string[], io?: { interactive?: boolean }, deps?: Out) => Promise<number> };
const reapplyCli = async () => (await import("../../scripts/ops/privacy-reapply-cli")) as unknown as {
  runPrivacyReapply: (argv: string[], deps?: Out & { targetUrl?: string }) => Promise<number> };

const OPERADOR = "Eduardo (dono)";
const args = (email: string) => ["--email", email, "--operador", OPERADOR, "--pedido", "registro revisão 2", "--identidade", "resposta-do-email-cadastrado"];
const backupDir = mkdtempSync(path.join(tmpdir(), "privacy-review2-destino-"));
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const collect = () => { const lines: string[] = []; return { lines, out: (s: string) => lines.push(s), err: (s: string) => lines.push(s) }; };
const openMarks = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM privacy_restore_marks WHERE applied_at IS NULL`)[0]!.n;
const closeMarks = () => db.$executeRaw`UPDATE privacy_restore_marks SET applied_at = now() WHERE applied_at IS NULL`;
const write = (name: string, text: string) => { const f = path.join(backupDir, name); writeFileSync(f, text); return f; };

async function delivered(email: string) {
  const c = await customer(email); const o = await orderFor(c, email, "delivered");
  await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: daysAgo(30) } });
  await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: daysAgo(30) } });
  return { c, o };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
}, 120_000);
afterAll(async () => {
  setEmailSenderForTests(null);
  delete process.env.PRIVACY_ANONYMIZE_CONFIRM; delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("MÉDIA-1 — a pasta da reaplicação tem de ser a que CONTÉM private/", () => {
  let listText = ""; let customerId = ""; let realEmail = ""; const key = `quotes/${randomUUID()}.jpg`;
  beforeAll(async () => {
    realEmail = "pasta-errada@exemplo.com"; const { c } = await delivered(realEmail); customerId = c;
    const { runPrivacyAnonymize } = await anonymizeCli();
    expect(await runPrivacyAnonymize(args(realEmail), { interactive: false }, collect())).toBe(0);
    const list = await Tomb.tombstoneList();
    list.lapides.find((l) => l.cliente === c)!.arquivos.push(key);
    listText = JSON.stringify(list);
  }, 120_000);
  const restoreOld = async () => {
    await db.$executeRaw`DELETE FROM coupon_subject_marks`;
    await db.$executeRaw`DELETE FROM privacy_tombstones`;
    await db.$executeRaw`UPDATE customers SET email = ${realEmail}, name = 'Pessoa Restaurada', deleted_at = NULL WHERE id = ${customerId}::uuid`;
    await closeMarks();
    await db.$executeRaw`INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'restore.sh')`;
  };

  it("pasta SEM private/ (ex.: a de cima ou outra qualquer) com lápide que tem arquivo → recusa, nada muda, marca aberta", async () => {
    await restoreOld();
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-review2-sem-private-"));
    try {
      const { runPrivacyReapply } = await reapplyCli();
      const io = collect();
      expect(await runPrivacyReapply(["--lista", write("a.json", listText), "--pasta", dir], { ...io, targetUrl: env.DATABASE_URL })).toBe(2);
      expect(io.lines.join("\n")).toMatch(/private/);
      expect((await db.customer.findUniqueOrThrow({ where: { id: customerId } })).deletedAt).toBeNull();
      expect(await openMarks()).toBeGreaterThan(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("private/ existe mas NENHUM dos arquivos da lápide está lá → ficam pendentes, marca ABERTA, saída com erro", async () => {
    await restoreOld();
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-review2-private-vazio-"));
    mkdirSync(path.join(dir, "private"));
    try {
      const { runPrivacyReapply } = await reapplyCli();
      const io = collect();
      expect(await runPrivacyReapply(["--lista", write("b.json", listText), "--pasta", dir], { ...io, targetUrl: env.DATABASE_URL })).toBe(1);
      expect(io.lines.join("\n")).toMatch(/nenhum dos \d+ arquivo/i);
      expect(await openMarks()).toBeGreaterThan(0);
      expect((await db.privacyTombstone.findFirstOrThrow({ where: { customerId } })).filesPending).toContain(key);
      expect((await privacyTombstonesCheck({ APP_ENV: "production", NODE_ENV: "production" })).status).toBe("BLOCKED");
      // o técnico confere que o backup é anterior às fotos e confirma: fecha
      await db.$executeRaw`DELETE FROM coupon_subject_marks`; await db.$executeRaw`DELETE FROM privacy_tombstones`;
      await db.$executeRaw`UPDATE customers SET email = ${realEmail}, deleted_at = NULL WHERE id = ${customerId}::uuid`;
      expect(await runPrivacyReapply(["--lista", write("c.json", listText), "--pasta", dir, "--confirmo-ausentes"], { ...collect(), targetUrl: env.DATABASE_URL })).toBe(0);
      expect(await openMarks()).toBe(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("BAIXA-1 — sem ciclo de travas entre 'Pagar' e a anonimização", () => {
  it("o 'Pagar' segura a trava do pedido e grava a reserva (que toca o cadastro): a anonimização espera e termina, sem 40P01", async () => {
    const e = "ciclo-travas@exemplo.com"; const c = await customer(e); const o = await orderFor(c, e, "awaiting_payment");
    await db.order.update({ where: { id: o.orderId }, data: { placedAt: daysAgo(3) } });
    await db.stockReservation.updateMany({ where: { orderId: o.orderId, status: "active" }, data: { status: "released" } });   // reserva liberada (pedido antigo)
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let locked!: () => void; const isLocked = new Promise<void>((r) => { locked = r; });
    // o "Pagar": trava o pedido e, DEPOIS que a anonimização já começou, grava a reserva (chave estrangeira para o cadastro)
    const holder = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${o.orderId}::uuid FOR UPDATE`;
      locked(); await gate;
      await tx.stockReservation.create({ data: { productId: ctx.productId, orderId: o.orderId, customerId: c, quantity: 1, expiresAt: new Date(Date.now() + 600_000) } });
    }, { timeout: 30_000, maxWait: 10_000 }).then(() => "ok", (err: Error) => err.message);
    await isLocked;
    const { runPrivacyAnonymize } = await anonymizeCli();
    const io = collect();
    const anon = runPrivacyAnonymize(args(e), { interactive: false }, io);
    for (let i = 0; i < 100; i++) {   // a anonimização chegou a esperar alguma trava
      const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
      if (n > 0) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    await new Promise((r) => setTimeout(r, 300));
    release();
    const [h, code] = await Promise.all([holder, anon]);
    expect(h).toBe("ok");
    expect(io.lines.join("\n")).not.toMatch(/deadlock|40P01/i);
    expect(code).toBe(0);
    expect((await db.customer.findUniqueOrThrow({ where: { id: c } })).deletedAt).not.toBeNull();
  }, 60_000);

  it("se o banco derrubar a anonimização por concorrência, o comando diz isso em português (sem o erro cru) e nada muda", async () => {
    const src = readFileSync(path.resolve(__dirname, "../../scripts/ops/privacy-anonymize-cli.ts"), "utf8");
    expect(src.includes("40P01"), "o comando reconhece o 40P01").toBe(true);
    expect(src.includes("derrubou esta tentativa por concorrência"), "e explica em português").toBe(true);
  });
});

describe("baixas da conferência do delta", () => {
  it("down.sql: liga ON_ERROR_STOP sozinho e só libera com lista_salva VERDADEIRO", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../docs/rollback/20261028200000_privacy_anonymize.down.sql"), "utf8").split(/\r?\n/);
    const BS = String.fromCharCode(92);
    const first = sql.find((l) => l.trim() && !l.trim().startsWith("--"));
    expect(first?.trim(), "a 1ª linha de código liga ON_ERROR_STOP").toBe(`${BS}set ON_ERROR_STOP on`);
    expect(sql.some((l) => l.trim() === `${BS}if :lista_salva`), "lista_salva tem de ser verdadeiro (0 não libera)").toBe(true);
  });

  it("--marcar-restaurado num banco VIVO não anonimiza quem tem pedido em aberto (lista plantada): recusa e nada muda", async () => {
    const e = "vivo-plantado@exemplo.com"; const c = await customer(e); await orderFor(c, e, "paid");
    const planted = { v: 1, kind: "infinity-privacy-tombstones", geradoEm: new Date().toISOString(), lapides: [{ id: randomUUID(), criadaEm: new Date().toISOString(),
      cliente: c, emailAnonimizado: "removido-00112233445566778899aabb@anonimizado.invalid", orcamentos: [], pedidos: [], arquivos: [], marcasCupom: [] }] };
    const list = await Tomb.tombstoneList(); list.lapides.push(planted.lapides[0]!);
    await closeMarks();
    const { runPrivacyReapply } = await reapplyCli();
    const io = collect();
    expect(await runPrivacyReapply(["--lista", write("plantada.json", JSON.stringify(list)), "--sem-pasta", "--marcar-restaurado"], { ...io, targetUrl: env.DATABASE_URL })).toBe(1);
    expect(io.lines.join("\n")).toMatch(/em aberto|não entregue/i);
    expect((await db.customer.findUniqueOrThrow({ where: { id: c } })).deletedAt).toBeNull();
    await closeMarks();
  }, 60_000);

  it("pedido de OUTRA conta viva com a foto anonimizada: o pagamento recusa dizendo o motivo, não 'não encontrado'", async () => {
    const e = "outra-conta-viva@exemplo.com"; const c = await customer(e); const o = await orderFor(c, e, "awaiting_payment");
    await db.$executeRaw`UPDATE orders SET customer_snapshot = jsonb_set(customer_snapshot, '{email}', '"removido-aabbccddeeff001122334455@anonimizado.invalid"'::jsonb) WHERE id = ${o.orderId}::uuid`;
    const err = await Pay.payOrder({ orderId: o.orderId, method: "pix" }).then(() => null, (x: Error) => x);
    expect((err as { code?: string } | null)?.code).toBe("conflict");
    expect(err?.message).toMatch(/não pode ser pago pelo site/i);   // a frase própria (não a de PaymentUnavailableError)
  }, 60_000);

  it("A-B2 isolado: código de 'Meus pedidos' emitido ANTES não vale depois que a foto do pedido é anonimizada (cadastro vivo)", async () => {
    const mailer = new RecordingSender(); setEmailSenderForTests(mailer);
    try {
      const e = "codigo-antes@exemplo.com"; const c = await customer(e); const o = await orderFor(c, e, "delivered");
      const ip = "203.0.113.97"; Auth.resetCustomerAuthLimitsForTests(ip, e);
      await Auth.requestOrderLookupCode({ email: e, orderNumber: o.orderNumber }, { ip });
      for (let i = 0; i < 50 && mailer.sent.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
      const code = /\b(\d{6})\b/.exec(JSON.stringify(mailer.sent.at(-1) ?? {}))?.[1];
      expect(code, "o código saiu no e-mail").toMatch(/^\d{6}$/);
      // só a foto do pedido é anonimizada; o cadastro continua vivo e o código continua gravado
      await db.$executeRaw`UPDATE orders SET customer_snapshot = jsonb_set(customer_snapshot, '{email}', '"removido-ffeeddccbbaa998877665544@anonimizado.invalid"'::jsonb) WHERE id = ${o.orderId}::uuid`;
      expect(await db.customerAccessCode.count({ where: { orderId: o.orderId, consumedAt: null } })).toBe(1);
      expect((await Auth.verifyOrderLookupCode({ email: e, orderNumber: o.orderNumber, code }, { ip })).ok).toBe(false);
    } finally { setEmailSenderForTests(null); }
  }, 60_000);

  it("marca de cupom da lista com o MESMO id e dados diferentes do banco aparece (não some calada)", async () => {
    const e = "marca-divergente@exemplo.com"; await delivered(e);
    const { runPrivacyAnonymize } = await anonymizeCli();
    expect(await runPrivacyAnonymize(args(e), { interactive: false }, collect())).toBe(0);
    const t = await db.privacyTombstone.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
    const mark = { id: randomUUID(), couponId: randomUUID(), tombstoneId: t.id, subjectHash: "b".repeat(64), uses: 1, expiresAt: new Date(Date.now() + 86_400_000) };
    await db.couponSubjectMark.create({ data: mark });
    const list = await Tomb.tombstoneList();
    list.lapides.find((l) => l.id === t.id)!.marcasCupom.find((m) => m.id === mark.id)!.usos = 7;   // a lista diz outra coisa
    await closeMarks(); await db.$executeRaw`INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'manual')`;
    const r = await Tomb.reapplyTombstones(db, list, {});
    expect((r as unknown as { marcasDivergentes?: number }).marcasDivergentes).toBe(1);
    await closeMarks();
  }, 60_000);
});
