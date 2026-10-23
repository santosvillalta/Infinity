/**
 * Aviso por e-mail ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md), banco `_test`,
 * o comando real (`runFiscalDeclare`), remetente falso. O e-mail sai DEPOIS do registro, fora dele: falha de envio nunca desfaz a declaração, mas fica auditada.
 * O aviso é ligado ao registro CERTO (o id que o `audit()` devolve), vai a cada endereço válido (alertas e avisos de venda) e a auditoria guarda o destino MASCARADO.
 */
import { PassThrough } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { fiscalRecordProblem } from "@/modules/fiscal/manual-invoice-declaration";
import { securityAuditSummary } from "@/modules/ops/security-audit";
import { runFiscalDeclare } from "../../scripts/ops/fiscal-declare-cli";
import type { EmailMessage, EmailSender } from "@/modules/notifications/ports/email-sender";

const OWNER = "dono@exemplo.com"; const ALERTS = "alertas@exemplo.com";
const sent: EmailMessage[] = []; const declaredAtSendTime: number[] = [];
/** como o provedor falha: recusa (4xx), rede caiu / 5xx (o e-mail PODE ter saído) */
let down: false | "refused" | "network" | "5xx" = false; let senderId = "fake";
const fake: EmailSender = { id: "fake", isConfigured: () => true, send: async (m) => {
  declaredAtSendTime.push(await db.auditLog.count({ where: { action: "fiscal.manual_invoice.declared" } }));      // o registro já está gravado quando o e-mail sai
  if (down === "refused") throw new Error("Resend 422");
  if (down === "network") throw new TypeError("fetch failed");
  if (down === "5xx") throw new Error("Resend 503");
  sent.push(m); return { id: "msg-123" };
} };
const setting = (key: string, value: string) => db.setting.upsert({ where: { key }, update: { value: value as never }, create: { key, value: value as never, type: "string", group: "notifications", label: key } });

type Io = { input: PassThrough & { isTTY: boolean }; output: PassThrough & { isTTY: boolean }; interactive: boolean };
const fakeTty = (typed: string): Io => {
  const input = Object.assign(new PassThrough(), { isTTY: true }); const output = Object.assign(new PassThrough(), { isTTY: true });
  output.resume(); setTimeout(() => input.write(`${typed}\r`), 40);
  return { input, output, interactive: true };
};
const withEnv = async <T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> => {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};
const TEST_ENV = { NODE_ENV: "test", APP_ENV: "test", FISCAL_DECLARE_CONFIRM: undefined };
type Deps = NonNullable<Parameters<typeof runFiscalDeclare>[2]> & { notify?: () => Promise<unknown> };
const run = async (argv: string[], io: Partial<Io> | undefined, deps: Deps = {}) => {
  const out: string[] = []; const err: string[] = [];
  const code = await withEnv(TEST_ENV, () => runFiscalDeclare(argv, io ?? { interactive: false }, { out: (s: string) => out.push(s), err: (s: string) => err.push(s), ...deps } as never));
  return { code, out: out.join("\n"), err: err.join("\n") };
};
const declare = (typed = "DECLARO", deps: Deps = {}) => run(["--por", "Eduardo (dono)"], fakeTty(typed), deps);
const revoke = (typed = "REVOGAR", deps: Deps = {}) => run(["--revogar", "--por", "Eduardo (dono)", "--motivo", "contador pediu NF-e automática"], fakeTty(typed), deps);
const notices = () => db.auditLog.findMany({ where: { action: "alert.fiscal_notice" }, orderBy: { createdAt: "asc" } });
const fiscalRows = () => db.auditLog.findMany({ where: { action: { startsWith: "fiscal." } }, orderBy: { createdAt: "asc" } });
const toNotice = (m: EmailMessage) => m.subject.startsWith("Alerta de segurança: a nota fiscal à mão");
const ORIGEM = { terminal: true, maquina: "m", usuarioSistema: "u", nodeEnv: "production", appEnv: "" };

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });
beforeEach(async () => {
  sent.length = 0; declaredAtSendTime.length = 0; down = false; senderId = "fake";
  setEmailSenderForTests({ ...fake, get id() { return senderId; } } as EmailSender);
  await db.auditLog.deleteMany({ where: { OR: [{ action: { startsWith: "fiscal." } }, { action: "alert.fiscal_notice" }] } });
  await setting("notifications.owner_email", OWNER); await setting("notifications.alerts_email", ALERTS);
});

