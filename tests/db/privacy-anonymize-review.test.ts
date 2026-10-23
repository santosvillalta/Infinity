/**
 * PR-L2 da LGPD — revisão independente do #99 (Revisor 2, `7c134d2`), escrito ANTES das correções (R-08 §14.12):
 *  A-M1 arquivos: pendentes desde a transação; erro ≠ "não existe" nunca vira "apagado"; queda depois do commit deixa a pendência.
 *  A-M2 corrida "Pagar" × anonimização: os pedidos do titular ficam travados; `payOrder` e `openCheckoutSession` conferem a lápide sob a trava.
 *  A-M3 o comando exige a confirmação de identidade (§5 passo 2), registra como foi conferida e mostra os números para cruzar.
 *  B-M1 a reaplicação nunca empobrece a lápide: lista de fora ∪ banco restaurado (arquivos e marcas de cupom).
 *  B-M2 falha ao apagar arquivo da pasta restaurada mantém a marca aberta; sem --pasta, os arquivos ficam pendentes.
 *  B-M3 a lista leva a hora da EXPORTAÇÃO; lista mais velha que o banco restaurado é recusada.
 *  B-M4 o rollback da migration recusa apagar lápides sem a lista salva (o ensaio com psql está em docs/evidence/lgpd-l2/rollback.log).
 *  Baixas: marca obrigatória (restaurar sem as tabelas sai com erro), reaplicar só com marca aberta, trigger coluna a coluna, pré-condições
 *  que faltavam provar, ramo da sessão do `canAccessOrder`, código emitido antes, cobrança retida órfã.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import * as Auth from "@/modules/customers/customer-auth.service";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { canAccessOrder } from "@/modules/orders/order-access";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import * as Storage from "@/modules/storage/storage.service";
import * as Tomb from "@/modules/privacy/privacy-tombstones.service";
import * as Anon from "@/modules/privacy/privacy-anonymize.service";
import { privacyTombstonesCheck } from "@/modules/ops/readiness";
import { env } from "@config/env";
import { privateRoot } from "@/integrations/storage/local/local-private-storage";

type Out = { out?: (s: string) => void; err?: (s: string) => void };
type AnonDeps = Out & { beforeApply?: () => Promise<void>; deleteFiles?: (keys: string[]) => Promise<string[]> };
const anonymizeCli = async () => (await import("../../scripts/ops/privacy-anonymize-cli")) as unknown as {
  runPrivacyAnonymize: (argv: string[], io?: { interactive?: boolean }, deps?: AnonDeps) => Promise<number>; parsePrivacyAnonymizeArgs: (a: string[]) => unknown };
const reapplyCli = async () => (await import("../../scripts/ops/privacy-reapply-cli")) as unknown as {
  runPrivacyReapply: (argv: string[], deps?: Out & { targetUrl?: string; removeFile?: (p: string) => void }) => Promise<number> };
type Finish = (client: typeof db, o: { source: "backup-restore"; list: Tomb.TombstoneList | null; filesDir: string | null; listSha256?: string }) => Promise<{ code: number; lines: string[] }>;

const OPERADOR = "Eduardo (dono)";
const IDENT = "resposta-do-email-cadastrado";
const args = (email: string, extra: string[] = []) => ["--email", email, "--operador", OPERADOR, "--pedido", "registro revisão", "--identidade", IDENT, ...extra];
const backupDir = mkdtempSync(path.join(tmpdir(), "privacy-review-destino-"));
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const collect = () => { const lines: string[] = []; return { lines, out: (s: string) => lines.push(s), err: (s: string) => lines.push(s) }; };
const busy = (p: string) => Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${path.basename(p)}'`), { code: "EBUSY" });

async function delivered(email: string, ago = 30) {
  const c = await customer(email); const o = await orderFor(c, email, "delivered");
  await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: daysAgo(ago) } });
  await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: daysAgo(ago) } });
  return { c, o };
}
/** pedido aguardando pagamento ANTIGO, sem cobrança (a D-13 não bloqueia): o titular ainda pode clicar "Pagar" */
async function oldAwaiting(email: string) {
  const c = await customer(email); const o = await orderFor(c, email, "awaiting_payment");
  await db.order.update({ where: { id: o.orderId }, data: { placedAt: daysAgo(3) } });
  return { c, o };
}
/** Corrida determinística: a anonimização para em `beforeApply` (pré-condições já conferidas); o contendor tem de ficar BLOQUEADO. */
async function raceWithAnonymize<T>(email: string, contender: () => Promise<T>) {
  const { runPrivacyAnonymize } = await anonymizeCli();
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let reached!: () => void; const at = new Promise<void>((r) => { reached = r; });
  const anon = runPrivacyAnonymize(args(email), { interactive: false }, { out: () => undefined, err: () => undefined, beforeApply: async () => { reached(); await gate; } });
  await at;
  let settled = false;
  const c = contender().then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e: e as Error })).finally(() => { settled = true; });
  for (let i = 0; i < 100; i++) {
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid','tuple')`;
    if (n > 0 || settled) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  const blockedBeforeRelease = !settled;
  release();
  return { code: await anon, result: await c, blockedBeforeRelease };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
}, 120_000);
afterAll(async () => {
  (Storage as unknown as { setPrivateFileStorageForTests?: (s: unknown) => void }).setPrivateFileStorageForTests?.(null);
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null });
  delete process.env.PRIVACY_ANONYMIZE_CONFIRM; delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("A-M3 — identidade confirmada pelo e-mail cadastrado (R-08 §5 passo 2)", () => {
  it("sem --identidade, ou com valor fora da lista, recusa sem mudar nada", async () => {
    const { parsePrivacyAnonymizeArgs, runPrivacyAnonymize } = await anonymizeCli();
    const base = ["--email", "ident@exemplo.com", "--operador", OPERADOR, "--pedido", "registro"];
    expect(parsePrivacyAnonymizeArgs(base)).toHaveProperty("error");
    expect(parsePrivacyAnonymizeArgs([...base, "--identidade", "confio"])).toHaveProperty("error");
    expect(parsePrivacyAnonymizeArgs([...base, "--identidade", "codigo-no-email-cadastrado"])).not.toHaveProperty("error");
    expect(await runPrivacyAnonymize(base, { interactive: false }, collect())).toBe(2);
  });
  it("a auditoria registra COMO a identidade foi conferida; o terminal lista os NÚMEROS dos pedidos e orçamentos para cruzar", async () => {
    const e = "ident-ok@exemplo.com"; const { c, o } = await delivered(e);
    const q = await db.quote.create({ data: { name: "X", email: e, phone: "11900000000" } });
    const { runPrivacyAnonymize } = await anonymizeCli();
    const io = collect();
    expect(await runPrivacyAnonymize(args(e), { interactive: false }, io)).toBe(0);
    const text = io.lines.join("\n");
    expect(text).toContain(`#${o.orderNumber}`);
    expect(text).toContain(`#${q.number}`);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "privacy.anonymized", entityId: c } });
    expect(a.after).toMatchObject({ identidade: IDENT });
    expect(JSON.stringify(a.after)).not.toContain(e);
  }, 60_000);
});

