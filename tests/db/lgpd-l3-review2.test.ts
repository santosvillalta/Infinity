/**
 * LGPD, PR-L3 — revisão do delta do #103 (`f71d59a`, comentário 6366557509; R-08 §15.10). Escrito ANTES da correção: na head revisada, cada
 * teste falha pelo motivo certo. MÉDIA-1: o "não fui eu" CONTESTADO (e-mail antigo ocupado sem login) deixava a exclusão pedida pelo invasor
 * correr; uma troca de e-mail ainda aberta (no prazo do "não fui eu" ou contestada) tem de segurar a exclusão — no pedido, na confirmação e
 * no job —, e a espera de 24 h entre trocas conta a contestada. B-8: o e-mail antigo ocupado NO MEIO do desfazer.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as Auth from "@/modules/customers/customer-auth.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import * as P from "@/modules/privacy/privacy-account.service";
import * as E from "@/modules/privacy/email-change.service";

const IP = "198.51.100.120";
const mail = new RecordingSender();
const backupDir = mkdtempSync(path.join(tmpdir(), "lgpd-l3-review2-"));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- só existe depois da correção (B-1)
const flush = async () => { await (E as any).settleEmailChangeIssuesForTests?.(); await new Promise((r) => setTimeout(r, 40)); };
/** O aviso ao dono sai em segundo plano: espera ele chegar (com a máquina carregada, um tempo fixo não basta). */
const ownerMailAfter = async (before: number) => { for (let i = 0; i < 100; i++) { const m = mail.sent.slice(before).find((x) => x.to === "dono.loja@exemplo.com"); if (m) return m; await new Promise((r) => setTimeout(r, 50)); } return null; };
const codeIn = (to: string) => { const m = mail.sent.filter((x) => x.to === to).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)?.[1] ?? null : null; };
const linkIn = (to: string, p: string) => { const m = mail.sent.filter((x) => x.to === to).map((x) => x.text).reverse().find((t) => t.includes(p)); return m ? new RegExp(`${p.replace(/[/?]/g, "\\$&")}[?]t=([A-Za-z0-9_-]+)`).exec(m)?.[1] ?? null : null; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- opções que só existem depois da correção (antes: falha pelo motivo certo)
const any = (f: unknown) => f as (...a: unknown[]) => Promise<any>;

let seq = 0;
async function session(customerId: string) {
  const token = `sessao-rev2-${++seq}-${randomBytes(16).toString("hex")}`;
  await db.customerSession.create({ data: { customerId, tokenHash: Auth.sessionTokenHash(token), expiresAt: new Date(Date.now() + 86_400_000) } });
  return token;
}
async function account(email: string) {
  const c = await db.customer.create({ data: { email, name: "Titular Revisão 2", phone: "11911113333", document: "39053344705", documentType: "cpf",
    isGuest: false, emailVerifiedAt: new Date(), passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$hash$naoFica" } });
  return { id: c.id, email, token: await session(c.id) };
}
/** A troca feita pelo invasor (sessão roubada): o e-mail da conta passa a ser o dele. Devolve o token do "não fui eu" do e-mail antigo. */
async function changed(from: string, to: string) {
  const a = await account(from);
  expect(await E.requestEmailChange(a.token, to)).toMatchObject({ status: "sent" });
  await flush();
  expect(await E.confirmEmailChange(a.token, { currentCode: codeIn(from), newCode: codeIn(to) })).toMatchObject({ ok: true });
  await flush();
  return { ...a, revert: linkIn(from, "/conta/nao-fui-eu")! };
}
/** Uma exclusão pendente gravada direto (o caminho da tela agora recusa com troca aberta; aqui é a defesa em profundidade). */
const pendingDeletion = (customerId: string, executeAfter = new Date(Date.now() + 7 * 86_400_000)) =>
  db.accountDeletionRequest.create({ data: { customerId, requestedAt: new Date(executeAfter.getTime() - 7 * 86_400_000), executeAfter, cancelTokenHash: randomBytes(32).toString("hex") } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  setEmailSenderForTests(mail);
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: "dono.loja@exemplo.com" }, create: { key: "notifications.owner_email", value: "dono.loja@exemplo.com", type: "string", group: "notifications", label: "dono" } });
}, 120_000);
beforeEach(() => { Auth.resetCustomerAuthLimitsForTests(IP); });
afterAll(async () => {
  setEmailSenderForTests(null); delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("MÉDIA-1: o 'não fui eu' CONTESTADO cancela a exclusão do invasor", () => {
  it("troca → exclusão pendente → 'Criar conta' com o e-mail antigo (sem login) → 'não fui eu' ⇒ contestada E nenhuma exclusão pendente", async () => {
    const a = await changed("vitima.contestada.rev2@exemplo.com", "invasor.contestada.rev2@exemplo.com");
    await pendingDeletion(a.id);
    // ocupar o e-mail antigo não exige login: o cadastro cria a linha antes de qualquer código
    expect(await Auth.signUp({ name: "Outra Pessoa", email: "vitima.contestada.rev2@exemplo.com", password: "frase longa de teste rev2", confirm: "frase longa de teste rev2" }, { ip: IP }))
      .not.toMatchObject({ status: "invalid" });
    expect(await db.customer.count({ where: { email: "vitima.contestada.rev2@exemplo.com" } })).toBe(1);
    const before = mail.sent.length;
    expect(await E.revertEmailChange(a.revert)).toMatchObject({ status: "contested" });
    expect(await db.accountDeletionRequest.count({ where: { customerId: a.id, status: "pending" } })).toBe(0);
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "cancelled" });
    expect(await db.auditLog.count({ where: { action: "privacy.deletion.cancelled", entityId: a.id } })).toBe(1);
    const dono = await ownerMailAfter(before);
    expect(dono?.text).toMatch(/exclus/i);                                   // o aviso ao dono diz que a exclusão pendente foi cancelada
    expect(dono?.text).not.toMatch(/vitima|invasor/);
  });

  it("B-8: o e-mail antigo ocupado NO MEIO do desfazer (índice único) ⇒ contestada e a exclusão cancelada, nunca 500", async () => {
    const a = await changed("vitima.meio.rev2@exemplo.com", "invasor.meio.rev2@exemplo.com");
    await pendingDeletion(a.id);
    const r = await any(E.revertEmailChange)(a.revert, new Date(), {
      beforeUpdate: async () => { await db.customer.create({ data: { email: "vitima.meio.rev2@exemplo.com", name: "Compra sem conta", isGuest: true } }); },
    });
    expect(r).toMatchObject({ status: "contested" });
    expect(await db.customer.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ email: "invasor.meio.rev2@exemplo.com" });
    expect(await db.accountDeletionRequest.count({ where: { customerId: a.id, status: "pending" } })).toBe(0);
  });
});