describe("declarar num terminal avisa o dono", () => {
  it("um e-mail a CADA endereço válido (alertas e avisos de venda), DEPOIS do registro; a auditoria guarda o destino MASCARADO, a chave e o id da mensagem; a tela confirma", async () => {
    const r = await declare();
    expect(r.code).toBe(0);
    const mails = sent.filter(toNotice);
    expect(mails.map((m) => m.to).sort()).toEqual([ALERTS, OWNER].sort());
    expect(mails[0]!.subject).toBe("Alerta de segurança: a nota fiscal à mão foi declarada");
    expect(mails[0]!.text).toMatch(/Responsável informado[^\n]*Eduardo \(dono\)/);
    expect(mails[0]!.text).toMatch(/digitada num terminal/);
    expect(declaredAtSendTime).toEqual([1, 1]);                               // o registro da declaração já existia quando cada e-mail saiu
    const n = await notices();
    expect(n).toHaveLength(1);
    expect(n[0]!.after).toMatchObject({ about: "declared", result: "sent", sender: "fake" });
    expect((n[0]!.after as { destinos: unknown[] }).destinos).toEqual(expect.arrayContaining([
      expect.objectContaining({ chave: "alerts_email", para: "a***@exemplo.com", resultado: "sent", mensagem: "msg-123" }), expect.objectContaining({ chave: "owner_email", para: "d***@exemplo.com", resultado: "sent", mensagem: "msg-123" })]));
    expect(JSON.stringify(n)).not.toMatch(/alertas@|dono@/);                  // o endereço inteiro nunca fica na auditoria
    expect(r.out).toMatch(/Avisando o dono por e-mail/);
    expect(r.out).toMatch(/Aviso ao dono: e-mail de alerta aceito pelo provedor/);
  });
  it("e-mail de alertas vazio: vai só ao e-mail de avisos de venda; os dois iguais: um e-mail só, com a chave dos dois", async () => {
    await setting("notifications.alerts_email", "");
    await declare();
    expect(sent.filter(toNotice).map((m) => m.to)).toEqual([OWNER]);
    sent.length = 0; await db.auditLog.deleteMany({ where: { action: "alert.fiscal_notice" } });
    await setting("notifications.alerts_email", OWNER);
    await declare();
    expect(sent.filter(toNotice).map((m) => m.to)).toEqual([OWNER]);
    expect(((await notices())[0]!.after as { destinos: { chave: string }[] }).destinos.map((d) => d.chave)).toEqual(["alerts_email+owner_email"]);
  });
});

describe("revogar avisa o dono", () => {
  it("e-mail 'revogada' com o motivo, auditado; a revogação vale", async () => {
    await declare(); sent.length = 0;
    const r = await revoke();
    expect(r.code).toBe(0);
    const m = sent.find(toNotice)!;
    expect(m.subject).toBe("Alerta de segurança: a nota fiscal à mão foi revogada (trava fiscal voltou)");
    expect(m.text).toMatch(/Motivo[^\n]*contador pediu NF-e automática/);
    expect((await notices()).map((x) => x.after)).toMatchObject([{ about: "declared", result: "sent" }, { about: "revoked", result: "sent" }]);
    expect(await fiscalRecordProblem({ FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-18", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" })).toMatch(/revogada/);
  });
});

