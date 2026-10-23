/**
 * PR-L2 da LGPD — a lápide sobrevive ao backup (R-08 §14.6), a exceção estreita do trigger (§14.7) e a B-1 do #94 (§14.8),
 * escrito ANTES do código:
 *  - um banco "restaurado" com os dados de antes da anonimização volta a ser anonimizado pela lista de fora, e os arquivos listados
 *    são apagados da pasta restaurada; sem a lista, a prontidão bloqueia;
 *  - os dois restores exigem a escolha (`--lapides` ou `--sem-lapides`; `LAPIDES` ou `SEM_LAPIDES`);
 *  - `support_messages` continua imutável fora da exceção (só o texto do cliente → o marcador, com a flag da transação);
 *  - a troca de dono da conversa grava o corte sob a trava: mensagem do dono anterior com relógio adiantado não vai para o arquivo do novo.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser } from "./helpers/stage26";
import * as Q from "@/modules/quotes/quotes.service";
import * as S from "@/modules/support/support.service";
import { buildPrivacyExport } from "@/modules/privacy/privacy-export.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { env } from "@config/env";

type Out = { out?: (s: string) => void; err?: (s: string) => void };
const anonymizeCli = async () => (await import("../../scripts/ops/privacy-anonymize-cli").catch(() => ({}))) as {
  runPrivacyAnonymize?: (argv: string[], io?: { interactive?: boolean }, deps?: Out) => Promise<number> };
const reapplyCli = async () => (await import("../../scripts/ops/privacy-reapply-cli").catch(() => ({}))) as {
  runPrivacyReapply?: (argv: string[], deps?: Out & { targetUrl?: string }) => Promise<number> };
const tombstonesCli = async () => (await import("../../scripts/ops/privacy-tombstones-cli").catch(() => ({}))) as {
  runPrivacyTombstones?: (argv: string[], deps?: Out) => Promise<number> };
const readinessMod = async () => (await import("@/modules/ops/readiness")) as unknown as {
  privacyTombstonesCheck?: (env: Record<string, string | undefined>) => Promise<{ id: string; status: string; detail: string }> };
const restoreArgs = async () => (await import("../../scripts/ops/backup-restore-args").catch(() => ({}))) as {
  parseBackupRestoreArgs?: (argv: string[]) => { error: string } | { lapides: string | null } };

const EMAIL = "restaurado-l2@exemplo.com";
const OPERADOR = "Eduardo (dono)";
const ANON_RE = /^removido-[0-9a-f]{24}@anonimizado\.invalid$/;
const MARKER = "[removido a pedido do titular]";
const backupDir = mkdtempSync(path.join(tmpdir(), "privacy-restore-destino-"));
const quiet = { out: () => undefined, err: () => undefined };
let ids: Record<string, string> = {};

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
}, 120_000);
afterAll(async () => {
  delete process.env.PRIVACY_ANONYMIZE_CONFIRM; delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("PR-L2 — §14.7: exceção ESTREITA no trigger de support_messages", () => {
  let caseId = ""; let customerMsg = ""; let staffMsg = "";
  beforeAll(async () => {
    const c = await customer("trigger-l2@exemplo.com");
    const sc = await db.supportCase.create({ data: { customerId: c, category: "other", subject: "Trigger", origin: "account", status: "resolved", resolvedAt: new Date() } });
    caseId = sc.id;
    customerMsg = (await db.supportMessage.create({ data: { caseId, authorType: "customer", body: "TEXTO-DO-CLIENTE" } })).id;
    staffMsg = (await db.supportMessage.create({ data: { caseId, authorType: "staff", body: "TEXTO-DA-EQUIPE" } })).id;
  });
  const withFlag = (fn: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<unknown>) =>
    db.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('infinity.privacy_anonymize', 'on', true)`; await fn(tx); });

  it("sem a flag: nem o marcador passa", async () => {
    await expect(db.$executeRaw`UPDATE support_messages SET body = ${MARKER} WHERE id = ${customerMsg}::uuid`).rejects.toThrow(/imutável/);
  });
  it("com a flag: outro texto, mensagem da equipe, outra coluna e DELETE continuam recusados", async () => {
    await expect(withFlag((tx) => tx.$executeRaw`UPDATE support_messages SET body = 'outro texto' WHERE id = ${customerMsg}::uuid`)).rejects.toThrow(/imutável/);
    await expect(withFlag((tx) => tx.$executeRaw`UPDATE support_messages SET body = ${MARKER} WHERE id = ${staffMsg}::uuid`)).rejects.toThrow(/imutável/);
    await expect(withFlag((tx) => tx.$executeRaw`UPDATE support_messages SET body = ${MARKER}, visibility = 'internal' WHERE id = ${customerMsg}::uuid`)).rejects.toThrow(/imutável/);
    await expect(withFlag((tx) => tx.$executeRaw`DELETE FROM support_messages WHERE id = ${customerMsg}::uuid`)).rejects.toThrow(/imutável/);
  });
  it("com a flag, só o texto do cliente → o marcador: passa (e a flag não vaza para a transação seguinte)", async () => {
    await withFlag((tx) => tx.$executeRaw`UPDATE support_messages SET body = ${MARKER} WHERE id = ${customerMsg}::uuid`);
    expect((await db.supportMessage.findUniqueOrThrow({ where: { id: customerMsg } })).body).toBe(MARKER);
    await expect(db.$executeRaw`UPDATE support_messages SET body = ${MARKER} WHERE id = ${customerMsg}::uuid`).rejects.toThrow(/imutável/);
  });
});

describe("PR-L2 — §14.6: lápide, lista de fora e restauração", () => {
  let listFile = ""; let filesDir = ""; let fileKey = "";
  const snapshotBefore: { name: string; phone: string | null; orderId: string; quoteId: string; snapshot: unknown } = { name: "", phone: null, orderId: "", quoteId: "", snapshot: null };

  beforeAll(async () => {
    const c = await db.customer.create({ data: { email: EMAIL, name: "Pessoa Restaurada", phone: "11922223333", isGuest: false, emailVerifiedAt: new Date() } });
    const o = await orderFor(c.id, EMAIL, "delivered");
    await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: new Date(Date.now() - 30 * 86_400_000) } });
    fileKey = `quotes/${randomUUID()}.jpg`;
    await getPrivateFileStorage().put(fileKey, Buffer.from("foto"));
    const q = await db.quote.create({ data: { name: "Pessoa Restaurada", email: EMAIL, phone: "11922223333", message: "MENSAGEM-RESTAURADA" } });
    await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: fileKey, contentType: "image/jpeg", sizeBytes: 4 } });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { customerSnapshot: true } });
    Object.assign(snapshotBefore, { name: c.name, phone: c.phone, orderId: o.orderId, quoteId: q.id, snapshot: order.customerSnapshot });
    ids = { c: c.id };
    const { runPrivacyAnonymize } = await anonymizeCli();
    expect(typeof runPrivacyAnonymize).toBe("function");
    expect(await runPrivacyAnonymize!(["--email", EMAIL, "--operador", OPERADOR, "--pedido", "registro restaurado", "--identidade", "resposta-do-email-cadastrado"], { interactive: false }, quiet)).toBe(0);
  }, 120_000);

  it("a lista de fora foi gravada no destino do backup como objeto NOVO (sem a referência do e-mail, sem o e-mail)", async () => {
    const dir = path.join(backupDir, "infinity-lapides");
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBe(1);
    const text = readFileSync(path.join(dir, files[0]!), "utf8");
    expect(text).not.toContain(EMAIL);
    const list = JSON.parse(text) as { kind: string; lapides: { cliente: string; emailAnonimizado: string; arquivos: string[] }[] };
    expect(list.kind).toBe("infinity-privacy-tombstones");
    expect(list.lapides[0]).toMatchObject({ cliente: ids.c });
    expect(list.lapides[0]!.emailAnonimizado).toMatch(ANON_RE);
    expect(list.lapides[0]!.arquivos).toContain(fileKey);
    listFile = path.join(backupDir, "lista.json"); writeFileSync(listFile, text);
  });

  it("`ops:privacy-tombstones --saida` grava uma cópia; opção errada é recusada", async () => {
    const { runPrivacyTombstones } = await tombstonesCli();
    expect(typeof runPrivacyTombstones).toBe("function");
    const out = mkdtempSync(path.join(tmpdir(), "privacy-lista-copia-"));
    try {
      expect(await runPrivacyTombstones!(["--saida", out], quiet)).toBe(0);
      expect(readdirSync(out).some((f) => f.startsWith("lapides-") && f.endsWith(".json"))).toBe(true);
      expect(await runPrivacyTombstones!(["--exprotar"], quiet)).toBe(2);
    } finally { rmSync(out, { recursive: true, force: true }); }
  });

  it("restaurar um backup ANTERIOR (dados de volta, sem a lápide) e reaplicar a lista: o titular é anonimizado de novo e o arquivo sai da pasta restaurada", async () => {
    // simula o banco restaurado de um backup de ANTES da anonimização: dados reais de volta, sem a lápide, com a marca de restauração
    await db.$executeRaw`DELETE FROM coupon_subject_marks`;
    await db.$executeRaw`DELETE FROM privacy_tombstones`;
    await db.$executeRaw`UPDATE customers SET email = ${EMAIL}, name = ${snapshotBefore.name}, phone = ${snapshotBefore.phone}, deleted_at = NULL, email_verified_at = now() WHERE id = ${ids.c}::uuid`;
    await db.$executeRaw`UPDATE orders SET customer_snapshot = ${JSON.stringify(snapshotBefore.snapshot)}::jsonb WHERE id = ${snapshotBefore.orderId}::uuid`;
    await db.$executeRaw`UPDATE quotes SET email = ${EMAIL}, name = 'Pessoa Restaurada', message = 'MENSAGEM-RESTAURADA' WHERE id = ${snapshotBefore.quoteId}::uuid`;
    await db.$executeRaw`INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'backup-restore')`;
    filesDir = mkdtempSync(path.join(tmpdir(), "privacy-pasta-restaurada-"));
    mkdirSync(path.join(filesDir, "private", "quotes"), { recursive: true });
    writeFileSync(path.join(filesDir, "private", ...fileKey.split("/")), "foto");

    const check = (await readinessMod()).privacyTombstonesCheck;
    expect(typeof check).toBe("function");
    expect((await check!({ APP_ENV: "production", NODE_ENV: "production" })).status).toBe("BLOCKED");   // restaurado e ainda não reaplicado

    const { runPrivacyReapply } = await reapplyCli();
    expect(typeof runPrivacyReapply).toBe("function");
    expect(await runPrivacyReapply!(["--lista", listFile, "--pasta", filesDir], { ...quiet, targetUrl: env.DATABASE_URL })).toBe(0);

    const c = await db.customer.findUniqueOrThrow({ where: { id: ids.c } });
    expect(c.email).toMatch(ANON_RE);
    expect(c.name).toBe("Cliente removido");
    expect(c.deletedAt).not.toBeNull();
    const o = await db.order.findUniqueOrThrow({ where: { id: snapshotBefore.orderId }, select: { customerSnapshot: true } });
    expect((o.customerSnapshot as { email: string }).email).toMatch(ANON_RE);
    expect((await db.quote.findUniqueOrThrow({ where: { id: snapshotBefore.quoteId } })).email).toMatch(ANON_RE);
    expect(existsSync(path.join(filesDir, "private", ...fileKey.split("/")))).toBe(false);
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM privacy_tombstones WHERE reapplied_at IS NOT NULL`;
    expect(n).toBe(1);
    expect((await check!({ APP_ENV: "production", NODE_ENV: "production" })).status).not.toBe("BLOCKED");
    // idempotente (uma reaplicação que caiu no meio é refeita com a marca ainda aberta)
    await db.$executeRaw`INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'manual')`;
    expect(await runPrivacyReapply!(["--lista", listFile, "--pasta", filesDir], { ...quiet, targetUrl: env.DATABASE_URL })).toBe(0);
    rmSync(filesDir, { recursive: true, force: true });
  }, 60_000);

  it("lista adulterada (formato errado, chave de arquivo com '..') é recusada sem mudar nada", async () => {
    const { runPrivacyReapply } = await reapplyCli();
    const bad = path.join(backupDir, "ruim.json");
    writeFileSync(bad, JSON.stringify({ v: 1, kind: "infinity-privacy-tombstones", geradoEm: new Date().toISOString(),
      lapides: [{ id: randomUUID(), criadaEm: new Date().toISOString(), cliente: null, emailAnonimizado: "x@y.z", orcamentos: [], pedidos: [], arquivos: ["../../fora.txt"] }] }));
    expect(await runPrivacyReapply!(["--lista", bad], { ...quiet, targetUrl: env.DATABASE_URL })).toBe(2);
  });

  it("lápide não exportada (destino fora do ar): a prontidão bloqueia em produção", async () => {
    await db.$executeRaw`UPDATE privacy_tombstones SET exported_at = NULL`;
    const check = (await readinessMod()).privacyTombstonesCheck!;
    const r = await check({ APP_ENV: "production", NODE_ENV: "production" });
    expect(r.status).toBe("BLOCKED");
    expect(r.detail).toMatch(/lista de fora|export/i);
    const { runPrivacyTombstones } = await tombstonesCli();
    expect(await runPrivacyTombstones!(["--exportar"], quiet)).toBe(0);
    expect((await check({ APP_ENV: "production", NODE_ENV: "production" })).status).toBe("READY");
  });

  it("os dois restores exigem a escolha: `--lapides <arquivo>` ou `--sem-lapides`; `LAPIDES` ou `SEM_LAPIDES` no restore.sh", async () => {
    const { parseBackupRestoreArgs } = await restoreArgs();
    expect(typeof parseBackupRestoreArgs).toBe("function");
    const base = ["--arquivo", "b.ibk", "--chave", "k.chave-backup", "--pasta", "nova"];
    expect(parseBackupRestoreArgs!(base)).toHaveProperty("error");
    expect(parseBackupRestoreArgs!([...base, "--lapides", "lista.json"])).toMatchObject({ lapides: "lista.json" });
    expect(parseBackupRestoreArgs!([...base, "--sem-lapides"])).toMatchObject({ lapides: null });
    expect(parseBackupRestoreArgs!([...base, "--lapides", "lista.json", "--sem-lapides"])).toHaveProperty("error");
    // B-B3 da revisão do #99: contra o CÓDIGO do script (comentários e textos de `echo` fora), não contra o que ele diz
    const code = readFileSync(path.resolve(__dirname, "../../scripts/ops/restore.sh"), "utf8").split(/\r?\n/)
      .filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/echo\s+"[^"]*"/g, "echo")).join("\n");
    // V-44: só trechos, com mensagem curta (um `toMatch` sobre o arquivo o despejaria inteiro no log ao falhar)
    const lines = code.split("\n").map((l) => l.trim());
    const after = (needle: string, n = 3) => { const i = lines.findIndex((l) => l.includes(needle)); return i < 0 ? [] : lines.slice(i, i + n); };
    expect(after('[ -z "${LAPIDES:-}" ] && [ "${SEM_LAPIDES:-0}" != "1" ]; then', 2).some((l) => l.includes("exit 1")), "sem LAPIDES nem SEM_LAPIDES → exit 1").toBe(true);
    expect(code.includes("INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'restore.sh')"), "grava a marca").toBe(true);
    expect(code.includes('pnpm -s ops:privacy-reapply --lista "$LAPIDES" --pasta "$PASTA"'), "reaplica com a pasta").toBe(true);
    expect(code.includes('pnpm -s ops:privacy-reapply --lista "$LAPIDES" --sem-pasta'), "reaplica sem a pasta").toBe(true);
    // a marca é obrigatória: falhar ao gravá-la sai com erro (baixa B-B1)
    expect(after("INSERT INTO privacy_restore_marks", 3).some((l) => l === "exit 1"), "falha da marca → exit 1").toBe(true);
  });
});

describe("PR-L2 — §14.8 (B-1 do #94): o corte da troca de dono é lido SOB a trava", () => {
  it("mensagem do dono anterior gravada com relógio à frente do `now` da equipe NÃO vai para o arquivo do dono novo", async () => {
    setEmailSenderForTests(new RecordingSender());
    try {
      const atendimento = await staffUser("atendimento", "bia.l2@exemplo.com", "Bia L2");
      const antigo = "dono-antigo-l2@exemplo.com"; await customer(antigo);
      const r = await Q.requestQuote({ name: "Cliente Orçamento", email: antigo, phone: "11999994444", items: [{ offerId: ctx.off100, quantity: 1 }] });
      await S.sendStaffConversationMessage(atendimento, { kind: "quote", id: r.quoteId }, { message: "PARA-O-DONO-ANTIGO", k: randomUUID() });
      const sc = await db.supportCase.findFirstOrThrow({ where: { quoteId: r.quoteId } });
      const t0 = new Date();
      // o dono anterior escreve com o relógio ADIANTADO em relação ao `now` que a equipe vai usar (como na corrida: o now é lido antes da trava)
      await db.supportMessage.create({ data: { caseId: sc.id, authorType: "customer", body: "MENSAGEM-TARDIA-DO-DONO-ANTIGO", createdAt: new Date(t0.getTime() + 5_000) } });
      const novo = "dono-novo-l2@exemplo.com"; await customer(novo);
      await db.quote.update({ where: { id: r.quoteId }, data: { email: novo } });
      await S.sendStaffConversationMessage(atendimento, { kind: "quote", id: r.quoteId }, { message: "PARA-O-DONO-NOVO", k: randomUUID() }, { now: t0 });
      const a = await db.auditLog.findFirstOrThrow({ where: { action: "support.case.customer_relinked", entityId: sc.id }, orderBy: { createdAt: "desc" } });
      const after = a.after as { desdeMensagem?: string; anterioresAte?: string };
      expect(after.desdeMensagem).toMatch(/^[0-9a-f-]{36}$/);
      expect(after.anterioresAte).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      const e = await buildPrivacyExport(novo);
      const all = JSON.stringify(e?.arquivo ?? {});
      expect(all).toContain("PARA-O-DONO-NOVO");
      expect(all).not.toContain("MENSAGEM-TARDIA-DO-DONO-ANTIGO");
      expect(all).not.toContain("PARA-O-DONO-ANTIGO");
    } finally { setEmailSenderForTests(null); }
  }, 60_000);
});