describe("MÉDIA-1: troca de e-mail aberta segura a exclusão", () => {
  it("no prazo do 'não fui eu': pedir a exclusão é recusado (nenhum código sai)", async () => {
    const a = await changed("prazo.pedir.rev2@exemplo.com", "prazo.pedir.novo.rev2@exemplo.com");
    const before = mail.sent.length;
    expect(await P.requestDeletionCode(a.token)).toMatchObject({ status: "recent_change" });
    await flush();
    expect(mail.sent.slice(before).some((m) => m.to === "prazo.pedir.novo.rev2@exemplo.com")).toBe(false);
  });

  it("no prazo do 'não fui eu': confirmar a exclusão com um código válido é recusado, e nada fica pendente", async () => {
    const a = await changed("prazo.confirmar.rev2@exemplo.com", "prazo.confirmar.novo.rev2@exemplo.com");
    await Auth.issueSessionCode("prazo.confirmar.novo.rev2@exemplo.com", "account_delete", a.token); await flush();
    expect(await P.confirmDeletion(a.token, { code: codeIn("prazo.confirmar.novo.rev2@exemplo.com"), confirm: "EXCLUIR" })).toMatchObject({ ok: false, reason: "recent_change" });
    expect(await db.accountDeletionRequest.count({ where: { customerId: a.id } })).toBe(0);
  });

  it("contestada: pedir a exclusão segue recusado (até o atendimento resolver)", async () => {
    const a = await changed("contestada.pedir.rev2@exemplo.com", "contestada.pedir.novo.rev2@exemplo.com");
    await db.customer.create({ data: { email: "contestada.pedir.rev2@exemplo.com", name: "Compra sem conta", isGuest: true } });
    expect(await E.revertEmailChange(a.revert)).toMatchObject({ status: "contested" });
    const token = await session(a.id);                                       // o invasor entra de novo (o contestar derrubou as sessões)
    expect(await P.requestDeletionCode(token)).toMatchObject({ status: "recent_change" });
  });

  it("o job: exclusão vencida com troca aberta ⇒ BLOQUEADA (nada é apagado) e o dono é avisado", async () => {
    const a = await changed("job.prazo.rev2@exemplo.com", "job.prazo.novo.rev2@exemplo.com");
    const d = await pendingDeletion(a.id, new Date(Date.now() - 60_000));
    const before = mail.sent.length;
    const out = await P.runDueDeletions(new Date());
    expect(out.done).toBe(0);
    expect(await db.accountDeletionRequest.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({ status: "blocked" });
    expect(await db.customer.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ deletedAt: null, email: "job.prazo.novo.rev2@exemplo.com" });
    expect(await ownerMailAfter(before)).toBeTruthy();
  });

  it("a espera de 24 h entre trocas conta a CONTESTADA", async () => {
    const a = await changed("espera.contestada.rev2@exemplo.com", "espera.contestada.novo.rev2@exemplo.com");
    await db.customer.create({ data: { email: "espera.contestada.rev2@exemplo.com", name: "Compra sem conta", isGuest: true } });
    expect(await E.revertEmailChange(a.revert)).toMatchObject({ status: "contested" });
    const token = await session(a.id);
    E.resetEmailChangeLimitsForTests(a.id);
    expect(await E.requestEmailChange(token, "espera.outra.rev2@exemplo.com")).toMatchObject({ status: "blocked", reason: "cooldown" });
  });
});