describe("falha de envio nunca desfaz a declaração, mas fica auditada", () => {
  it("o provedor RECUSA (4xx): o comando sai 0 com as linhas do .env, a declaração vale, a auditoria diz 'failed' e a tela avisa que o dono NÃO foi avisado", async () => {
    down = "refused";
    const r = await declare();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/FISCAL_MANUAL_INVOICE_DECLARED_AT=\d{4}-\d{2}-\d{2}/);
    expect(r.out).toMatch(/Aviso ao dono: NÃO foi enviado/);
    expect(sent).toHaveLength(0);
    expect((await fiscalRows()).filter((x) => x.action === "fiscal.manual_invoice.declared")).toHaveLength(1);
    expect(await fiscalRecordProblem({ FISCAL_MANUAL_INVOICE_DECLARED_AT: /AT=(\d{4}-\d{2}-\d{2})/.exec(r.out)![1], FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" })).toBeNull();
    expect((await notices())[0]!.after).toMatchObject({ about: "declared", result: "failed" });
  });
  it("rede caiu ou 5xx (o e-mail PODE ter saído): 'unknown', nunca 'failed'; a tela diz 'não foi possível confirmar'", async () => {
    for (const mode of ["network", "5xx"] as const) {
      await db.auditLog.deleteMany({ where: { action: "alert.fiscal_notice" } });
      down = mode;
      const r = await declare();
      expect(r.code, mode).toBe(0);
      expect(r.out, mode).toMatch(/Aviso ao dono: NÃO foi possível confirmar/);
      expect((await notices())[0]!.after, mode).toMatchObject({ about: "declared", result: "unknown" });
    }
  });
  it("bug no aviso (lança): o comando ainda sai 0, a declaração vale e a tela avisa", async () => {
    const r = await declare("DECLARO", { notify: async () => { throw new Error("boom"); } });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Aviso ao dono: NÃO foi enviado/);
    expect((await fiscalRows()).filter((x) => x.action === "fiscal.manual_invoice.declared")).toHaveLength(1);
  });
  it("nenhum e-mail de alertas nem de avisos de venda: 'no_destination' (auditado e dito na tela), sem tentar enviar", async () => {
    await setting("notifications.alerts_email", ""); await setting("notifications.owner_email", "");
    const r = await declare();
    expect(r.code).toBe(0);
    expect(declaredAtSendTime).toEqual([]);
    expect(r.out).toMatch(/Aviso ao dono: NÃO foi enviado[^\n]*nenhum e-mail/);
    expect((await notices())[0]!.after).toMatchObject({ about: "declared", result: "no_destination" });
  });
  it("sem provedor de e-mail neste ambiente (console ou outbox): 'not_configured' com o remetente registrado, nunca 'sent'", async () => {
    for (const id of ["console", "outbox"]) {
      await db.auditLog.deleteMany({ where: { action: "alert.fiscal_notice" } }); declaredAtSendTime.length = 0;
      senderId = id;
      const r = await declare();
      expect(r.code, id).toBe(0);
      expect(declaredAtSendTime, id).toEqual([]);
      expect((await notices())[0]!.after, id).toMatchObject({ about: "declared", result: "not_configured", sender: id });
      expect(r.out, id).toMatch(/Aviso ao dono: NÃO foi enviado[^\n]*provedor de e-mail de verdade/);
    }
  });
  it("o provedor não responde a tempo (o prazo vale para TUDO: destino, marca e envio): 'unknown', pode ter saído; o comando diz 'não foi possível confirmar'", async () => {
    const { notifyOwnerFiscalChange } = await import("@/modules/fiscal/fiscal-notice");
    const never: EmailSender = { id: "fake", isConfigured: () => true, send: () => new Promise(() => undefined) };
    setEmailSenderForTests(never);
    const t0 = Date.now();
    const r = await notifyOwnerFiscalChange({ kind: "declared", by: "Eduardo (dono)", origem: ORIGEM, registro: null }, { timeoutMs: 60 });
    expect(r.result).toBe("unknown");
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect((await notices())[0]!.after).toMatchObject({ about: "declared", result: "unknown" });
    const c = await declare("DECLARO", { notify: async () => ({ result: "unknown", aceitos: 0, total: 1, para: [] }) as never });
    expect(c.code).toBe(0);
    expect(c.out).toMatch(/Aviso ao dono: NÃO foi possível confirmar[^\n]*pode ter saído ou não/);
  });
  it("sem endereço público do site: 'no_public_url' (auditado); declaração intacta", async () => {
    const { notifyOwnerFiscalChange } = await import("@/modules/fiscal/fiscal-notice");
    const r = await notifyOwnerFiscalChange({ kind: "revoked", by: "Eduardo (dono)", origem: ORIGEM, registro: null }, { site: "isso nao e um endereco" });
    expect(r.result).toBe("no_public_url");
    expect(sent).toHaveLength(0);
    expect((await notices())[0]!.after).toMatchObject({ about: "revoked", result: "no_public_url" });
  });
  it("a auditoria do próprio aviso não grava → o comando sai 0, a declaração vale e o e-mail já tinha saído", async () => {
    const mod = await import("@/modules/audit/audit.service");
    const original = mod.audit;
    const spy = vi.spyOn(mod, "audit").mockImplementation(async (input, ...rest) => { if (input.action === "alert.fiscal_notice") throw new Error("auditoria fora"); return original(input, ...rest); });
    try {
      const r = await declare();
      expect(r.code).toBe(0);
      expect(sent.filter(toNotice).length).toBeGreaterThan(0);
      expect((await fiscalRows()).filter((x) => x.action === "fiscal.manual_invoice.declared")).toHaveLength(1);
      expect(await notices()).toHaveLength(0);
    } finally { spy.mockRestore(); }
  });
  it("revogar com o provedor fora → a revogação vale e o aviso fica 'failed'; cancelar a revogação (palavra errada) não grava nada nem avisa", async () => {
    await declare(); sent.length = 0; down = "refused";
    const r = await revoke();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Aviso ao dono: NÃO foi enviado[^\n]*revogação continua valendo/);
    expect(await db.auditLog.count({ where: { action: "fiscal.manual_invoice.revoked" } })).toBe(1);
    expect(await fiscalRecordProblem({ FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-18", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" })).toMatch(/revogada/);
    expect((await notices()).slice(-1)[0]!.after).toMatchObject({ about: "revoked", result: "failed" });
    down = false; const before = await fiscalRows(); sent.length = 0;
    const c = await revoke("SIM");
    expect(c.code).toBe(1);
    expect(await fiscalRows()).toHaveLength(before.length);
    expect(sent).toHaveLength(0);
  });
});