describe("A-M1 — arquivos: pendentes desde a transação; erro ≠ 'não existe'", () => {
  it("o armazenamento local distingue 'não existe' de erro", async () => {
    const s = getPrivateFileStorage() as unknown as { remove?: (k: string) => Promise<"deleted" | "absent"> };
    expect(typeof s.remove).toBe("function");
    const key = `quotes/${randomUUID()}.jpg`;
    await getPrivateFileStorage().put(key, Buffer.from("x"));
    expect(await s.remove!(key)).toBe("deleted");
    expect(await s.remove!(key)).toBe("absent");
    // erro que NÃO é "não existe" (aqui, a chave aponta para uma pasta: EISDIR no Linux, EPERM no Windows) → lança, nunca "absent"
    const dirKey = `quotes/${randomUUID()}.jpg`;
    mkdirSync(path.join(privateRoot(), ...dirKey.split("/")), { recursive: true });
    try { await expect(s.remove!(dirKey)).rejects.toThrow(); }
    finally { rmSync(path.join(privateRoot(), ...dirKey.split("/")), { recursive: true, force: true }); }
  });
  it("queda DEPOIS do commit (o apagar nunca roda): a lápide já tem os arquivos como pendentes e a prontidão avisa", async () => {
    const e = "queda-arquivo@exemplo.com"; const { c } = await delivered(e);
    const key = `quotes/${randomUUID()}.jpg`;
    await getPrivateFileStorage().put(key, Buffer.from("foto"));
    const q = await db.quote.create({ data: { name: "X", email: e, phone: "1", customerId: c } });
    await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: key, contentType: "image/jpeg", sizeBytes: 4 } });
    const { runPrivacyAnonymize } = await anonymizeCli();
    // o que está GRAVADO no instante em que o apagar começaria (já depois do commit): se o processo morresse aqui, é isto que fica
    let atCrash: string[] | null = null;
    await runPrivacyAnonymize(args(e), { interactive: false }, { ...collect(), deleteFiles: async () => {
      atCrash = (await db.privacyTombstone.findFirstOrThrow({ where: { customerId: c } })).filesPending; throw new Error("processo caiu"); } }).catch(() => 1);
    expect(atCrash).toContain(key);
    const t = await db.privacyTombstone.findFirstOrThrow({ where: { customerId: c } });
    expect(t.filesPending).toContain(key);
    expect((await privacyTombstonesCheck({})).status).toBe("WARNING");
    expect(await Tomb.retryPendingFiles()).toBe(0);
    expect((await db.privacyTombstone.findFirstOrThrow({ where: { customerId: c } })).filesPending).toEqual([]);
    expect(await getPrivateFileStorage().get(key)).toBeNull();
  }, 60_000);
  it("armazenamento com EBUSY/EACCES: o arquivo fica PENDENTE (nunca conta como apagado)", async () => {
    const e = "ebusy-arquivo@exemplo.com"; const { c } = await delivered(e);
    const key = `quotes/${randomUUID()}.jpg`;
    await getPrivateFileStorage().put(key, Buffer.from("foto"));
    const q = await db.quote.create({ data: { name: "X", email: e, phone: "1", customerId: c } });
    await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: key, contentType: "image/jpeg", sizeBytes: 4 } });
    const real = getPrivateFileStorage();
    const set = (Storage as unknown as { setPrivateFileStorageForTests?: (s: unknown) => void }).setPrivateFileStorageForTests;
    expect(typeof set).toBe("function");
    set!({ id: "local-private", put: real.put.bind(real), get: real.get.bind(real), delete: async () => undefined,
      remove: async (k: string) => { throw busy(k); } });
    try {
      const { runPrivacyAnonymize } = await anonymizeCli();
      const io = collect();
      expect(await runPrivacyAnonymize(args(e), { interactive: false }, io)).toBe(0);
      expect(io.lines.join("\n")).toMatch(/1 arquivo\(s\) não saíram/);
      expect((await db.privacyTombstone.findFirstOrThrow({ where: { customerId: c } })).filesPending).toEqual([key]);
    } finally { set!(null); }
    expect(await Tomb.retryPendingFiles()).toBe(0);
  }, 60_000);
});

