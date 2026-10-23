/**
 * LGPD, PR-L3 — "Seus dados e privacidade" em Minha conta (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15): baixar os dados,
 * excluir a conta com carência de 7 dias (D-4) pelo MESMO serviço do PR-L2, e trocar o e-mail com código nos dois endereços.
 * Banco `_test`, serviços reais, e-mail gravado. Escrito ANTES do código: na `main`, os módulos novos não existem e tudo falha.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as Auth from "@/modules/customers/customer-auth.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { buildPrivacyExport, privacyExportText } from "@/modules/privacy/privacy-export.service";
import { executeAnonymization } from "@/modules/privacy/privacy-anonymize.service";
import { signInWithVerifiedEmail } from "@/modules/customers/customer-auth.service";

type Any = Record<string, (...a: never[]) => Promise<never>>;
const P = async () => (await import("@/modules/privacy/privacy-account.service").catch(() => ({}))) as Any;
const E = async () => (await import("@/modules/privacy/email-change.service").catch(() => ({}))) as Any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- o teste chama funções que só existem depois do código (antes: falha pelo motivo certo)
const fn = async (mod: Promise<Any>, name: string) => { const m = await mod; expect(typeof m[name], `${name} existe`).toBe("function"); return m[name] as unknown as (...a: unknown[]) => Promise<any>; };

const mail = new RecordingSender();
const backupDir = mkdtempSync(path.join(tmpdir(), "lgpd-l3-destino-"));
const flush = async () => { await (await E()).settleEmailChangeIssuesForTests?.(); await new Promise((r) => setTimeout(r, 40)); };
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const codeIn = (to: string, re?: RegExp) => { const m = mail.sent.filter((x) => x.to === to && (!re || re.test(x.subject + x.text))).at(-1); return m ? /\b(\d{6})\b/.exec(m.text)?.[1] ?? null : null; };
const linkIn = (to: string, p: string) => { const m = mail.sent.filter((x) => x.to === to).map((x) => x.text).reverse().find((t) => t.includes(p)); return m ? new RegExp(`${p.replace(/[/?]/g, "\\$&")}[?]t=([A-Za-z0-9_-]+)`).exec(m)?.[1] ?? null : null; };

let seq = 0;
/** conta comprovada com uma sessão; devolve o token da sessão (o que o cookie leva) */
async function account(email: string, o: { password?: boolean } = {}) {
  const c = await db.customer.create({ data: { email, name: "Titular da Conta L3", phone: "11911112222", document: "39053344705", documentType: "cpf",
    isGuest: false, emailVerifiedAt: new Date(), passwordHash: o.password ? "$argon2id$v=19$m=19456,t=2,p=1$hashDaTitular$naoFica" : null } });
  const token = `sessao-l3-${++seq}-${randomBytes(16).toString("hex")}`;
  await db.customerSession.create({ data: { customerId: c.id, tokenHash: Auth.sessionTokenHash(token), expiresAt: new Date(Date.now() + 86_400_000) } });
  return { id: c.id, email, token };
}
async function otherSession(customerId: string) {
  const token = `sessao-l3-outra-${++seq}-${randomBytes(16).toString("hex")}`;
  await db.customerSession.create({ data: { customerId, tokenHash: Auth.sessionTokenHash(token), expiresAt: new Date(Date.now() + 86_400_000) } });
  return token;
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = backupDir;
  setEmailSenderForTests(mail);
  await db.setting.upsert({ where: { key: "notifications.owner_email" }, update: { value: "dono.loja@exemplo.com" }, create: { key: "notifications.owner_email", value: "dono.loja@exemplo.com", type: "string", group: "notifications", label: "dono" } });
}, 120_000);
beforeEach(() => { Auth.resetCustomerAuthLimitsForTests("198.51.100.118"); });
afterAll(async () => {
  setEmailSenderForTests(null); delete process.env.BACKUP_TARGET; delete process.env.BACKUP_DIR_PATH;
  rmSync(backupDir, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

// ---------------------------------------------------------------------------------------------------------------- baixar
describe("§15.2 baixar meus dados", () => {
  it("o arquivo DA CONTA (revisão do #103: só o que a conta mostra, com código no e-mail); auditoria ANTES do arquivo; aviso por e-mail; 3 por dia", async () => {
    const a = await account("baixar.l3@exemplo.com");
    const ask = await fn(P(), "requestDataExportCode");
    const dl = await fn(P(), "downloadMyData");
    const download = async (token: string, format: string) => { await ask(token); await flush(); return dl(token, format, codeIn(a.email, /baixar/i)); };
    const r = await download(a.token, "txt");
    expect(r.ok).toBe(true);
    const ref = await buildPrivacyExport(a.email, new Date(), { view: "account" });
    const expected = privacyExportText(ref!.arquivo).replace(/gerado em [^\n]+/, "");
    expect(String(r.body).replace(/gerado em [^\n]+/, "")).toBe(expected);
    expect(r.contentType).toMatch(/text\/plain/);
    const j = await download(a.token, "json");
    expect(JSON.parse(String(j.body)).cadastro.email).toBe(a.email);
    const audits = await db.auditLog.findMany({ where: { action: "privacy.export", entityId: a.id } });
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toContain(a.email);                                  // só a referência HMAC
    expect(audits[0]!.after).toMatchObject({ by: "titular (Minha conta)" });
    await flush();
    expect(mail.sent.filter((m) => m.to === a.email && /baixou/i.test(m.subject))).toHaveLength(2);
    expect(await download(a.token, "txt")).toMatchObject({ ok: true });
    expect(await ask(a.token)).toMatchObject({ status: "limited" });                          // 4º em 24 h: nem o código sai
    expect(await dl(a.token, "txt", "123456")).toMatchObject({ ok: false, reason: "limited" });
  });

  it("sem sessão válida (token de ninguém, sessão revogada) → nenhum arquivo e nenhuma auditoria", async () => {
    const download = await fn(P(), "downloadMyData");
    expect(await download("token-que-nao-existe-com-mais-de-32-caracteres-aqui", "txt", "123456")).toMatchObject({ ok: false, reason: "unauthorized" });
    const a = await account("revogada.l3@exemplo.com");
    await db.customerSession.updateMany({ where: { customerId: a.id }, data: { revokedAt: new Date() } });
    expect(await download(a.token, "txt", "123456")).toMatchObject({ ok: false, reason: "unauthorized" });
    expect(await db.auditLog.count({ where: { action: "privacy.export", entityId: a.id } })).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------- excluir
describe("§15.4 excluir minha conta (carência de 7 dias)", () => {
  it("pré-condição do §14.3 já no pedido: pedido pago e não entregue → nenhum código, mensagem genérica", async () => {
    const a = await account("bloqueada.l3@exemplo.com");
    await orderFor(a.id, a.email, "paid");
    const before = mail.sent.length;
    expect(await (await fn(P(), "requestDeletionCode"))(a.token)).toMatchObject({ status: "blocked" });
    await flush();
    expect(mail.sent.length).toBe(before);
  });

  it("fluxo inteiro: código + EXCLUIR → pendente; e-mail com o link de cancelar; clique duplo = uma pendente; código de outra sessão não vale", async () => {
    const a = await account("excluir.l3@exemplo.com");
    const ask = await fn(P(), "requestDeletionCode"); const confirm = await fn(P(), "confirmDeletion");
    expect(await ask(a.token)).toMatchObject({ status: "sent" });
    await flush();
    const code = codeIn(a.email)!;
    expect(code).toMatch(/^\d{6}$/);
    expect(await confirm(a.token, { code, confirm: "excluir sim" })).toMatchObject({ ok: false, reason: "confirm" });
    const outra = await otherSession(a.id);
    expect(await confirm(outra, { code, confirm: "EXCLUIR" })).toMatchObject({ ok: false, reason: "invalid" });   // presa à sessão que pediu
    const [r1, r2] = await Promise.all([confirm(a.token, { code, confirm: "EXCLUIR" }), confirm(a.token, { code, confirm: "EXCLUIR" })]);
    expect([r1, r2].filter((r) => r.ok)).toHaveLength(1);                                        // uso único
    expect(await db.accountDeletionRequest.count({ where: { customerId: a.id, status: "pending" } })).toBe(1);
    const req = await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } });
    expect(req.executeAfter.getTime() - req.requestedAt.getTime()).toBeGreaterThanOrEqual(7 * 86_400_000 - 1000);
    await flush();
    expect(linkIn(a.email, "/conta/cancelar-exclusao")).toBeTruthy();
    expect(await (await fn(P(), "requestDeletionCode"))(a.token)).toMatchObject({ status: "pending" });
    expect(JSON.stringify(await db.auditLog.findMany({ where: { action: { startsWith: "privacy.deletion" }, entityId: a.id } }))).not.toContain(a.email);
  });

  async function pendingFor(email: string) {
    const a = await account(email);
    expect(await (await fn(P(), "requestDeletionCode"))(a.token)).toMatchObject({ status: "sent" });
    await flush();
    expect(await (await fn(P(), "confirmDeletion"))(a.token, { code: codeIn(a.email), confirm: "EXCLUIR" })).toMatchObject({ ok: true });
    await flush();
    return { ...a, cancel: linkIn(a.email, "/conta/cancelar-exclusao")! };
  }
  const due = async (customerId: string) => db.accountDeletionRequest.updateMany({ where: { customerId, status: "pending" }, data: { requestedAt: daysAgo(8), executeAfter: daysAgo(1) } });

  it("cancelar pelo link do e-mail (sem entrar): cancela; o mesmo link de novo não faz nada; token errado não faz nada", async () => {
    const a = await pendingFor("cancelar.link.l3@exemplo.com");
    const byToken = await fn(P(), "cancelDeletionByToken");
    expect(await byToken("token-errado-com-tamanho-suficiente-para-parecer-real")).toMatchObject({ status: "invalid" });
    expect(await byToken(a.cancel)).toMatchObject({ status: "cancelled" });
    expect(await byToken(a.cancel)).toMatchObject({ status: "invalid" });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "cancelled", cancelledVia: "link" });
    await due(a.id);
    expect(await (await fn(P(), "runDueDeletions"))()).toMatchObject({ done: 0 });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).deletedAt).toBeNull();
  });

  it("cancelar pela conta (sessão)", async () => {
    const a = await pendingFor("cancelar.conta.l3@exemplo.com");
    expect(await (await fn(P(), "cancelDeletionFromAccount"))(a.token)).toMatchObject({ status: "cancelled" });
    expect(await db.accountDeletionRequest.count({ where: { customerId: a.id, status: "pending" } })).toBe(0);
  });

  it("antes dos 7 dias nada roda; depois, o MESMO serviço do L2 anonimiza, a exclusão conclui na mesma transação e sai o e-mail 'concluída'", async () => {
    const a = await pendingFor("executar.l3@exemplo.com");
    const run = await fn(P(), "runDueDeletions");
    expect(await run()).toMatchObject({ done: 0 });
    await due(a.id);
    expect(await run()).toMatchObject({ done: 1 });
    const c = await db.customer.findUniqueOrThrow({ where: { id: a.id } });
    expect(c.deletedAt).toBeInstanceOf(Date);
    expect(c.email).toMatch(/^removido-[0-9a-f]{24}@anonimizado\.invalid$/);
    const req = await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } });
    expect(req.status).toBe("done");
    expect(req.tombstoneId).toBeTruthy();
    expect(await db.auditLog.findFirst({ where: { action: "privacy.anonymized", entityId: a.id } })).toMatchObject({ after: expect.objectContaining({ via: "conta" }) });
    await flush();
    expect(mail.sent.some((m) => m.to === a.email && /exclus[aã]o conclu/i.test(m.subject))).toBe(true);
    expect(await run()).toMatchObject({ done: 0 });                                            // idempotente
    expect(await db.privacyTombstone.count({ where: { exportedAt: { not: null } } })).toBeGreaterThan(0);   // lista de fora gravada
  });

  it("pré-condição que surge na carência: a execução RECUSA, nada é apagado, cliente e dono avisados; nunca vira 'concluída' por tempo", async () => {
    const a = await pendingFor("surge.l3@exemplo.com");
    await orderFor(a.id, a.email, "paid");
    await due(a.id);
    const before = mail.sent.length;
    expect(await (await fn(P(), "runDueDeletions"))()).toMatchObject({ blocked: 1, done: 0 });
    const c = await db.customer.findUniqueOrThrow({ where: { id: a.id } });
    expect(c).toMatchObject({ deletedAt: null, email: a.email });
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "blocked" });
    await flush();
    const novos = mail.sent.slice(before);
    expect(novos.some((m) => m.to === a.email)).toBe(true);
    const dono = novos.find((m) => m.to === "dono.loja@exemplo.com");
    expect(dono).toBeTruthy();
    expect(dono!.text + dono!.subject).not.toContain(a.email);                                   // sem dado pessoal no aviso ao dono
    expect(await (await fn(P(), "runDueDeletions"))()).toMatchObject({ blocked: 0, done: 0 });     // um aviso só
  });

  it("corrida: cancelado depois de o job ler e antes de anonimizar → nada é apagado (a exclusão é travada e conferida dentro da transação)", async () => {
    const a = await pendingFor("corrida.l3@exemplo.com");
    await due(a.id);
    const run = await fn(P(), "runDueDeletions");
    const r = await run(new Date(), { beforeGuard: async () => { await (await fn(P(), "cancelDeletionByToken"))(a.cancel); } });
    expect(r).toMatchObject({ done: 0 });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).deletedAt).toBeNull();
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "cancelled" });
  });

  it("o dono anonimiza pelo comando no meio da carência → a exclusão pendente conclui junto (sem e-mail: o endereço já não existe)", async () => {
    process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
    const a = await pendingFor("comando.l3@exemplo.com");
    try { expect(await executeAnonymization({ email: a.email, operador: "Teste L3", pedido: "L3-1", identidade: "codigo-no-email-cadastrado" })).toMatchObject({ status: "done" }); }
    finally { delete process.env.PRIVACY_ANONYMIZE_CONFIRM; }
    expect(await db.accountDeletionRequest.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ status: "done" });
    await due(a.id);
    expect(await (await fn(P(), "runDueDeletions"))()).toMatchObject({ done: 0, blocked: 0 });
  });
});