describe("quando NÃO avisa", () => {
  it("cancelou na confirmação (palavra errada): nada gravado e nenhum e-mail", async () => {
    const r = await declare("SIM");
    expect(r.code).toBe(1);
    expect(await fiscalRows()).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });
  it("ensaio sem terminal (banco _test): nenhum e-mail e nenhuma linha de aviso", async () => {
    const r = await withEnv({ ...TEST_ENV, FISCAL_DECLARE_CONFIRM: "DECLARO" }, async () => {
      const out: string[] = [];
      return { code: await runFiscalDeclare(["--por", "Eduardo (dono)"], { interactive: false }, { out: (s) => out.push(s), err: () => undefined }), out };
    });
    expect(r.code).toBe(0);
    expect(sent).toHaveLength(0);
    expect(await notices()).toHaveLength(0);
  });
});

describe("o aviso é ligado ao registro CERTO (revisão do #98, M-1)", () => {
  it("duas declarações ao mesmo tempo: cada aviso aponta para a sua declaração (nenhum 'NÃO REGISTRADO' falso, nenhum aviso 'emprestado')", async () => {
    await Promise.all([declare(), declare()]);
    const regs = (await notices()).map((n) => (n.after as { registro: string }).registro);
    const decls = (await db.auditLog.findMany({ where: { action: "fiscal.manual_invoice.declared" } })).map((d) => d.id);
    expect(decls).toHaveLength(2);
    expect([...regs].sort()).toEqual([...decls].sort());
  });
  it("linha forjada com `createdAt` no futuro não captura o aviso: o aviso da declaração de verdade aponta para ela, e a forjada aparece SEM aviso", async () => {
    const forged = await db.auditLog.create({ data: { actorType: "system", action: "fiscal.manual_invoice.declared", entityType: "fiscal", entityId: "manual_invoice",
      after: { declaredAt: "2026-10-18", by: "Forjado", via: "terminal" }, createdAt: new Date(Date.now() + 3_600_000) } });
    await declare();
    const legit = await db.auditLog.findFirstOrThrow({ where: { action: "fiscal.manual_invoice.declared", id: { not: forged.id } } });
    expect((await notices())[0]!.after).toMatchObject({ registro: legit.id });
    const s = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });                       // até "agora": a linha futura aparece assim mesmo
    const f = s.recent.find((x) => x.action === "fiscal.manual_invoice.declared" && x.at.getTime() > Date.now());
    expect(f?.detail).toMatch(/NÃO REGISTRADO/);
    expect(f?.detail).toMatch(/DATA NO FUTURO/);
  });
  const ENVF = { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-18", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" };
  const forge = (action: string, plusMs: number) => db.auditLog.create({ data: { actorType: "system", action, entityType: "fiscal", entityId: "manual_invoice",
    after: action.endsWith("revoked") ? { revokedAt: "2026-10-18", by: "Eduardo (dono)", via: "terminal" } : { declaredAt: "2026-10-18", by: "Eduardo (dono)", via: "terminal" }, createdAt: new Date(Date.now() + plusMs) } });
  it("MÉDIA-1: a REVOGAÇÃO nunca é ignorada, mesmo com a hora adiantada alguns minutos (relógios diferentes): a prontidão segue 'revogada'", async () => {
    await declare();
    await forge("fiscal.manual_invoice.revoked", 2 * 60_000);
    expect(await fiscalRecordProblem(ENVF)).toMatch(/revogada/);
  });
  it("MÉDIA-1: registro fiscal (declaração OU revogação) com data além de agora + 5 min ⇒ BLOQUEADO 'data no futuro' (não é ignorado, nem libera a trava)", async () => {
    await declare();
    const legit = await db.auditLog.findFirstOrThrow({ where: { action: "fiscal.manual_invoice.declared" } });
    expect(await fiscalRecordProblem({ ...ENVF, FISCAL_MANUAL_INVOICE_DECLARED_AT: (legit.after as { declaredAt: string }).declaredAt })).toBeNull();     // controle: a declaração de verdade vale
    await forge("fiscal.manual_invoice.declared", 3_600_000);
    expect(await fiscalRecordProblem(ENVF)).toMatch(/data no futuro/);
    await db.auditLog.deleteMany({ where: { action: "fiscal.manual_invoice.declared", createdAt: { gt: new Date() } } });
    await forge("fiscal.manual_invoice.revoked", 3_600_000);
    expect(await fiscalRecordProblem(ENVF)).toMatch(/data no futuro/);
  });
  it("MÉDIA-1: o relatório de segurança SEMPRE lista registro fiscal com data no futuro, marcado, mesmo com o período terminando agora", async () => {
    await forge("fiscal.manual_invoice.declared", 3_600_000);
    const s = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });
    const f = s.recent.find((x) => x.action === "fiscal.manual_invoice.declared");
    expect(f?.detail).toMatch(/ATENÇÃO: DATA NO FUTURO/);
    const so = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000), action: "fiscal.manual_invoice.revoked" });   // o filtro por ação continua valendo
    expect(so.recent.find((x) => x.action === "fiscal.manual_invoice.declared")).toBeUndefined();
  });
});