describe("A-M2 — corrida 'Pagar' × anonimização", () => {
  it("cobrança direta: o 'Pagar' espera a trava do pedido e, depois, é recusado (nenhuma cobrança nova)", async () => {
    const e = "corrida-pagar@exemplo.com"; const { o } = await oldAwaiting(e);
    const before = await db.payment.count({ where: { orderId: o.orderId } });
    const r = await raceWithAnonymize(e, () => Pay.payOrder({ orderId: o.orderId, method: "pix" }));
    expect(r.code).toBe(0);
    expect(r.blockedBeforeRelease).toBe(true);
    expect(r.result.ok).toBe(false);
    expect(r.result.ok ? null : (r.result.e as { code?: string }).code, "recusado como pedido inexistente (não por deadlock)").toBe("not_found");
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(before);
  }, 60_000);
  it("Checkout Pro: a sessão nova espera a trava e, depois, é recusada (nenhuma sessão)", async () => {
    const fake = new FakeCheckoutPro();
    CS.setCheckoutProForTests({ gateway: fake, env: { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "123456" },
      observed: { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } } });
    try {
      const e = "corrida-cpro@exemplo.com"; const { o } = await oldAwaiting(e);
      const r = await raceWithAnonymize(e, () => CS.openCheckoutSession(o.orderId));
      expect(r.code).toBe(0);
      expect(r.blockedBeforeRelease).toBe(true);
      expect(r.result.ok).toBe(false);
      expect(r.result.ok ? null : (r.result.e as { code?: string }).code, "recusado como pedido inexistente (não por deadlock)").toBe("not_found");
      expect(await db.checkoutSession.count({ where: { orderId: o.orderId } })).toBe(0);
    } finally { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); }
  }, 60_000);
});