// ---------------------------------------------------------------------------------------------------------------- trocar e-mail
describe("§15.3 trocar e-mail", () => {
  it("fluxo inteiro: código no atual e no novo; troca; rastro da conta vai junto; sessões de fora caem; e-mails aos dois; auditoria sem e-mail", async () => {
    const a = await account("antigo.l3@exemplo.com", { password: true });
    const keep = a.token; const outra = await otherSession(a.id);
    const o = await orderFor(a.id, a.email, "awaiting_payment");
    const q = await db.quote.create({ data: { name: "Titular", email: a.email, phone: "11900000000", message: "orçamento da titular", customerId: a.id } });
    // pedido de OUTRO cadastro com a foto do e-mail antigo: não muda
    const b = await account("outro.cadastro.l3@exemplo.com");
    const ob = await orderFor(b.id, a.email, "awaiting_payment");
    const req = await fn(E(), "requestEmailChange"); const conf = await fn(E(), "confirmEmailChange");
    expect(await req(keep, "Novo.Endereco.L3@Exemplo.com")).toMatchObject({ status: "sent" });
    await flush();
    const cur = codeIn(a.email); const neu = codeIn("novo.endereco.l3@exemplo.com");
    expect(cur).toMatch(/^\d{6}$/); expect(neu).toMatch(/^\d{6}$/);
    expect(mail.sent.filter((m) => m.to === a.email).at(-1)!.text).toMatch(/n•+@|n\*+@|no•/);  // o aviso no antigo mostra o novo mascarado
    expect(await conf(keep, { currentCode: neu, newCode: cur })).toMatchObject({ ok: false });    // trocados não valem
    expect(await req(keep, "novo.endereco.l3@exemplo.com")).toMatchObject({ status: "sent" });
    await flush();
    const r = await conf(keep, { currentCode: codeIn(a.email), newCode: codeIn("novo.endereco.l3@exemplo.com") });
    expect(r).toMatchObject({ ok: true, email: "novo.endereco.l3@exemplo.com" });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe("novo.endereco.l3@exemplo.com");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("novo.endereco.l3@exemplo.com");
    expect(((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).customerSnapshot as { email: string }).email).toBe("novo.endereco.l3@exemplo.com");
    expect(((await db.order.findUniqueOrThrow({ where: { id: ob.orderId } })).customerSnapshot as { email: string }).email).toBe(a.email);
    expect(await Auth.resolveCustomerSession(keep)).toMatchObject({ id: a.id });
    expect(await Auth.resolveCustomerSession(outra)).toBeNull();
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "customer.email_changed", entityId: a.id } });
    expect(JSON.stringify(audit)).not.toMatch(/antigo\.l3|novo\.endereco/);
    await flush();
    expect(linkIn(a.email, "/conta/nao-fui-eu")).toBeTruthy();
    expect(mail.sent.some((m) => m.to === "novo.endereco.l3@exemplo.com" && /trocado/i.test(m.subject))).toBe(true);
    // requisito 6 da auditoria do Google: o e-mail ANTIGO já não leva a esta conta — com o #101, fora do Gmail o Google pede o código ao
    // próprio e-mail antes de criar qualquer coisa, e o que ele criaria é uma conta NOVA (nenhuma linha tem mais o e-mail antigo)
    const g = await signInWithVerifiedEmail({ email: a.email, name: "Quem Tem o Antigo" }, "google", { ip: null });
    expect(g).toMatchObject({ ok: false, reason: "code" });
    expect(await db.customer.count({ where: { email: a.email } })).toBe(0);
  });

  it("R-99/R-104: e-mail novo que já existe (visitante, não confirmada, excluída) ou só em orçamento → mesma resposta, NENHUM código ao novo, aviso a ele; nada muda", async () => {
    await db.customer.create({ data: { email: "visitante.alvo.l3@exemplo.com", name: "Quem Comprou", phone: "11933334444", isGuest: true } });
    await db.customer.create({ data: { email: "nao.confirmada.alvo.l3@exemplo.com", name: "Cadastro", isGuest: false } });
    await db.customer.create({ data: { email: "excluida.alvo.l3@exemplo.com", name: "Excluída", deletedAt: new Date() } });
    await db.quote.create({ data: { name: "Outra Pessoa", email: "so.orcamento.alvo.l3@exemplo.com", phone: "11900000000", message: "orçamento de outra pessoa" } });
    for (const alvo of ["visitante.alvo.l3@exemplo.com", "nao.confirmada.alvo.l3@exemplo.com", "excluida.alvo.l3@exemplo.com", "so.orcamento.alvo.l3@exemplo.com"]) {
      const a = await account(`dona.${alvo}`.replace("@exemplo.com", "") + "@exemplo.com");
      expect(await (await fn(E(), "requestEmailChange"))(a.token, alvo)).toMatchObject({ status: "sent" });
      await flush();
      expect(codeIn(alvo), alvo).toBeNull();                                                   // nenhum código ao alvo
      expect(mail.sent.some((m) => m.to === alvo && /tentou/i.test(m.text))).toBe(true);
      expect(await (await fn(E(), "confirmEmailChange"))(a.token, { currentCode: codeIn(a.email), newCode: "000000" })).toMatchObject({ ok: false });
      expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe(a.email);
    }
  });

  it("com exclusão pendente a troca é recusada; troca concluída há menos de 24 h também", async () => {
    const a = await account("pendente.troca.l3@exemplo.com");
    await db.accountDeletionRequest.create({ data: { customerId: a.id, executeAfter: new Date(Date.now() + 7 * 86_400_000), cancelTokenHash: "a".repeat(64) } });
    expect(await (await fn(E(), "requestEmailChange"))(a.token, "novo.pendente.l3@exemplo.com")).toMatchObject({ status: "blocked", reason: "deletion" });
    const b = await account("cooldown.l3@exemplo.com");
    await db.customerEmailChange.create({ data: { customerId: b.id, status: "done", expiresAt: new Date(), doneAt: new Date(Date.now() - 3_600_000) } });
    expect(await (await fn(E(), "requestEmailChange"))(b.token, "novo.cooldown.l3@exemplo.com")).toMatchObject({ status: "blocked", reason: "cooldown" });
  });

  async function changed(from: string, to: string) {
    const a = await account(from, { password: true });
    expect(await (await fn(E(), "requestEmailChange"))(a.token, to)).toMatchObject({ status: "sent" });
    await flush();
    expect(await (await fn(E(), "confirmEmailChange"))(a.token, { currentCode: codeIn(from), newCode: codeIn(to) })).toMatchObject({ ok: true });
    await flush();
    return { ...a, revert: linkIn(from, "/conta/nao-fui-eu")! };
  }

  it("'não fui eu': desfaz (e-mail, orçamentos e fotos de volta), derruba TODAS as sessões e apaga a senha; o link não vale duas vezes", async () => {
    const a = await changed("vitima.l3@exemplo.com", "atacante.l3@exemplo.com");
    const q = await db.quote.create({ data: { name: "Titular", email: "atacante.l3@exemplo.com", phone: "11900000000", message: "x", customerId: a.id } });
    const revert = await fn(E(), "revertEmailChange");
    expect(await revert("token-errado-com-tamanho-suficiente-para-parecer-real")).toMatchObject({ status: "invalid" });
    expect(await revert(a.revert)).toMatchObject({ status: "reverted" });
    const c = await db.customer.findUniqueOrThrow({ where: { id: a.id } });
    expect(c).toMatchObject({ email: "vitima.l3@exemplo.com", passwordHash: null });
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).email).toBe("vitima.l3@exemplo.com");
    expect(await db.customerSession.count({ where: { customerId: a.id, revokedAt: null } })).toBe(0);
    expect(await revert(a.revert)).toMatchObject({ status: "invalid" });
  });

  it("'não fui eu' com o e-mail antigo já ocupado por outra linha → não desfaz, derruba as sessões, avisa o dono (sem dado pessoal)", async () => {
    const a = await changed("ocupado.l3@exemplo.com", "ocupante.novo.l3@exemplo.com");
    await db.customer.create({ data: { email: "ocupado.l3@exemplo.com", name: "Compra Sem Conta", isGuest: true } });
    const before = mail.sent.length;
    expect(await (await fn(E(), "revertEmailChange"))(a.revert)).toMatchObject({ status: "contested" });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe("ocupante.novo.l3@exemplo.com");
    expect(await db.customerSession.count({ where: { customerId: a.id, revokedAt: null } })).toBe(0);
    await flush();
    const dono = mail.sent.slice(before).find((m) => m.to === "dono.loja@exemplo.com");
    expect(dono).toBeTruthy();
    expect(dono!.text).not.toMatch(/ocupado\.l3|ocupante/);
  });

  it("depois de 7 dias o link vence e o e-mail antigo guardado é apagado; a anonimização apaga as trocas da conta", async () => {
    const a = await changed("prazo.l3@exemplo.com", "prazo.novo.l3@exemplo.com");
    await db.customerEmailChange.updateMany({ where: { customerId: a.id }, data: { revertUntil: daysAgo(1) } });
    expect(await (await fn(E(), "revertEmailChange"))(a.revert)).toMatchObject({ status: "invalid" });
    await (await fn(E(), "purgeEmailChanges"))();
    expect(await db.customerEmailChange.findFirstOrThrow({ where: { customerId: a.id } })).toMatchObject({ oldEmail: null, newEmail: null });
    const b = await changed("anonimizar.troca.l3@exemplo.com", "anonimizar.troca.novo.l3@exemplo.com");
    process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
    try { expect(await executeAnonymization({ email: "anonimizar.troca.novo.l3@exemplo.com", operador: "Teste L3", pedido: "L3-2", identidade: "codigo-no-email-cadastrado" })).toMatchObject({ status: "done" }); }
    finally { delete process.env.PRIVACY_ANONYMIZE_CONFIRM; }
    expect(await db.customerEmailChange.count({ where: { customerId: b.id } })).toBe(0);
  });

  it("código de outra sessão não vale; sem sessão nada acontece", async () => {
    const a = await account("sessao.troca.l3@exemplo.com");
    expect(await (await fn(E(), "requestEmailChange"))("token-de-ninguem-com-tamanho-suficiente-xx", "qualquer.l3@exemplo.com")).toMatchObject({ status: "unauthorized" });
    expect(await (await fn(E(), "requestEmailChange"))(a.token, "sessao.troca.novo.l3@exemplo.com")).toMatchObject({ status: "sent" });
    await flush();
    const outra = await otherSession(a.id);
    expect(await (await fn(E(), "confirmEmailChange"))(outra, { currentCode: codeIn(a.email), newCode: codeIn("sessao.troca.novo.l3@exemplo.com") })).toMatchObject({ ok: false });
    expect((await db.customer.findUniqueOrThrow({ where: { id: a.id } })).email).toBe(a.email);
  });
});

void admin;