describe("o relatório de segurança mostra o aviso", () => {
  const since = () => new Date(Date.now() - 3_600_000);
  it("`ops:security-audit` lista `alert.fiscal_notice` com o resultado, o remetente e o destino mascarado, sem endereço inteiro", async () => {
    down = "refused"; await declare();
    const s = await securityAuditSummary({ since: since() });
    expect(s.groups.flatMap((g) => g.items).some((i) => i.action === "alert.fiscal_notice")).toBe(true);
    const row = s.recent.find((x) => x.action === "alert.fiscal_notice");
    expect(row?.detail).toMatch(/aviso ao dono[^·]*declarada[^·]*failed/i);
    expect(row?.detail).toMatch(/remetente: fake/);
    expect(row?.detail).toMatch(/a\*\*\*@exemplo\.com/);
    expect(JSON.stringify(s)).not.toMatch(/alertas@|dono@/);
  });
  it("A-1: mostra o aviso de cada registro e DESTACA o registro sem aviso (feito sem o comando) e o ambiente que não é de produção", async () => {
    const { declareManualInvoice } = await import("@/modules/fiscal/manual-invoice-declaration");
    await declareManualInvoice({ by: "Eduardo (dono)", via: "terminal" });                      // sem o comando: ninguém avisa
    const semComando = await securityAuditSummary({ since: since() });
    const d1 = semComando.recent.find((x) => x.action === "fiscal.manual_invoice.declared");
    expect(d1?.detail).toMatch(/aviso ao dono: NÃO REGISTRADO \(comando interrompido ou registro feito sem o comando\)/);
    expect(d1?.detail).toMatch(/ATENÇÃO: não é ambiente de produção/);                        // o teste roda com NODE_ENV=test
    await declare();
    const ds = (await securityAuditSummary({ since: since() })).recent.filter((x) => x.action === "fiscal.manual_invoice.declared");
    expect(ds.some((x) => /aviso ao dono: sent/.test(x.detail ?? ""))).toBe(true);
    expect(ds.some((x) => /NÃO REGISTRADO/.test(x.detail ?? ""))).toBe(true);
  });
  it("baixa 2: registro de ENSAIO e registro antigo (sem `via`) não aparecem como 'NÃO REGISTRADO' (a causa seria falsa): 'não se aplica', com o motivo", async () => {
    await db.auditLog.create({ data: { actorType: "system", action: "fiscal.manual_invoice.declared", entityType: "fiscal", entityId: "manual_invoice", after: { declaredAt: "2026-10-18", by: "Ensaio", via: "ensaio" } } });
    await db.auditLog.create({ data: { actorType: "system", action: "fiscal.manual_invoice.declared", entityType: "fiscal", entityId: "manual_invoice", after: { declaredAt: "2026-10-17", by: "Antigo" } } });
    const s = await securityAuditSummary({ since: since() });
    const details = s.recent.filter((x) => x.action === "fiscal.manual_invoice.declared").map((x) => x.detail ?? "");
    expect(details.some((d) => /não se aplica \(ensaio: não avisa por desenho\)/.test(d))).toBe(true);
    expect(details.some((d) => /não se aplica \(registro anterior ao aviso por e-mail\)/.test(d))).toBe(true);
    expect(details.some((d) => /NÃO REGISTRADO/.test(d))).toBe(false);
  });
});

