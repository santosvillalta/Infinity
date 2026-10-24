/**
 * Revisão da junção do #102 (Revisor 2, `fb7f810`, comentário 6370585259) — escrito ANTES das correções (R-08_L4 §14):
 *  - MÉDIA-1: o painel não muda à mão um pedido feito pela Minha conta (a exclusão REAL seguiria e o registro mentiria); o sistema fecha a
 *    linha CERTA (a ligada a cada exclusão);
 *  - MÉDIA-2: uma falha do registro nunca desfaz o cancelamento nem o "não fui eu" (o registro é gravado DEPOIS do commit);
 *  - baixas: a "Correção" desfeita pelo "não fui eu" não fica "Atendido" com o e-mail do invasor; a Prontidão (recusas "chave" não escondem a
 *    rodada velha; ligada com só ensaio = ATENÇÃO; rodada velha em produção com `on` = BLOQUEADO); número do registro repetido não vira
 *    "já pendente"; a fila da equipe não mistura as linhas que o sistema resolve sozinho.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { setupStore } from "./helpers/stage25";
import { RecordingSender, staffUser } from "./helpers/stage26";
import * as Auth from "@/modules/customers/customer-auth.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import * as Account from "@/modules/privacy/privacy-account.service";
import * as Change from "@/modules/privacy/email-change.service";
import * as Req from "@/modules/privacy/privacy-requests.service";
import type { SessionUser } from "@/modules/auth/rbac";

const mail = new RecordingSender();
const backupDir = mkdtempSync(path.join(tmpdir(), "l4-juncao2-destino-"));
const flush = async () => { await Change.settleEmailChangeIssuesForTests(); await new Promise((r) => setTimeout(r, 40)); };
const codeIn = (to: string) => { const m = mail.sent.filter((x) => x.to === to).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)?.[1] ?? null : null; };
const linkIn = (to: string, p: string) => { const m = mail.sent.filter((x) => x.to === to).map((x) => x.text).reverse().find((t) => t.includes(p));
  return m ? new RegExp(`${p.replace(/[/?]/g, "\\$&")}[?]t=([A-Za-z0-9_-]+)`).exec(m)?.[1] ?? null : null; };
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const rowsOf = (customerId: string) => db.privacyRequest.findMany({ where: { customerId }, orderBy: { number: "asc" } });
let adm: SessionUser;

let seq = 0;
async function account(email: string) {
  const c = await db.customer.create({ data: { email, name: "Titular da Junção 2", phone: "11911112222", isGuest: false, emailVerifiedAt: new Date() } });
  const token = `sessao-juncao2-${++seq}-${randomBytes(16).toString("hex")}`;
  await db.customerSession.create({ data: { customerId: c.id, tokenHash: Auth.sessionTokenHash(token), expiresAt: new Date(Date.now() + 86_400_000) } });
  return { id: c.id, email, token };
}
async function askDeletion(a: { email: string; token: string }) {
  expect(await Account.requestDeletionCode(a.token)).toMatchObject({ status: "sent" });
  await flush();
  return Account.confirmDeletion(a.token, { code: codeIn(a.email), confirm: "EXCLUIR" });
}
const due = (customerId: string) => db.accountDeletionRequest.updateMany({ where: { customerId, status: "pending" }, data: { requestedAt: daysAgo(8), executeAfter: daysAgo(1) } });
/** o registro "cai" (simula a tabela fora, a falha que a revisão provou): toda atualização em `privacy_requests` dá erro no Postgres */
async function registryDown<T>(fn: () => Promise<T>) {
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION l4_registro_fora() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'registro fora do ar'; END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe(`CREATE TRIGGER l4_registro_fora BEFORE UPDATE ON privacy_requests FOR EACH ROW EXECUTE FUNCTION l4_registro_fora()`);
  try { return await fn(); } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS l4_registro_fora ON privacy_requests`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS l4_registro_fora()`);
  }
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  adm = await staffUser("admin", "adm-juncao2@exemplo.com", "Administração Junção 2");
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  setEmailSenderForTests(mail);
}, 120_000);
beforeEach(() => { Auth.resetCustomerAuthLimitsForTests("198.51.100.141"); });
afterAll(async () => {
  setEmailSenderForTests(null); delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true });
});

