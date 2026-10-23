/**
 * LGPD, PR-L3 — revisão do #103 (`0d54d16`, comentário 6362086644; R-08 §15.9). Escrito ANTES das correções: na head revisada, cada
 * teste falha pelo motivo certo. ALTA-1 (o arquivo da conta não é mais generoso que a conta, e pede código), ALTA-2 (a troca de e-mail não
 * revela se o e-mail novo tem cadastro), M-1, M-2, M-4, M-5, as baixas B-A3, B-B1, B-B3 e a lista de finalidades × CHECK do banco.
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
import * as P from "@/modules/privacy/privacy-account.service";
import * as E from "@/modules/privacy/email-change.service";

const mail = new RecordingSender();
const backupDir = mkdtempSync(path.join(tmpdir(), "lgpd-l3-review-"));
const flush = async () => { await E.settleEmailChangeIssuesForTests(); await new Promise((r) => setTimeout(r, 40)); };
const codeIn = (to: string, subject?: RegExp) => { const m = mail.sent.filter((x) => x.to === to && (!subject || subject.test(x.subject))).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)?.[1] ?? null : null; };
const linkIn = (to: string, p: string) => { const m = mail.sent.filter((x) => x.to === to).map((x) => x.text).reverse().find((t) => t.includes(p)); return m ? new RegExp(`${p.replace(/[/?]/g, "\\$&")}[?]t=([A-Za-z0-9_-]+)`).exec(m)?.[1] ?? null : null; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- funções/opções que só existem depois da correção (antes: falha pelo motivo certo)
const any = (f: unknown) => f as (...a: unknown[]) => Promise<any>;

let seq = 0;
async function account(email: string, o: { password?: boolean; document?: string; company?: string } = {}) {
  const c = await db.customer.create({ data: { email, name: "Titular Revisão L3", phone: "11911112222", document: o.document ?? "39053344705", documentType: "cpf",
    companyName: o.company ?? null, isGuest: false, emailVerifiedAt: new Date(), passwordHash: o.password ? "$argon2id$v=19$m=19456,t=2,p=1$hash$naoFica" : null } });
  const token = `sessao-rev-${++seq}-${randomBytes(16).toString("hex")}`;
  await db.customerSession.create({ data: { customerId: c.id, tokenHash: Auth.sessionTokenHash(token), expiresAt: new Date(Date.now() + 86_400_000) } });
  return { id: c.id, email, token };
}
async function changed(from: string, to: string) {
  const a = await account(from, { password: true });
  expect(await E.requestEmailChange(a.token, to)).toMatchObject({ status: "sent" });
  await flush();
  expect(await E.confirmEmailChange(a.token, { currentCode: codeIn(from), newCode: codeIn(to) })).toMatchObject({ ok: true });
  await flush();
  return { ...a, revert: linkIn(from, "/conta/nao-fui-eu")! };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  setEmailSenderForTests(mail);
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: "dono.loja@exemplo.com" }, create: { key: "notifications.owner_email", value: "dono.loja@exemplo.com", type: "string", group: "notifications", label: "dono" } });
}, 120_000);
beforeEach(() => { Auth.resetCustomerAuthLimitsForTests("198.51.100.119"); });
afterAll(async () => {
  setEmailSenderForTests(null); delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("ALTA-1: o arquivo da CONTA traz só o que a conta mostra, e só com código no e-mail", () => {
  it("sem código não sai arquivo; com o código: CPF só com o final, sem razão social, sem anotações nem mensagens internas", async () => {
    const a = await account("arquivo.conta.rev@exemplo.com", { document: "39053344705", company: "Empresa da Titular Rev" });
    const o = await orderFor(a.id, a.email, "awaiting_payment");
    await db.order.update({ where: { id: o.orderId }, data: { notesInternal: "NOTA-INTERNA-DO-PEDIDO-REV suspeita de golpe" } });
    const sc = await db.supportCase.create({ data: { customerId: a.id, category: "other", subject: "Dúvida rev", origin: "account", status: "resolved", resolvedAt: new Date() } });
    await db.supportMessage.create({ data: { caseId: sc.id, authorType: "customer", body: "MENSAGEM-DA-TITULAR-REV", visibility: "public" } });
    await db.supportMessage.create({ data: { caseId: sc.id, authorType: "staff", body: "ANOTACAO-INTERNA-DA-CONVERSA-REV", visibility: "internal" } });
    expect(await any(P.downloadMyData)(a.token, "json", "000000")).toMatchObject({ ok: false, reason: "code" });
    expect(await any(P.requestDataExportCode)(a.token)).toMatchObject({ status: "sent" });
    await flush();
    const code = codeIn(a.email, /baixar|dados/i);
    expect(code).toMatch(/^\d{6}$/);
    const r = await any(P.downloadMyData)(a.token, "json", code);
    expect(r.ok).toBe(true);
    const body = String(r.body);
    expect(body).toContain("MENSAGEM-DA-TITULAR-REV");
    for (const bad of ["NOTA-INTERNA-DO-PEDIDO-REV", "ANOTACAO-INTERNA-DA-CONVERSA-REV", "39053344705", "Empresa da Titular Rev"]) expect(body, bad).not.toContain(bad);
    expect(JSON.parse(body).cadastro.documento).toMatch(/4705/);                         // só o final
    expect(body).toMatch(/atendimento/i);                                                   // diz onde pedir o arquivo completo
    expect(await any(P.downloadMyData)(a.token, "json", code)).toMatchObject({ ok: false, reason: "code" });   // uso único
  });

  it("o código de outra sessão não vale", async () => {
    const a = await account("arquivo.outra.sessao.rev@exemplo.com");
    expect(await any(P.requestDataExportCode)(a.token)).toMatchObject({ status: "sent" });
    await flush();
    const b = await account("arquivo.outra.conta.rev@exemplo.com");
    expect(await any(P.downloadMyData)(b.token, "txt", codeIn(a.email, /baixar|dados/i))).toMatchObject({ ok: false });
  });
});

describe("ALTA-2: a troca de e-mail é IGUAL com o e-mail novo livre ou ocupado", () => {
  it("mesma resposta, mesma troca pendente (alvo mascarado) — a tela do passo 2 não tem como diferir", async () => {
    await db.customer.create({ data: { email: "ocupado.rev@exemplo.com", name: "Quem Comprou", isGuest: true } });
    const a = await account("dona.livre.rev@exemplo.com"); const b = await account("dona.ocupado.rev@exemplo.com");
    const ra = await E.requestEmailChange(a.token, "olivre.rev@exemplo.com");
    const rb = await E.requestEmailChange(b.token, "ocupado.rev@exemplo.com");
    expect(rb).toEqual(ra);
    const pa = await E.pendingEmailChange(a.token); const pb = await E.pendingEmailChange(b.token);
    expect(pa).toEqual({ target: "o***@exemplo.com" });
    expect(pb).toEqual(pa);
    await flush();
    expect(codeIn("ocupado.rev@exemplo.com")).toBeNull();                                     // ao ocupado só vai o aviso
    expect(await E.confirmEmailChange(b.token, { currentCode: codeIn(b.email), newCode: "000000" })).toMatchObject({ ok: false, reason: "invalid" });
    expect((await db.customer.findUniqueOrThrow({ where: { id: b.id } })).email).toBe(b.email);
  });

  it("B-B3: o código do e-mail atual de uma troca (o e-mail dele mostra o alvo A) não confirma outra troca (alvo B)", async () => {
    const a = await account("duas.abas.rev@exemplo.com");
    await E.requestEmailChange(a.token, "alvo.a.rev@exemplo.com"); await flush();
    const curA = codeIn(a.email);
    // o e-mail atual bate no teto de códigos de sessão (R-88): o 2º código do atual não sai e o 1º (que fala do alvo A) continua vivo
    await db.customerAccessCode.createMany({ data: Array.from({ length: 19 }, () => ({ email: a.email, purpose: "email_change_current", codeHash: "0".repeat(64),
      expiresAt: new Date(Date.now() + 600_000), consumedAt: new Date() })) });
    E.resetEmailChangeLimitsForTests(a.id);
    await E.requestEmailChange(a.token, "alvo.b.rev@exemplo.com"); await flush();
    expect(await E.confirmEmailChange(a.token, { currentCode: curA, newCode: codeIn("alvo.b.rev@exemplo.com") })).toMatchObject({ ok: false });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe(a.email);
  });

  it("B-B1: uma compra sem conta cria a linha com o e-mail novo no meio da troca → 'indisponível', nunca erro 500", async () => {
    const a = await account("corrida.troca.rev@exemplo.com");
    await E.requestEmailChange(a.token, "corrida.novo.rev@exemplo.com"); await flush();
    const r = await any(E.confirmEmailChange)(a.token, { currentCode: codeIn(a.email), newCode: codeIn("corrida.novo.rev@exemplo.com") }, new Date(),
      { beforeUpdate: async () => { await db.customer.create({ data: { email: "corrida.novo.rev@exemplo.com", name: "Compra Sem Conta", isGuest: true } }); } });
    expect(r).toMatchObject({ ok: false, reason: "unavailable" });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe(a.email);
  });

  it("M-5: o orçamento pedido SEM conta com o e-mail antigo vai junto (a exclusão depois o acha)", async () => {
    const q = await db.quote.create({ data: { name: "Antes do Cadastro", email: "orcamento.semconta.rev@exemplo.com", phone: "11900000000", message: "sem conta" } });
    await changed("orcamento.semconta.rev@exemplo.com", "orcamento.semconta.novo.rev@exemplo.com");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("orcamento.semconta.novo.rev@exemplo.com");
  });
});

describe("'não fui eu': M-1 e M-4", () => {
  it("M-1: o desfazer CANCELA a exclusão pendente (e avisa); M-4: avisa também o e-mail novo e o dono", async () => {
    const a = await changed("vitima.exclusao.rev@exemplo.com", "invasor.rev@exemplo.com");
    // o invasor (com a sessão e a caixa nova) pede a exclusão — desde a revisão 6366557509 a tela recusa isso com a troca aberta
    // (tests/db/lgpd-l3-review2.test.ts); aqui a exclusão pendente é gravada direto: o desfazer a cancela mesmo assim (defesa em profundidade)
    await db.accountDeletionRequest.create({ data: { customerId: a.id, requestedAt: new Date(), executeAfter: new Date(Date.now() + 7 * 86_400_000), cancelTokenHash: randomBytes(32).toString("hex") } });
    const before = mail.sent.length;
    expect(await E.revertEmailChange(a.revert)).toMatchObject({ status: "reverted" });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "cancelled" });
    await flush();
    const novos = mail.sent.slice(before);
    expect(novos.some((m) => m.to === "vitima.exclusao.rev@exemplo.com" && /cancelad/i.test(m.subject + m.text))).toBe(true);
    expect(novos.some((m) => m.to === "invasor.rev@exemplo.com")).toBe(true);
    const dono = novos.find((m) => m.to === "dono.loja@exemplo.com");
    expect(dono).toBeTruthy();
    expect(dono!.text).not.toMatch(/vitima|invasor/);
  });

  it("B-A3: cancelar a exclusão pela conta manda o e-mail 'exclusão cancelada'", async () => {
    const a = await account("cancelada.aviso.rev@exemplo.com");
    await P.requestDeletionCode(a.token); await flush();
    await P.confirmDeletion(a.token, { code: codeIn(a.email), confirm: "EXCLUIR" }); await flush();
    const before = mail.sent.length;
    expect(await P.cancelDeletionFromAccount(a.token)).toMatchObject({ status: "cancelled" });
    await flush();
    expect(mail.sent.slice(before).some((m) => m.to === a.email && /cancelad/i.test(m.subject))).toBe(true);
  });
});

describe("M-2: uma exclusão que falha não para as outras", () => {
  it("erro na primeira da fila: ela fica pendente e a seguinte é executada", async () => {
    const mk = async (email: string) => { const a = await account(email); await P.requestDeletionCode(a.token); await flush(); await P.confirmDeletion(a.token, { code: codeIn(email), confirm: "EXCLUIR" }); return a; };
    const a = await mk("falha.primeira.rev@exemplo.com"); const b = await mk("segue.segunda.rev@exemplo.com");
    await db.accountDeletionRequest.update({ where: { id: (await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).id }, data: { requestedAt: new Date(Date.now() - 9 * 86_400_000), executeAfter: new Date(Date.now() - 2 * 86_400_000) } });
    await db.accountDeletionRequest.update({ where: { id: (await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: b.id } })).id }, data: { requestedAt: new Date(Date.now() - 8 * 86_400_000), executeAfter: new Date(Date.now() - 86_400_000) } });
    let n = 0;
    const r = await P.runDueDeletions(new Date(), { beforeGuard: async () => { if (n++ === 0) throw new Error("falha simulada"); } });
    expect(r).toMatchObject({ done: 1 });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "pending" });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: b.id } })).toMatchObject({ status: "done" });
  });
});

describe("M-3: os códigos de sessão não gastam a cota do 'esqueci minha senha'", () => {
  it("com o e-mail no teto de códigos de SESSÃO (20 em 24 h), o código de redefinir a senha ainda sai", async () => {
    const a = await account("cota.separada.rev@exemplo.com");
    await db.customerAccessCode.createMany({ data: Array.from({ length: 20 }, () => ({ email: a.email, purpose: "account_delete", codeHash: "0".repeat(64),
      expiresAt: new Date(Date.now() + 600_000), consumedAt: new Date() })) });
    Auth.resetCustomerAuthLimitsForTests("198.51.100.119", a.email);
    expect(await Auth.requestPasswordReset({ email: a.email }, { ip: "198.51.100.119" })).toMatchObject({ status: "sent" });
    await flush();
    expect(codeIn(a.email, /Redefini/)).toMatch(/^\d{6}$/);
  });
});

describe("finalidades × listas fechadas do banco (junção com o #101)", () => {
  it("todo valor de PURPOSES é aceito em customer_access_codes E em access_code_failures", async () => {
    const defs = await db.$queryRaw<{ conname: string; def: string }[]>`SELECT conname::text, pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conname IN ('customer_access_codes_purpose_check', 'access_code_failures_purpose_check')`;
    expect(defs).toHaveLength(2);
    for (const d of defs) for (const p of Auth.PURPOSES) expect(d.def, `${d.conname}: ${p}`).toContain(`'${p}'`);
  });
});