describe("MÉDIA-2: o destino do aviso se confere por impressão (HMAC), não pela máscara", () => {
  const since = () => new Date(Date.now() - 3_600_000);
  it("a auditoria guarda uma impressão curta do endereço (nunca o endereço) e o relatório diz 'confere com o destino atual'", async () => {
    await declare();
    const dest = ((await notices())[0]!.after as { destinos: { ref: string }[] }).destinos;
    expect(dest.every((d) => /^[0-9a-f]{16}$/.test(d.ref))).toBe(true);
    expect(JSON.stringify(dest)).not.toMatch(/alertas@|dono@/);
    const row = (await securityAuditSummary({ since: since() })).recent.find((x) => x.action === "alert.fiscal_notice");
    expect(row?.detail).toMatch(/confere com o destino atual/);
    expect(row?.detail).not.toMatch(/NÃO CONFERE/);
  });
  it("conta com a MESMA inicial no MESMO provedor (máscara idêntica) ou destino trocado depois: o relatório diz 'NÃO CONFERE'", async () => {
    await declare();
    await setting("notifications.alerts_email", "arquivo@exemplo.com");                     // "a***@exemplo.com", igual à máscara de alertas@exemplo.com
    const row = (await securityAuditSummary({ since: since() })).recent.find((x) => x.action === "alert.fiscal_notice");
    expect(row?.detail).toMatch(/a\*\*\*@exemplo\.com[^;]*NÃO CONFERE/);
    expect(row?.detail).toMatch(/d\*\*\*@exemplo\.com[^;]*confere com o destino atual/);    // o outro destino não mudou
  });
});

