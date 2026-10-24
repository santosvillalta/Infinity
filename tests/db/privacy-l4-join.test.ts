/**
 * Junção do #102 (LGPD PR-L4) com a main do #101 + #103 (L3) — escrito ANTES do código da junção (R-08_L4 §13):
 *  - o que o titular pede pela Minha conta entra no REGISTRO dos pedidos (`privacy_requests`, canal "Minha conta"): exclusão (aberta →
 *    atendida com `anonymizedAt` / recusada / cancelada pela conta, pelo link ou pelo "não fui eu"), cópia baixada (atendida com
 *    `exportedAt`) e troca de e-mail (correção atendida) — sem o e-mail real (só máscara e HMAC);
 *  - D-12: o IP do login pelo Google chega ao registro de login nos DOIS caminhos (o retorno e o código de 6 dígitos);
 *  - baixas da aprovação (6367868881): a Prontidão avisa rodada velha (> 24 h, worker parado); no ensaio, o texto diz "ficariam de fora";
 *    a exclusão de arquivo do titular (`deleteSubjectFiles`, usada pelo L2/L3) não conta "não existe" como apagado sem a pasta privada.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as Auth from "@/modules/customers/customer-auth.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import * as Account from "@/modules/privacy/privacy-account.service";
import * as Change from "@/modules/privacy/email-change.service";
import { recordPrivacyRequest } from "@/modules/privacy/privacy-requests.service";
import { deleteSubjectFiles } from "@/modules/privacy/privacy-anonymize.service";

const mail = new RecordingSender();
const backupDir = mkdtempSync(path.join(tmpdir(), "l4-juncao-destino-"));
const IP = "198.51.100.140";
const flush = async () => { await Change.settleEmailChangeIssuesForTests(); await new Promise((r) => setTimeout(r, 40)); };
const codeIn = (to: string) => { const m = mail.sent.filter((x) => x.to === to).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)?.[1] ?? null : null; };
const linkIn = (to: string, p: string) => { const m = mail.sent.filter((x) => x.to === to).map((x) => x.text).reverse().find((t) => t.includes(p));
  return m ? new RegExp(`${p.replace(/[/?]/g, "\\$&")}[?]t=([A-Za-z0-9_-]+)`).exec(m)?.[1] ?? null : null; };
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const requestsOf = (customerId: string) => db.privacyRequest.findMany({ where: { customerId }, orderBy: { number: "asc" } });

let seq = 0;
async function account(email: string) {
  const c = await db.customer.create({ data: { email, name: "Titular da Junção", phone: "11911112222", isGuest: false, emailVerifiedAt: new Date() } });
  const token = `sessao-juncao-${++seq}-${randomBytes(16).toString("hex")}`;
  await db.customerSession.create({ data: { customerId: c.id, tokenHash: Auth.sessionTokenHash(token), expiresAt: new Date(Date.now() + 86_400_000) } });
  return { id: c.id, email, token };
}
async function pendingFor(email: string) {
  const a = await account(email);
  expect(await Account.requestDeletionCode(a.token)).toMatchObject({ status: "sent" });
  await flush();
  expect(await Account.confirmDeletion(a.token, { code: codeIn(a.email), confirm: "EXCLUIR" })).toMatchObject({ ok: true });
  await flush();
  return { ...a, cancel: linkIn(a.email, "/conta/cancelar-exclusao")! };
}
const due = (customerId: string) => db.accountDeletionRequest.updateMany({ where: { customerId, status: "pending" }, data: { requestedAt: daysAgo(8), executeAfter: daysAgo(1) } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  setEmailSenderForTests(mail);
}, 120_000);
beforeEach(() => { Auth.resetCustomerAuthLimitsForTests(IP); });
afterAll(async () => {
  setEmailSenderForTests(null); delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH; delete process.env.CUSTOMER_LOGIN_IP_LOG;
  rmSync(backupDir, { recursive: true, force: true });
});

describe("registro dos pedidos × Minha conta (PR-L3)", () => {
  it("pedir a exclusão abre um pedido 'Exclusão' pela Minha conta, em andamento, ligado à exclusão — sem o e-mail real", async () => {
    const a = await pendingFor("registro.excluir@exemplo.com");
    const del = await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } });
    const [r] = await requestsOf(a.id);
    expect(r).toMatchObject({ kind: "anonymize", channel: "account", status: "in_progress", subjectMask: "r***@exemplo.com" });
    expect((r!.detail as { exclusao?: string }).exclusao).toBe(del.id);
    expect(JSON.stringify(r)).not.toContain(a.email);
  });
  it("cancelar pela conta e pelo link fecha o pedido como 'Cancelado'", async () => {
    const a = await pendingFor("registro.cancela.conta@exemplo.com");
    expect(await Account.cancelDeletionFromAccount(a.token)).toMatchObject({ status: "cancelled" });
    expect((await requestsOf(a.id))[0]).toMatchObject({ status: "cancelled" });
    const b = await pendingFor("registro.cancela.link@exemplo.com");
    expect(await Account.cancelDeletionByToken(b.cancel)).toMatchObject({ status: "cancelled" });
    expect((await requestsOf(b.id))[0]).toMatchObject({ status: "cancelled" });
  });
  it("executada pelo job: o pedido vira 'Atendido' com `anonymizedAt` (o mesmo que o painel exige)", async () => {
    const a = await pendingFor("registro.executa@exemplo.com");
    await due(a.id);
    expect(await Account.runDueDeletions()).toMatchObject({ done: 1 });
    const [r] = await requestsOf(a.id);
    expect(r).toMatchObject({ status: "done" });
    expect(r!.doneAt).toBeInstanceOf(Date);
    expect(typeof (r!.detail as { anonymizedAt?: unknown }).anonymizedAt).toBe("string");
  });
  it("recusada pelo job (pré-condição que surgiu na carência): o pedido vira 'Recusado' com os motivos do sistema", async () => {
    const a = await pendingFor("registro.recusa@exemplo.com");
    await orderFor(a.id, a.email, "paid");
    await due(a.id);
    expect(await Account.runDueDeletions()).toMatchObject({ blocked: 1 });
    const [r] = await requestsOf(a.id);
    expect(r).toMatchObject({ status: "refused" });
    expect(((r!.detail as { motivos?: unknown[] }).motivos ?? []).length).toBeGreaterThan(0);
  });
  it("'não fui eu' que cancela uma exclusão pendente também cancela o pedido", async () => {
    const from = "registro.vitima@exemplo.com"; const to = "registro.atacante@exemplo.com";
    const a = await account(from);
    expect(await Change.requestEmailChange(a.token, to)).toMatchObject({ status: "sent" });
    await flush();
    expect(await Change.confirmEmailChange(a.token, { currentCode: codeIn(from), newCode: codeIn(to) })).toMatchObject({ ok: true });
    await flush();
    const revert = linkIn(from, "/conta/nao-fui-eu")!;
    const del = await db.accountDeletionRequest.create({ data: { customerId: a.id, executeAfter: new Date(Date.now() + 7 * 86_400_000), cancelTokenHash: "b".repeat(64) } });
    await recordPrivacyRequest(db, { kind: "anonymize", channel: "account", email: to, customerId: a.id, status: "in_progress", detail: { exclusao: del.id } });
    expect(await Change.revertEmailChange(revert)).toMatchObject({ status: "reverted" });
    const reqs = await requestsOf(a.id);
    expect(reqs.find((r) => r.kind === "anonymize")).toMatchObject({ status: "cancelled" });
  });
  it("a troca de e-mail que o 'não fui eu' desfez: a 'Correção' fica 'Cancelado' (a troca feita e não desfeita: `privacy-l4-join2.test.ts`)", async () => {
    const reqs = await requestsOf((await db.customer.findFirstOrThrow({ where: { email: "registro.vitima@exemplo.com" } })).id);
    const corr = reqs.find((r) => r.kind === "correction");
    expect(corr).toMatchObject({ channel: "account", status: "cancelled" });
    expect(JSON.stringify(corr)).not.toMatch(/registro\.(vitima|atacante)/);
  });
  it("cópia baixada pela Minha conta: pedido 'Cópia' atendido com `exportedAt`", async () => {
    const a = await account("registro.baixar@exemplo.com");
    expect(await Account.requestDataExportCode(a.token)).toMatchObject({ status: "sent" });
    await flush();
    expect(await Account.downloadMyData(a.token, "txt", codeIn(a.email))).toMatchObject({ ok: true });
    const [r] = await requestsOf(a.id);
    expect(r).toMatchObject({ kind: "export", channel: "account", status: "done" });
    expect(typeof (r!.detail as { exportedAt?: unknown }).exportedAt).toBe("string");
  });
});

describe("D-12 × #101: o IP do login pelo Google nos dois caminhos", () => {
  const events = (id: string) => db.$queryRaw<{ ip: string | null; method: string }[]>`SELECT ip, method FROM customer_login_events WHERE customer_id = ${id}::uuid`;
  beforeAll(() => { process.env.CUSTOMER_LOGIN_IP_LOG = "on"; });
  it("Gmail (entra direto): o IP vai para o registro de login", async () => {
    const r = await Auth.signInWithVerifiedEmail({ email: "juncao.ip.ficticio@gmail.com", name: "Google" }, "google", { ip: IP });
    expect(r.ok).toBe(true);
    expect(await events((r as { customerId: string }).customerId)).toEqual([{ ip: IP, method: "google" }]);
  });
  it("fora do Gmail (com o código de 6 dígitos): o IP também vai", async () => {
    const email = "juncao.ip.codigo@exemplo.com";
    await db.customer.create({ data: { email, name: "Dona", emailVerifiedAt: new Date() } });
    const r = await Auth.signInWithVerifiedEmail({ email, name: "Google" }, "google", { ip: IP });
    if (r.ok || r.reason !== "code") throw new Error("esperava o pedido de código");
    await flush();
    const ok = await Auth.signInWithGoogleCode({ code: codeIn(email) }, r.ticket, { ip: IP });
    expect(ok).toMatchObject({ ok: true });
    expect(await events((ok as { customerId: string }).customerId)).toEqual([{ ip: IP, method: "google" }]);
  });
});

describe("baixas da aprovação (6367868881)", () => {
  type Check = { status: string; detail: string };
  const runCheck = async (env: Record<string, string>) =>
    ((await import("@/modules/ops/readiness")) as unknown as { privacyRetentionRunCheck: (e: Record<string, string>) => Promise<Check> }).privacyRetentionRunCheck(env);
  const PROD_ON = { NODE_ENV: "production", APP_ENV: "production", PRIVACY_RETENTION: "on" };
  const ran = (after: object, hoursAgo: number) => db.auditLog.create({ data: { actorType: "system", action: "privacy.retention.run", entityType: "privacy",
    after: { counts: {}, skipped: [], ...after } as never, createdAt: new Date(Date.now() - hoursAgo * 3_600_000) } });
  beforeEach(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "privacy.retention" } } }); });
  it("rodada ok há mais de 24 h (worker parado): ATENÇÃO fora de produção (em produção com `on`, BLOQUEADO — join2); recente: pronta", async () => {
    await ran({ dryRun: false, pasta: false }, 30);
    const old = await runCheck({ NODE_ENV: "test", PRIVACY_RETENTION: "on" });
    expect(old.status).toBe("WARNING");
    expect(old.detail).toMatch(/worker/i);
    await ran({ dryRun: false, pasta: false }, 1);
    expect((await runCheck(PROD_ON)).status).toBe("READY");
  });
  it("ensaio sem a pasta: o texto diz o que 'ficaria de fora' na limpeza de verdade (não que 'não está sendo limpo')", async () => {
    await ran({ dryRun: true, pasta: true }, 1);
    const c = await runCheck({ ...PROD_ON, PRIVACY_RETENTION: "ensaio" });
    expect(c.status).toBe("WARNING");
    expect(c.detail).toMatch(/ficariam de fora/);
    expect(c.detail).not.toMatch(/NÃO estão sendo limpos/);
  });
  it("deleteSubjectFiles sem a pasta privada: nada conta como apagado (tudo fica pendente na lápide)", async () => {
    const keys = ["quotes/x/foto-1.jpg", "documents/y/nota.pdf"];
    expect(await deleteSubjectFiles(keys, { root: path.join(tmpdir(), `nao-existe-${randomBytes(6).toString("hex")}`) })).toEqual(keys);
  });
});
