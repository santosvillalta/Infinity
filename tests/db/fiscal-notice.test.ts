/**
 * Aviso por e-mail ao dono a cada declaração ou revogação da nota fiscal à mão (S-3 do #88; docs/05-seguranca/ALERTA_NF_A_MAO_EMAIL.md), banco `_test`,
 * o comando real (`runFiscalDeclare`), remetente falso. O e-mail sai DEPOIS do registro, fora dele: falha de envio nunca desfaz a declaração, mas fica auditada.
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
let down = false; let senderId = "fake";
const fake: EmailSender = { id: "fake", isConfigured: () => true, send: async (m) => {
  declaredAtSendTime.push(await db.auditLog.count({ where: { action: "fiscal.manual_invoice.declared" } }));      // o registro já está gravado quando o e-mail sai
  if (down) throw new Error("provedor fora"); sent.push(m); return { id: "x" };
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

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });
beforeEach(async () => {
  sent.length = 0; declaredAtSendTime.length = 0; down = false; senderId = "fake";
  setEmailSenderForTests({ ...fake, get id() { return senderId; } } as EmailSender);
  await db.auditLog.deleteMany({ where: { OR: [{ action: { startsWith: "fiscal." } }, { action: "alert.fiscal_notice" }] } });
  await setting("notifications.owner_email", OWNER); await setting("notifications.alerts_email", ALERTS);
});

describe("declarar num terminal avisa o dono", () => {
  it("UM e-mail ao e-mail de alertas, DEPOIS do registro; a auditoria do aviso diz 'sent' e nunca leva o endereço; a tela do comando confirma", async () => {
    const r = await declare();
    expect(r.code).toBe(0);
    expect(sent.filter(toNotice)).toHaveLength(1);
    const m = sent.find(toNotice)!;
    expect(m.to).toBe(ALERTS);
    expect(m.subject).toBe("Alerta de segurança: a nota fiscal à mão foi declarada (trava fiscal liberada)");
    expect(m.text).toMatch(/Responsável informado[^\n]*Eduardo \(dono\)/);
    expect(m.text).toMatch(/digitada num terminal/);
    expect(declaredAtSendTime).toEqual([1]);                                  // o registro da declaração já existia quando o e-mail saiu
    const n = await notices();
    expect(n).toHaveLength(1);
    expect(n[0]!.after).toMatchObject({ about: "declared", result: "sent" });
    expect(JSON.stringify(n)).not.toMatch(/exemplo\.com/);
    expect(r.out).toMatch(/Aviso ao dono: e-mail de alerta aceito pelo provedor/);
  });
  it("e-mail de alertas vazio: vai ao e-mail de avisos de venda", async () => {
    await setting("notifications.alerts_email", "");
    await declare();
    expect(sent.filter(toNotice).map((m) => m.to)).toEqual([OWNER]);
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
  it("provedor fora: o comando sai 0 com as linhas do .env, a declaração vale, a auditoria diz 'failed' e a tela avisa que o dono NÃO foi avisado", async () => {
    down = true;
    const r = await declare();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/FISCAL_MANUAL_INVOICE_DECLARED_AT=\d{4}-\d{2}-\d{2}/);
    expect(r.out).toMatch(/Aviso ao dono: NÃO foi enviado/);
    expect(sent).toHaveLength(0);
    expect((await fiscalRows()).filter((x) => x.action === "fiscal.manual_invoice.declared")).toHaveLength(1);
    expect(await fiscalRecordProblem({ FISCAL_MANUAL_INVOICE_DECLARED_AT: /AT=(\d{4}-\d{2}-\d{2})/.exec(r.out)![1], FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" })).toBeNull();
    expect((await notices())[0]!.after).toMatchObject({ about: "declared", result: "failed" });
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
  it("sem provedor de e-mail neste ambiente (console): 'not_configured'", async () => {
    senderId = "console";
    const r = await declare();
    expect(r.code).toBe(0);
    expect(declaredAtSendTime).toEqual([]);
    expect((await notices())[0]!.after).toMatchObject({ about: "declared", result: "not_configured" });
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

describe("o relatório de segurança mostra o aviso", () => {
  it("`ops:security-audit` lista `alert.fiscal_notice` com o resultado, sem endereço", async () => {
    down = true; await declare();
    const s = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });
    expect(s.groups.flatMap((g) => g.items).some((i) => i.action === "alert.fiscal_notice")).toBe(true);
    const row = s.recent.find((x) => x.action === "alert.fiscal_notice");
    expect(row?.detail).toMatch(/aviso ao dono[^·]*declarada[^·]*failed/i);
    expect(JSON.stringify(s)).not.toMatch(/exemplo\.com/);
  });
});

describe("revisão do Opus (S-3): o que o aviso diz e o que o relatório mostra", () => {
  it("a linha do aviso aponta para o registro e guarda o remetente (nunca o endereço)", async () => {
    await declare();
    const reg = await db.auditLog.findFirstOrThrow({ where: { action: "fiscal.manual_invoice.declared" } });
    const n = (await notices())[0]!;
    expect(n.after).toMatchObject({ about: "declared", result: "sent", sender: "fake", registro: reg.id });
    expect(JSON.stringify(n.after)).not.toMatch(/exemplo\.com/);
  });
  it("M-1: remetente que NÃO entrega a ninguém (outbox, console) nunca vira 'enviado': 'not_configured', com o remetente registrado", async () => {
    for (const id of ["outbox", "console"]) {
      await db.auditLog.deleteMany({ where: { action: "alert.fiscal_notice" } }); declaredAtSendTime.length = 0;
      senderId = id;
      const r = await declare();
      expect(r.code, id).toBe(0);
      expect(declaredAtSendTime, id).toEqual([]);
      expect((await notices())[0]!.after, id).toMatchObject({ about: "declared", result: "not_configured", sender: id });
      expect(r.out, id).toMatch(/Aviso ao dono: NÃO foi enviado[^\n]*provedor de e-mail de verdade/);
    }
  });
  it("B-1/M-3: o provedor não responde a tempo → 'unknown' (pode ter saído), nunca 'falhou'; o comando diz 'não foi possível confirmar'", async () => {
    const { notifyOwnerFiscalChange } = await import("@/modules/fiscal/fiscal-notice");
    const never: EmailSender = { id: "fake", isConfigured: () => true, send: () => new Promise(() => undefined) };
    setEmailSenderForTests(never);
    const t0 = Date.now();
    const r = await notifyOwnerFiscalChange({ kind: "declared", by: "Eduardo (dono)", origem: { terminal: true, maquina: "m", usuarioSistema: "u", nodeEnv: "production", appEnv: "" } }, { timeoutMs: 60 });
    expect(r).toBe("unknown");
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect((await notices())[0]!.after).toMatchObject({ about: "declared", result: "unknown", sender: "fake" });
    const c = await declare("DECLARO", { notify: async () => "unknown" as never });
    expect(c.code).toBe(0);
    expect(c.out).toMatch(/Aviso ao dono: NÃO foi possível confirmar[^\n]*pode ter saído ou não/);
  });
  it("M-3: sem endereço público do site → 'no_public_url' (auditado); declaração intacta", async () => {
    const { notifyOwnerFiscalChange } = await import("@/modules/fiscal/fiscal-notice");
    const r = await notifyOwnerFiscalChange({ kind: "revoked", by: "Eduardo (dono)", origem: { terminal: true, maquina: "m", usuarioSistema: "u", nodeEnv: "production", appEnv: "" } }, { site: "isso nao e um endereco" });
    expect(r).toBe("no_public_url");
    expect(sent).toHaveLength(0);
    expect((await notices())[0]!.after).toMatchObject({ about: "revoked", result: "no_public_url" });
  });
  it("M-3: a auditoria do próprio aviso não grava → o comando sai 0, a declaração vale e o e-mail já tinha saído", async () => {
    const mod = await import("@/modules/audit/audit.service");
    const original = mod.audit;
    const spy = vi.spyOn(mod, "audit").mockImplementation(async (input, ...rest) => { if (input.action === "alert.fiscal_notice") throw new Error("auditoria fora"); return original(input, ...rest); });
    try {
      const r = await declare();
      expect(r.code).toBe(0);
      expect(sent.filter(toNotice)).toHaveLength(1);
      expect((await fiscalRows()).filter((x) => x.action === "fiscal.manual_invoice.declared")).toHaveLength(1);
      expect(await notices()).toHaveLength(0);
    } finally { spy.mockRestore(); }
  });
  it("M-3: duas execuções seguidas → dois registros, dois e-mails, cada aviso ligado ao seu registro", async () => {
    await declare(); await new Promise((r) => setTimeout(r, 20)); await declare();
    expect(sent.filter(toNotice)).toHaveLength(2);
    const regs = (await notices()).map((n) => (n.after as { registro: string }).registro);
    expect(new Set(regs).size).toBe(2);
    expect(await db.auditLog.count({ where: { id: { in: regs }, action: "fiscal.manual_invoice.declared" } })).toBe(2);
  });
  it("M-3: revogar com o provedor fora → a revogação vale e o aviso fica 'failed'; cancelar a revogação (palavra errada) não grava nada nem avisa", async () => {
    await declare(); sent.length = 0; down = true;
    const r = await revoke();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Aviso ao dono: NÃO foi enviado[^\n]*revogação continua valendo/);
    expect(await db.auditLog.count({ where: { action: "fiscal.manual_invoice.revoked" } })).toBe(1);
    expect(await fiscalRecordProblem({ FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-18", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" })).toMatch(/revogada/);
    expect((await notices()).at(-1)!.after).toMatchObject({ about: "revoked", result: "failed" });
    // cancelar (palavra errada) com o provedor de volta
    down = false; const before = await fiscalRows(); sent.length = 0;
    const c = await revoke("SIM");
    expect(c.code).toBe(1);
    expect(await fiscalRows()).toHaveLength(before.length);
    expect(sent).toHaveLength(0);
  });
  it("A-1: o relatório de segurança mostra o aviso de cada registro e DESTACA o registro sem aviso (feito sem o comando) e o ambiente que não é de produção", async () => {
    const { declareManualInvoice } = await import("@/modules/fiscal/manual-invoice-declaration");
    await declareManualInvoice({ by: "Eduardo (dono)", via: "terminal" });                      // sem o comando: ninguém avisa
    const semComando = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });
    const d1 = semComando.recent.find((x) => x.action === "fiscal.manual_invoice.declared");
    expect(d1?.detail).toMatch(/aviso ao dono: NÃO REGISTRADO \(comando interrompido ou registro feito sem o comando\)/);
    expect(d1?.detail).toMatch(/ATENÇÃO: não é ambiente de produção/);                        // o teste roda com NODE_ENV=test
    await declare();                                                                           // com o comando: o aviso aparece ligado ao registro novo
    const comComando = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });
    const ds = comComando.recent.filter((x) => x.action === "fiscal.manual_invoice.declared");
    expect(ds.some((x) => /aviso ao dono: sent/.test(x.detail ?? ""))).toBe(true);
    expect(ds.some((x) => /NÃO REGISTRADO/.test(x.detail ?? ""))).toBe(true);                  // o sem comando continua destacado
  });
});