describe("baixas da conferência do delta do #98", () => {
  it("1 de 2 endereços aceito e 1 recusado: resultado 'sent', a tela diz '1 de 2' e qual não foi confirmado, e a auditoria guarda cada resultado", async () => {
    const mixed: EmailSender = { id: "fake", isConfigured: () => true, send: async (m) => { if (m.to === OWNER) throw new Error("Resend 422"); sent.push(m); return { id: "msg-1" }; } };
    setEmailSenderForTests(mixed);
    const r = await declare();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/aceito pelo provedor em 1 de 2 endereço/);
    expect(r.out).toMatch(/NÃO confirmado em: d\*\*\*@exemplo\.com/);
    const d = ((await notices())[0]!.after as { result: string; destinos: { resultado: string }[] });
    expect(d.result).toBe("sent");
    expect(d.destinos.map((x) => x.resultado).sort()).toEqual(["failed", "sent"]);
  });
  it("o 2º endereço não responde a tempo: o 1º continua 'sent' na auditoria (o progresso não se perde no prazo) e o 2º fica 'unknown'", async () => {
    const { notifyOwnerFiscalChange } = await import("@/modules/fiscal/fiscal-notice");
    const slowSecond: EmailSender = { id: "fake", isConfigured: () => true, send: (m) => (m.to === ALERTS ? Promise.resolve({ id: "msg-1" }) : new Promise(() => undefined)) };
    setEmailSenderForTests(slowSecond);
    const r = await notifyOwnerFiscalChange({ kind: "declared", by: "Eduardo (dono)", origem: ORIGEM, registro: null }, { timeoutMs: 80 });
    expect(r.result).toBe("sent");
    expect(r.aceitos).toBe(1);
    const dest = (await notices())[0]!.after as { destinos: { chave: string; resultado: string }[] };
    expect(dest.destinos.find((x) => x.chave === "alerts_email")?.resultado).toBe("sent");
    expect(dest.destinos.find((x) => x.chave === "owner_email")?.resultado).toBe("unknown");
  });
  it("registro fiscal com `via` estranha não é chamado de 'anterior ao aviso': o relatório diz 'via desconhecida'", async () => {
    await db.auditLog.create({ data: { actorType: "system", action: "fiscal.manual_invoice.declared", entityType: "fiscal", entityId: "manual_invoice", after: { declaredAt: "2026-10-18", by: "X", via: "algo-novo" } } });
    const row = (await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) })).recent.find((x) => x.action === "fiscal.manual_invoice.declared");
    expect(row?.detail).toMatch(/via desconhecida/);
    expect(row?.detail).not.toMatch(/anterior ao aviso/);
  });
});