describe("MÉDIA-1 — o painel não muda à mão um pedido da Minha conta; o sistema fecha a linha certa", () => {
  it("'Cancelado', 'Recusado' ou 'Atendido' pelo painel numa linha da Minha conta: recusado, nada muda", async () => {
    const a = await account("painel.conta@exemplo.com");
    expect(await askDeletion(a)).toMatchObject({ ok: true });
    const [r] = await rowsOf(a.id);
    for (const status of ["cancelled", "refused", "done"]) {
      await expect(Req.changeRequestStatusFromPanel(adm, { id: r!.id, status })).rejects.toThrow(/Minha conta/);
    }
    expect((await rowsOf(a.id))[0]).toMatchObject({ status: "in_progress" });
  });
  it("a tela não mostra o 'Mudar a situação' para as linhas da Minha conta", () => {
    const page = readFileSync(path.join("src", "app", "(admin)", "admin", "privacidade", "page.tsx"), "utf8");
    expect(page).toMatch(/r\.channel !== "account"/);
  });
  it("duas exclusões da mesma conta (a 1ª cancelada, a 2ª executada): cada linha fecha com o SEU desfecho", async () => {
    const a = await account("duas.exclusoes@exemplo.com");
    expect(await askDeletion(a)).toMatchObject({ ok: true });
    expect(await Account.cancelDeletionFromAccount(a.token)).toMatchObject({ status: "cancelled" });
    expect(await askDeletion(a)).toMatchObject({ ok: true });
    await due(a.id);
    expect(await Account.runDueDeletions()).toMatchObject({ done: 1 });
    const rows = await rowsOf(a.id);
    expect(rows.map((r) => r.status)).toEqual(["cancelled", "done"]);
    // cada linha do registro tem o desfecho da SUA exclusão (cancelada ↔ "Cancelado"; executada ↔ "Atendido")
    const dels = new Map((await db.accountDeletionRequest.findMany({ where: { customerId: a.id } })).map((d) => [d.id, d.status]));
    expect(rows.map((r) => dels.get((r.detail as { exclusao: string }).exclusao))).toEqual(["cancelled", "done"]);
  });
});

describe("MÉDIA-2 — uma falha do registro nunca desfaz o cancelamento nem o 'não fui eu'", () => {
  it("cancelar pela conta com o registro fora do ar: a exclusão é CANCELADA mesmo assim (o pedido fica em andamento, visível)", async () => {
    const a = await account("cancela.registro.fora@exemplo.com");
    expect(await askDeletion(a)).toMatchObject({ ok: true });
    const r = await registryDown(() => Account.cancelDeletionFromAccount(a.token));
    expect(r).toMatchObject({ status: "cancelled" });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "cancelled" });
    expect((await rowsOf(a.id))[0]).toMatchObject({ status: "in_progress" });
  });
  it("cancelar pelo link com o registro fora do ar: cancelada", async () => {
    const a = await account("link.registro.fora@exemplo.com");
    expect(await askDeletion(a)).toMatchObject({ ok: true });
    await flush();
    const token = linkIn(a.email, "/conta/cancelar-exclusao")!;
    expect(await registryDown(() => Account.cancelDeletionByToken(token))).toMatchObject({ status: "cancelled" });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "cancelled" });
  });
  it("'não fui eu' com o registro fora do ar: o e-mail volta, as sessões caem e a exclusão do invasor é cancelada", async () => {
    const from = "vitima.juncao2@exemplo.com"; const to = "invasor.juncao2@exemplo.com";
    const a = await account(from);
    expect(await Change.requestEmailChange(a.token, to)).toMatchObject({ status: "sent" });
    await flush();
    expect(await Change.confirmEmailChange(a.token, { currentCode: codeIn(from), newCode: codeIn(to) })).toMatchObject({ ok: true });
    await flush();
    const revert = linkIn(from, "/conta/nao-fui-eu")!;
    const del = await db.accountDeletionRequest.create({ data: { customerId: a.id, executeAfter: new Date(Date.now() + 7 * 86_400_000), cancelTokenHash: "c".repeat(64) } });
    await Req.recordPrivacyRequest(db, { kind: "anonymize", channel: "account", email: to, customerId: a.id, status: "in_progress", detail: { exclusao: del.id } });
    expect(await registryDown(() => Change.revertEmailChange(revert))).toMatchObject({ status: "reverted" });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe(from);
    expect(await db.customerSession.count({ where: { customerId: a.id, revokedAt: null } })).toBe(0);
    expect(await db.accountDeletionRequest.findUniqueOrThrow({ where: { id: del.id } })).toMatchObject({ status: "cancelled" });
  });
});