describe("B-M1/B-M2/B-M3 — a lista de fora é a prova", () => {
  let listText = ""; let customerId = ""; let realEmail = ""; const unknownCoupon = randomUUID(); const ghostFile = `quotes/${randomUUID()}.jpg`;
  beforeAll(async () => {
    const e = "lista-prova@exemplo.com"; const { c } = await delivered(e); customerId = c; realEmail = e;
    const { runPrivacyAnonymize } = await anonymizeCli();
    expect(await runPrivacyAnonymize(args(e), { interactive: false }, collect())).toBe(0);
    const list = await Tomb.tombstoneList();
    const mine = list.lapides.find((l) => l.cliente === c)!;
    // a lista sabe de um arquivo e de uma marca de cupom que o banco restaurado (backup mais velho) não tem
    mine.arquivos.push(ghostFile);
    mine.marcasCupom.push({ id: randomUUID(), cupom: unknownCoupon, marca: "a".repeat(64), usos: 1, validaAte: new Date(Date.now() + 86_400_000).toISOString() });
    listText = JSON.stringify(list);
  }, 120_000);
  // o banco "restaurado" de ANTES da anonimização: o cadastro volta com o e-mail real (a reaplicação roda a anonimização de verdade)
  const restoreOld = async () => {
    await db.$executeRaw`DELETE FROM coupon_subject_marks`;
    await db.$executeRaw`DELETE FROM privacy_tombstones`;
    await db.$executeRaw`UPDATE customers SET email = ${realEmail}, name = 'Pessoa Restaurada', deleted_at = NULL WHERE id = ${customerId}::uuid`;
    await db.$executeRaw`INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'backup-restore')`;
  };
  const write = (name: string, text: string) => { const f = path.join(backupDir, name); writeFileSync(f, text); return f; };

  it("B-M1: a lápide reaplicada é a UNIÃO (lista ∪ banco): o arquivo e a marca do cupom que só a lista tinha continuam lá", async () => {
    await restoreOld();
    const { runPrivacyReapply } = await reapplyCli();
    expect(await runPrivacyReapply(["--lista", write("uniao.json", listText), "--sem-pasta"], { ...collect(), targetUrl: env.DATABASE_URL })).toBe(0);
    const t = await db.privacyTombstone.findFirstOrThrow({ where: { customerId }, include: { couponMarks: true } });
    expect((await db.customer.findUniqueOrThrow({ where: { id: customerId } })).deletedAt, "a reaplicação anonimizou de verdade").not.toBeNull();
    expect(t.fileKeys).toContain(ghostFile);
    expect(t.couponMarks.map((m) => m.couponId)).toContain(unknownCoupon);
    const again = (await Tomb.tombstoneList()).lapides.find((l) => l.cliente === customerId)!;
    expect(again.arquivos).toContain(ghostFile);
    expect(again.marcasCupom.map((m) => m.cupom)).toContain(unknownCoupon);
  });

  it("B-M2: sem --pasta, os arquivos da lista ficam PENDENTES (o servidor tenta apagar)", async () => {
    const t = await db.privacyTombstone.findFirstOrThrow({ where: { customerId } });
    expect(t.filesPending).toContain(ghostFile);
  });

  it("B-M2: EBUSY ao apagar da pasta restaurada mantém a marca ABERTA, o comando sai com erro e a prontidão bloqueia", async () => {
    await restoreOld();
    const dir = mkdtempSync(path.join(tmpdir(), "privacy-review-pasta-"));
    mkdirSync(path.join(dir, "private", "quotes"), { recursive: true });
    writeFileSync(path.join(dir, "private", ...ghostFile.split("/")), "foto");
    try {
      const { runPrivacyReapply } = await reapplyCli();
      const io = collect();
      expect(await runPrivacyReapply(["--lista", write("ebusy.json", listText), "--pasta", dir], { ...io, targetUrl: env.DATABASE_URL, removeFile: (p) => { throw busy(p); } })).toBe(1);
      expect(io.lines.join("\n")).toMatch(/não deu para apagar/i);
      const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM privacy_restore_marks WHERE applied_at IS NULL`;
      expect(n).toBeGreaterThan(0);
      expect((await privacyTombstonesCheck({ APP_ENV: "production", NODE_ENV: "production" })).status).toBe("BLOCKED");
      // repetida sem o erro, fecha. --confirmo-ausentes: as OUTRAS lápides da lista (dos testes de cima) têm arquivos pendentes que não estão
      // nesta pasta — sem a confirmação, a MÉDIA-1 da conferência do delta (pasta errada?) manteria a marca aberta, como deve
      const io2 = collect();
      expect(await runPrivacyReapply(["--lista", write("ebusy2.json", listText), "--pasta", dir, "--confirmo-ausentes"], { ...io2, targetUrl: env.DATABASE_URL }), io2.lines.join(" | ")).toBe(0);
      expect(readdirSync(path.join(dir, "private", "quotes"))).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("B-M3: lista MAIS VELHA que o banco restaurado (falta lápide já exportada) é recusada e a marca fica aberta", async () => {
    // o banco restaurado tem uma lápide exportada que a lista não traz
    await db.$executeRaw`INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'backup-restore')`;
    await db.privacyTombstone.create({ data: { id: randomUUID(), anonEmail: "removido-0123456789abcdef01234567@anonimizado.invalid", exportedAt: new Date() } });
    const { runPrivacyReapply } = await reapplyCli();
    const io = collect();
    expect(await runPrivacyReapply(["--lista", write("velha.json", listText), "--sem-pasta"], { ...io, targetUrl: env.DATABASE_URL })).toBe(1);
    expect(io.lines.join("\n")).toMatch(/mais velha|mais nova/i);
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM privacy_restore_marks WHERE applied_at IS NULL`;
    expect(n).toBeGreaterThan(0);
    await db.privacyTombstone.deleteMany({ where: { customerId: null, anonEmail: "removido-0123456789abcdef01234567@anonimizado.invalid" } });
    await db.$executeRaw`UPDATE privacy_restore_marks SET applied_at = now() WHERE applied_at IS NULL`;
  });

  it("B-M3: o nome da lista leva a hora da EXPORTAÇÃO (não a do início do comando)", async () => {
    const e = "hora-lista@exemplo.com"; await delivered(e);
    const { runPrivacyAnonymize } = await anonymizeCli();
    const start = new Date(Date.now() - 3_600_000);   // o comando "começou" há 1 h e esperou a palavra
    expect(await runPrivacyAnonymize(args(e), { interactive: false }, { ...collect(), now: start } as AnonDeps)).toBe(0);
    const names = readdirSync(path.join(backupDir, "infinity-lapides")).sort();
    const last = names[names.length - 1]!;
    const stamp = /lapides-(\d{8}T\d{6}Z)-/.exec(last)![1]!;
    const at = new Date(`${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`);
    expect(at.getTime()).toBeGreaterThan(start.getTime() + 30 * 60_000);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "privacy.tombstones.exported" }, orderBy: { createdAt: "desc" } });
    expect(audit.after).toMatchObject({ sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  }, 60_000);

  it("baixa B-B2: reaplicar num banco SEM marca de restauração aberta é recusado (lista plantada não anonimiza ninguém)", async () => {
    await db.$executeRaw`UPDATE privacy_restore_marks SET applied_at = now() WHERE applied_at IS NULL`;
    const { runPrivacyReapply } = await reapplyCli();
    const io = collect();
    expect(await runPrivacyReapply(["--lista", write("sem-marca.json", listText), "--sem-pasta"], { ...io, targetUrl: env.DATABASE_URL })).toBe(2);
    expect(io.lines.join("\n")).toMatch(/marca de restauração/i);
  });

  it("baixa B-B1: terminar a restauração num banco sem as tabelas da LGPD sai com ERRO (a marca é obrigatória)", async () => {
    const finish = (Tomb as unknown as { finishRestore?: Finish }).finishRestore;
    expect(typeof finish).toBe("function");
    const fakeClient = { $queryRaw: async () => [{ ok: false }] } as unknown as typeof db;
    const r = await finish!(fakeClient, { source: "backup-restore", list: null, filesDir: null });
    expect(r.code).not.toBe(0);
    const ok = await finish!(db, { source: "backup-restore", list: null, filesDir: null });
    expect(ok.code).toBe(0);
    expect((await privacyTombstonesCheck({ APP_ENV: "production", NODE_ENV: "production" })).status).toBe("BLOCKED");
    await db.$executeRaw`UPDATE privacy_restore_marks SET applied_at = now() WHERE applied_at IS NULL`;
  });
});

describe("B-M4 — o rollback da migration não apaga lápides sem a lista salva", () => {
  it("o .down.sql recusa (RAISE) quando há lápide, salvo com a variável lista_salva do psql", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../docs/rollback/20261028200000_privacy_anonymize.down.sql"), "utf8")
      .split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join("\n");
    // V-44: só trechos, com mensagem curta (nunca o arquivo inteiro no log)
    const at = (s: string) => sql.indexOf(s);
    expect(at(String.fromCharCode(92) + "if :{?lista_salva}") >= 0, "trava pela variável lista_salva").toBe(true);
    expect(at('IF EXISTS (SELECT 1 FROM "privacy_tombstones")') >= 0, "confere se há lápide").toBe(true);
    expect(at("RAISE EXCEPTION") >= 0 && at("RAISE EXCEPTION") < at('DROP TABLE "privacy_tombstones"'), "recusa ANTES de apagar").toBe(true);
  });
});

describe("baixas — trigger coluna a coluna, pré-condições e acessos que faltavam provar", () => {
  it("trigger: com a flag e o marcador, mudar case_id, created_at, author_user_id, client_key, system_code ou author_type é recusado; mensagem de sistema também", async () => {
    const c = await customer("trigger-col@exemplo.com");
    const sc = await db.supportCase.create({ data: { customerId: c, category: "other", subject: "T", origin: "account", status: "resolved", resolvedAt: new Date() } });
    const other = await db.supportCase.create({ data: { customerId: c, category: "other", subject: "T2", origin: "account", status: "resolved", resolvedAt: new Date() } });
    const m = await db.supportMessage.create({ data: { caseId: sc.id, authorType: "customer", body: "texto", clientKey: randomUUID() } });
    const sys = await db.supportMessage.create({ data: { caseId: sc.id, authorType: "system", systemCode: "reopened_by_customer", body: "sistema" } });
    const M = "[removido a pedido do titular]";
    const flagged = (sql: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<unknown>) =>
      db.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('infinity.privacy_anonymize', 'on', true)`; await sql(tx); });
    for (const change of [
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M}, case_id = ${other.id}::uuid WHERE id = ${m.id}::uuid`,
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M}, created_at = now() - interval '1 day' WHERE id = ${m.id}::uuid`,
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M}, author_user_id = ${admin.id}::uuid WHERE id = ${m.id}::uuid`,
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M}, client_key = 'outra' WHERE id = ${m.id}::uuid`,
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M}, system_code = 'x' WHERE id = ${m.id}::uuid`,
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M}, author_type = 'staff' WHERE id = ${m.id}::uuid`,
      (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => tx.$executeRaw`UPDATE support_messages SET body = ${M} WHERE id = ${sys.id}::uuid`,
    ]) await expect(flagged(change)).rejects.toThrow();
  });

  it("pré-condições: requesting, in_analysis, efeitos de estorno pendentes, devolução aberta, sessão aberta no prazo e retida órfã pela referência", async () => {
    const run = async (email: string, re: RegExp) => {
      const { runPrivacyAnonymize } = await anonymizeCli();
      const io = collect();
      expect(await runPrivacyAnonymize(args(email), { interactive: false }, io), email).toBe(1);
      expect(io.lines.join("\n"), email).toMatch(re);
    };
    // uma tentativa viva por pedido (índice do R-37): num pedido aguardando pagamento antigo, sem outra cobrança
    const r1 = await oldAwaiting("pre-requesting@exemplo.com");
    await db.payment.create({ data: { orderId: r1.o.orderId, gateway: "teste", method: "pix", amountCents: 100, creationStatus: "requesting", attemptKey: randomUUID() } });
    await run("pre-requesting@exemplo.com", /desconhecid/);
    const r2 = await oldAwaiting("pre-analise@exemplo.com");
    await db.payment.create({ data: { orderId: r2.o.orderId, gateway: "teste", method: "pix", status: "in_analysis", amountCents: 100, externalId: `ana-${r2.o.orderId}` } });
    await run("pre-analise@exemplo.com", /em análise/);
    const r3 = await delivered("pre-efeitos@exemplo.com");
    await db.$executeRaw`UPDATE payments SET refund_effects_due_at = now() WHERE order_id = ${r3.o.orderId}::uuid`;
    await run("pre-efeitos@exemplo.com", /efeitos de estorno/);
    const r4 = await delivered("pre-devolucao@exemplo.com");
    const req = await db.afterSalesRequest.create({ data: { orderId: r4.o.orderId, customerId: r4.c, type: "return", reason: "other", status: "completed" } });
    await db.returnCase.create({ data: { orderId: r4.o.orderId, afterSalesRequestId: req.id, customerId: r4.c, status: "in_transit" } });
    await run("pre-devolucao@exemplo.com", /devolução do pedido/);
    const r5 = await oldAwaiting("pre-sessao-aberta@exemplo.com");
    const sid = randomUUID();
    await db.checkoutSession.create({ data: { id: sid, orderId: r5.o.orderId, gateway: "mercadopago", state: "creating", amountCents: 100, methods: ["pix"], idempotencyKey: `cps-${sid}`,
      externalReference: `INFS-${r5.o.orderNumber}-${sid}`, expectedEnvironment: "homologation", expectedAccountId: "123", termEndsAt: new Date(Date.now() + 600_000) } });
    await db.checkoutSession.update({ where: { id: sid }, data: { state: "open", preferenceId: `pref-${sid}`, checkoutUrl: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=x", envCheck: "match" } });
    await run("pre-sessao-aberta@exemplo.com", /sessão de pagamento/);
    const r6 = await delivered("pre-orfa@exemplo.com");
    await db.checkoutChargeObservation.create({ data: { externalId: String(Date.now()).slice(-9) + "7", verdict: "held_identity", verdictDetail: "session_not_found",
      externalReference: `INFS-${r6.o.orderNumber}-${randomUUID()}`, firstSource: "poll", lastSource: "poll" } });
    await run("pre-orfa@exemplo.com", /retid/);
    const r7 = await delivered("pre-disputa2@exemplo.com");
    await db.checkoutChargeObservation.create({ data: { externalId: String(Date.now()).slice(-9) + "8", orderId: r7.o.orderId, verdict: "held_conflict", disputeOpen: true, disputeKind: "charged_back", firstSource: "poll", lastSource: "poll" } });
    await run("pre-disputa2@exemplo.com", /disputa aberta/);
  }, 120_000);

  it("sessão de pagamento aberta e FORA da validade + folga não bloqueia (D-13); dentro, bloqueia", () => {
    const now = new Date();
    expect(Anon.sessionBlocks({ state: "open", termEndsAt: new Date(now.getTime() - 3 * 86_400_000), createdAt: new Date(now.getTime() - 3 * 86_400_000) }, now)).toBe(false);
    expect(Anon.sessionBlocks({ state: "open", termEndsAt: new Date(now.getTime() - 60_000), createdAt: new Date(now.getTime() - 30 * 60_000) }, now)).toBe(true);
    expect(Anon.sessionBlocks({ state: "unknown", termEndsAt: new Date(0), createdAt: new Date(0) }, now)).toBe(true);
  });

  it("ramo da SESSÃO do canAccessOrder: a conta viva abre o pedido dela; o código emitido ANTES da anonimização não abre", async () => {
    const e = "sessao-ramo@exemplo.com"; const { c, o } = await delivered(e);
    expect(await canAccessOrder(o.orderId, { customerId: c })).toBe(true);
    const ip = "203.0.113.95"; Auth.resetCustomerAuthLimitsForTests(ip, e);
    // código de "Meus pedidos" emitido antes (gravado direto: o envio por e-mail não importa aqui)
    await db.customerAccessCode.create({ data: { email: e, purpose: "order_lookup", orderId: o.orderId, codeHash: "f".repeat(64), expiresAt: new Date(Date.now() + 600_000) } });
    const { runPrivacyAnonymize } = await anonymizeCli();
    expect(await runPrivacyAnonymize(args(e), { interactive: false }, collect())).toBe(0);
    expect(await canAccessOrder(o.orderId, { customerId: c })).toBe(false);
    expect(await db.customerAccessCode.count({ where: { orderId: o.orderId } })).toBe(0);
    expect((await Auth.verifyOrderLookupCode({ email: e, orderNumber: o.orderNumber, code: "123456" }, { ip })).ok).toBe(false);
  }, 60_000);
});