describe("baixas da revisão da junção", () => {
  it("'não fui eu' desfaz a troca: a 'Correção' deixa de ser 'Atendido' e não guarda mais o e-mail do invasor", async () => {
    const from = "antigo.titular@exemplo.com"; const to = "novo.invasor@exemplo.com";   // iniciais diferentes: a máscara prova qual e-mail ficou
    const a = await account(from);
    expect(await Change.requestEmailChange(a.token, to)).toMatchObject({ status: "sent" });
    await flush();
    expect(await Change.confirmEmailChange(a.token, { currentCode: codeIn(from), newCode: codeIn(to) })).toMatchObject({ ok: true });
    const done = (await rowsOf(a.id)).find((r) => r.kind === "correction")!;
    expect(done).toMatchObject({ status: "done", subjectMask: "n***@exemplo.com" });                       // a troca feita: o e-mail NOVO
    await flush();
    expect(await Change.revertEmailChange(linkIn(from, "/conta/nao-fui-eu")!)).toMatchObject({ status: "reverted" });
    const after = await db.privacyRequest.findUniqueOrThrow({ where: { id: done.id } });
    expect(after).toMatchObject({ status: "cancelled", subjectMask: "a***@exemplo.com", subjectRef: Auth.auditEmailRef("privacy_request", from) });
    expect(typeof (after.detail as { desfeitaEm?: unknown }).desfeitaEm).toBe("string");
  });

  it("número do registro repetido (sequência atrasada): a exclusão NÃO responde 'já pendente' — dá erro e nada fica pendente", async () => {
    const a = await account("sequencia.atrasada@exemplo.com");
    const [{ max }] = await db.$queryRaw<{ max: number }[]>`SELECT max(number)::int AS max FROM privacy_requests`;
    await db.$executeRawUnsafe(`SELECT setval('privacy_requests_number_seq', ${max - 1}, true)`);
    try {
      expect(await Account.requestDeletionCode(a.token)).toMatchObject({ status: "sent" });
      await flush();
      await expect(Account.confirmDeletion(a.token, { code: codeIn(a.email), confirm: "EXCLUIR" })).rejects.toThrow();
      expect(await db.accountDeletionRequest.count({ where: { customerId: a.id } })).toBe(0);
    } finally {
      await db.$executeRawUnsafe(`SELECT setval('privacy_requests_number_seq', (SELECT max(number) FROM privacy_requests), true)`);
    }
  });

  it("fila da equipe: a exclusão em andamento da Minha conta (o sistema resolve) fica fora de 'Em aberto' — na aba própria; atrasada, volta à fila", async () => {
    const a = await account("fila.sistema@exemplo.com");
    expect(await askDeletion(a)).toMatchObject({ ok: true });
    const [r] = await rowsOf(a.id);
    const ids = async (filter: string) => (await Req.listPrivacyRequests(adm, { filter } as never)).map((x) => x.id);
    expect(await ids("open")).not.toContain(r!.id);
    expect(await ids("account")).toContain(r!.id);
    await db.privacyRequest.update({ where: { id: r!.id }, data: { receivedAt: daysAgo(17), dueAt: daysAgo(2) } });   // passou do prazo sem o sistema fechar → a equipe vê
    expect(await ids("open")).toContain(r!.id);
  });
});

describe("baixas da Prontidão", () => {
  type Check = { status: string; detail: string };
  const runCheck = async (env: Record<string, string>) =>
    ((await import("@/modules/ops/readiness")) as unknown as { privacyRetentionRunCheck: (e: Record<string, string>) => Promise<Check> }).privacyRetentionRunCheck(env);
  const PROD_ON = { NODE_ENV: "production", APP_ENV: "production", PRIVACY_RETENTION: "on" };
  const log = (action: string, after: object, hoursAgo: number) => db.auditLog.create({ data: { actorType: "system", action, entityType: "privacy",
    after: after as never, createdAt: new Date(Date.now() - hoursAgo * 3_600_000) } });
  beforeEach(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "privacy.retention" } } }); });
  it("rodada de verdade velha em produção com `on`: BLOQUEADO (o worker parou e a política promete os prazos)", async () => {
    await log("privacy.retention.run", { dryRun: false, pasta: false }, 30);
    expect((await runCheck(PROD_ON)).status).toBe("BLOCKED");
  });
  it("25 recusas por 'chave' depois não escondem a rodada velha", async () => {
    await log("privacy.retention.run", { dryRun: false, pasta: false }, 30);
    for (let i = 0; i < 25; i++) await log("privacy.retention.refused", { reason: "chave", dryRun: false }, 1);
    const c = await runCheck(PROD_ON);
    expect(c.status).toBe("BLOCKED");
    expect(c.detail, "o motivo é a rodada velha (worker parado), não a recusa por chave").toMatch(/worker/);
  });
  it("chave ligada (`on`) mas a última rodada foi ENSAIO: ATENÇÃO (a limpeza de verdade ainda não rodou)", async () => {
    await log("privacy.retention.run", { dryRun: true, pasta: false }, 1);
    const c = await runCheck(PROD_ON);
    expect(c.status).toBe("WARNING");
    expect(c.detail).toMatch(/ensaio/i);
  });
});
