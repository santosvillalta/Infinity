/**
 * PR-L4 da LGPD — registro dos pedidos do titular (`privacy_requests`), G-16 (PR-L0b), D-12 (IP do login de cliente) e o teto de 12 meses
 * do backup (D-11). Desenho: docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3 a §6. Escrito ANTES do código.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import type { SessionUser } from "@/modules/auth/rbac";
let admin: SessionUser;
import { RecordingSender, staffUser } from "./helpers/stage26";
import { roles } from "@config/roles";
import { ADMIN_ACTIONS } from "@config/admin-actions";
import { ACTION_IMPACT } from "@config/admin-action-impact";
import * as Auth from "@/modules/customers/customer-auth.service";
import { sendOrderEmail, setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { runReadiness } from "@/modules/ops/readiness";

type Req = { id: string; number: number; kind: string; channel: string; subjectRef: string; subjectMask: string; status: string; receivedAt: Date; dueAt: Date; detail: unknown };
type ReqSvc = {
  recordPrivacyRequest?: (c: unknown, i: { kind: string; channel: string; email: string; customerId?: string | null; status?: string; detail?: unknown; receivedAt?: Date }) => Promise<{ id: string; number: number }>;
  registerRequestFromPanel?: (u: unknown, raw: unknown) => Promise<{ id: string; number: number }>;
  changeRequestStatusFromPanel?: (u: unknown, raw: unknown) => Promise<unknown>;
  listPrivacyRequests?: (u: unknown, f: { filter: "open" | "all" }, now?: Date) => Promise<(Req & { overdue: boolean })[]>;
};
const svc = async () => (await import("@/modules/privacy/privacy-requests.service").catch(() => ({}))) as ReqSvc;
const anonCli = async () => (await import("../../scripts/ops/privacy-anonymize-cli")) as { runPrivacyAnonymize: (a: string[], io?: object, d?: object) => Promise<number> };
const exportCli = async () => (await import("../../scripts/ops/privacy-export-cli")) as { runPrivacyExport: (a: string[], d?: object) => Promise<number> };

const EMAIL = "titular-l4@exemplo.com";
const mailer = new RecordingSender();
const outDir = mkdtempSync(path.join(tmpdir(), "privacy-l4-saida-"));
const sink = { out: () => undefined, err: () => undefined };
const rows = () => db.$queryRaw<Req[]>`SELECT id::text, number, kind, channel, subject_ref AS "subjectRef", subject_mask AS "subjectMask", status, received_at AS "receivedAt", due_at AS "dueAt", detail FROM privacy_requests ORDER BY number`;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  admin = await staffUser("admin", "adm-l4@exemplo.com", "Administração L4");
  setEmailSenderForTests(mailer);
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = outDir;
  process.env.PRIVACY_ANONYMIZE_CONFIRM = "ANONIMIZAR";
});
afterAll(() => { setEmailSenderForTests(null); rmSync(outDir, { recursive: true, force: true }); });

describe("registro: só máscara e HMAC, nunca o e-mail; prazo de 15 dias", () => {
  it("recordPrivacyRequest grava máscara, referência HMAC e prazo", async () => {
    const { recordPrivacyRequest } = await svc();
    expect(typeof recordPrivacyRequest).toBe("function");
    const received = new Date("2026-11-01T12:00:00Z");
    const r = await recordPrivacyRequest!(db, { kind: "access", channel: "email", email: " Titular-L4@Exemplo.com ", receivedAt: received });
    const [row] = await rows();
    expect(row!.number).toBe(r.number);
    expect(row!.subjectMask).toBe("t***@exemplo.com");
    expect(row!.subjectRef).toMatch(/^[0-9a-f]{16}$/);
    expect(row!.dueAt.getTime() - row!.receivedAt.getTime()).toBe(15 * 86_400_000);
    expect(row!.status).toBe("open");
    const dump = JSON.stringify(await db.$queryRaw`SELECT * FROM privacy_requests`);
    expect(dump).not.toContain("titular-l4@exemplo.com");
  });
});

describe("painel: permissão privacy.manage (só admin), lista fechada, transições", () => {
  it("o papel admin tem privacy.manage; atendimento, financeiro e estoque não", () => {
    expect(roles.admin).toContain("privacy.manage");
    for (const r of ["atendimento", "financeiro", "estoque"] as const) expect(roles[r]).not.toContain("privacy.manage");
  });
  it("as duas ações pedem o código de novo e estão no painel de impacto", () => {
    const A = ADMIN_ACTIONS as Record<string, { stepUp?: true; permission: unknown }>;
    for (const k of ["privacy.request_create", "privacy.request_status"]) { expect(A[k]?.stepUp, k).toBe(true); expect(A[k]?.permission).toBe("privacy.manage"); }
    expect(ACTION_IMPACT["privacidade/registerRequestAction"]).toEqual(["privacy.request_create"]);
    expect(ACTION_IMPACT["privacidade/changeRequestStatusAction"]).toEqual(["privacy.request_status"]);
    const actions = readFileSync(path.join("src", "app", "(admin)", "admin", "privacidade", "actions.ts"), "utf8");
    expect(actions.includes('requireStepUp(u, fd, "privacy.request_create")'), "registrar pede o código").toBe(true);
    expect(actions.includes('requireStepUp(u, fd, "privacy.request_status")'), "mudar a situação pede o código").toBe(true);
  });
  it("sem a permissão, registrar, mudar e listar são recusados PELA PERMISSÃO (pessoa real do Atendimento; nada gravado)", async () => {
    // prova de mutação: com o id de teste (sem linha em users) o registro caía pela chave estrangeira, não pela permissão
    const { registerRequestFromPanel, changeRequestStatusFromPanel, listPrivacyRequests, recordPrivacyRequest } = await svc();
    const at = await staffUser("atendimento", "atendimento-l4@exemplo.com", "Atendimento L4");
    const before = await db.privacyRequest.count();
    await expect(registerRequestFromPanel!(at, { email: EMAIL, kind: "access" })).rejects.toThrow(/Permissão necessária: privacy.manage/);
    const r = await recordPrivacyRequest!(db, { kind: "access", channel: "email", email: "alvo-perm-l4@exemplo.com" });
    await expect(changeRequestStatusFromPanel!(at, { id: r.id, status: "done" })).rejects.toThrow(/Permissão necessária: privacy.manage/);
    await expect(listPrivacyRequests!(at, { filter: "all" })).rejects.toThrow(/Permissão necessária: privacy.manage/);
    expect(await db.privacyRequest.count()).toBe(before + 1);
    expect((await db.privacyRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("open");
  });
  it("entrada fora da lista ou e-mail anonimizado: recusado", async () => {
    const { registerRequestFromPanel } = await svc();
    await expect(registerRequestFromPanel!(admin, { email: EMAIL, kind: "apagar_tudo" })).rejects.toThrow();
    await expect(registerRequestFromPanel!(admin, { email: "nao-e-email", kind: "access" })).rejects.toThrow();
    await expect(registerRequestFromPanel!(admin, { email: "removido-0123456789abcdef01234567@anonimizado.invalid", kind: "access" })).rejects.toThrow();
  });
  it("o prazo conta dias do calendário: recebido hoje (de manhã) = vence em 15 dias, não 16", async () => {
    const { recordPrivacyRequest, listPrivacyRequests } = await svc();
    const morning = new Date("2026-10-23T11:00:00Z");   // 08h em Brasília
    const r = await recordPrivacyRequest!(db, { kind: "access", channel: "email", email: "prazo-l4@exemplo.com", receivedAt: new Date("2026-10-23T15:00:00Z") });
    const row = (await listPrivacyRequests!(admin, { filter: "open" }, morning)).find((x) => x.id === r.id) as unknown as { daysLeft: number };
    expect(row.daysLeft).toBe(15);
  });
  it("registrar, listar (atrasado), andar e fechar; fechado não reabre", async () => {
    const { registerRequestFromPanel, changeRequestStatusFromPanel, listPrivacyRequests } = await svc();
    const r = await registerRequestFromPanel!(admin, { email: "outro-l4@exemplo.com", kind: "correction", receivedAt: "2026-10-01" });
    const list = await listPrivacyRequests!(admin, { filter: "open" }, new Date("2026-10-20T12:00:00Z"));
    const mine = list.find((x) => x.id === r.id)!;
    expect(mine.overdue).toBe(true);
    expect(mine.subjectMask).toBe("o***@exemplo.com");
    await changeRequestStatusFromPanel!(admin, { id: r.id, status: "in_progress" });
    await changeRequestStatusFromPanel!(admin, { id: r.id, status: "done" });
    await expect(changeRequestStatusFromPanel!(admin, { id: r.id, status: "open" })).rejects.toThrow();
    expect((await listPrivacyRequests!(admin, { filter: "open" })).some((x) => x.id === r.id)).toBe(false);
    expect(await db.auditLog.count({ where: { action: { startsWith: "privacy.request." } } })).toBeGreaterThanOrEqual(3);
  });
});

describe("os comandos L1/L2 gravam no registro (e conferem o número antes de qualquer coisa)", () => {
  let num = 0; let otherNum = 0;
  beforeAll(async () => {
    const { recordPrivacyRequest } = await svc();
    const cu = await customer(EMAIL);
    await db.customer.update({ where: { id: cu }, data: { name: "Titular L4", emailVerifiedAt: new Date() } });
    num = (await recordPrivacyRequest!(db, { kind: "anonymize", channel: "email", email: EMAIL })).number;
    otherNum = (await recordPrivacyRequest!(db, { kind: "anonymize", channel: "email", email: "terceiro-l4@exemplo.com" })).number;
  });
  it("--pedido LGPD-<n> de OUTRO e-mail: recusa sem mudar nada", async () => {
    const { runPrivacyAnonymize } = await anonCli();
    const code = await runPrivacyAnonymize(["--email", EMAIL, "--operador", "Eduardo (dono)", "--pedido", `LGPD-${otherNum}`, "--identidade", "resposta-do-email-cadastrado"], { interactive: false }, sink);
    expect(code).toBe(2);
    expect((await db.customer.findUniqueOrThrow({ where: { email: EMAIL } })).deletedAt).toBeNull();
  });
  it("--pedido LGPD-<n> inexistente: recusa", async () => {
    const { runPrivacyAnonymize } = await anonCli();
    expect(await runPrivacyAnonymize(["--email", EMAIL, "--operador", "Eduardo (dono)", "--pedido", "LGPD-99999", "--identidade", "resposta-do-email-cadastrado"], { interactive: false }, sink)).toBe(2);
  });
  it("exportação com --pedido: o pedido fica 'em andamento' com a data do arquivo", async () => {
    const { runPrivacyExport } = await exportCli();
    const n = (await (await svc()).recordPrivacyRequest!(db, { kind: "export", channel: "email", email: EMAIL })).number;
    expect(await runPrivacyExport(["--email", EMAIL, "--operador", "Eduardo (dono)", "--saida", outDir, "--pedido", `LGPD-${n}`], sink)).toBe(0);
    const row = (await rows()).find((x) => x.number === n)!;
    expect(row.status).toBe("in_progress");
    expect((row.detail as { exportedAt?: string }).exportedAt).toBeTruthy();
  });
  it("exportação sem --pedido: cria uma linha nova (canal terminal)", async () => {
    const { runPrivacyExport } = await exportCli();
    const before = (await rows()).length;
    expect(await runPrivacyExport(["--email", EMAIL, "--operador", "Eduardo (dono)", "--saida", outDir], sink)).toBe(0);
    const after = await rows();
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)!.channel).toBe("terminal");
    expect(after.at(-1)!.kind).toBe("export");
  });
  it("anonimização com o número certo: o pedido vira 'atendido'; o registro continua sem o e-mail real", async () => {
    const { runPrivacyAnonymize } = await anonCli();
    expect(await runPrivacyAnonymize(["--email", EMAIL, "--operador", "Eduardo (dono)", "--pedido", `LGPD-${num}`, "--identidade", "resposta-do-email-cadastrado"], { interactive: false }, sink)).toBe(0);
    const row = (await rows()).find((x) => x.number === num)!;
    expect(row.status).toBe("done");
    expect(JSON.stringify(await db.$queryRaw`SELECT * FROM privacy_requests`)).not.toContain(EMAIL);
  });
  it("anonimização com texto livre: cria a linha sem guardar o texto", async () => {
    const { runPrivacyAnonymize } = await anonCli();
    const cu = await customer("livre-l4@exemplo.com");
    await db.customer.update({ where: { id: cu }, data: { emailVerifiedAt: new Date() } });
    expect(await runPrivacyAnonymize(["--email", "livre-l4@exemplo.com", "--operador", "Eduardo (dono)", "--pedido", "anotado no caderno Maria", "--identidade", "resposta-do-email-cadastrado"], { interactive: false }, sink)).toBe(0);
    const dump = JSON.stringify(await db.$queryRaw`SELECT * FROM privacy_requests`);
    expect(dump).not.toContain("caderno");
    expect((await rows()).at(-1)!.status).toBe("done");
  });
});

describe("G-16 (PR-L0b): só o e-mail mascarado em after.to daqui para a frente", () => {
  it("sendOrderEmail grava a máscara", async () => {
    const cu = await customer("mascara-l4@exemplo.com");
    const o = await orderFor(cu, "mascara-l4@exemplo.com", "awaiting_payment");
    await sendOrderEmail(o.orderId, "order_placed");
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "email.sent.order_placed", entityId: o.orderId } });
    expect((a.after as { to: string }).to).toBe("m***@exemplo.com");
  });
});

describe("D-12: IP + hora do login de cliente (desligado por padrão)", () => {
  const email = "login-l4@exemplo.com";
  beforeAll(async () => {
    const { hashPassword } = await import("@/lib/password").catch(() => ({ hashPassword: undefined as never }));
    const cu = await customer(email);
    await db.customer.update({ where: { id: cu }, data: { emailVerifiedAt: new Date(), passwordHash: await hashPassword("Senha-Forte-L4-123!") } });
  });
  const events = () => db.$queryRaw<{ ip: string | null; method: string }[]>`SELECT ip, method FROM customer_login_events ORDER BY created_at`;
  it("desligado: o login não grava nada", async () => {
    delete process.env.CUSTOMER_LOGIN_IP_LOG;
    Auth.resetCustomerAuthLimitsForTests("198.51.100.20", email);
    const r = await Auth.logInWithPassword({ email, password: "Senha-Forte-L4-123!" }, { ip: "198.51.100.20" });
    expect(r.status).toBe("ok");
    expect(await events()).toEqual([]);
  });
  it("ligado: grava o IP confiável e a forma; sem IP confiável, nulo", async () => {
    process.env.CUSTOMER_LOGIN_IP_LOG = "on";
    Auth.resetCustomerAuthLimitsForTests("198.51.100.21", email);
    await Auth.logInWithPassword({ email, password: "Senha-Forte-L4-123!" }, { ip: "198.51.100.21" });
    await Auth.logInWithPassword({ email, password: "Senha-Forte-L4-123!" }, { ip: null });
    expect(await events()).toEqual([{ ip: "198.51.100.21", method: "password" }, { ip: null, method: "password" }]);
    delete process.env.CUSTOMER_LOGIN_IP_LOG;
  });
});

describe("D-11: prontidão bloqueia backup acima de 12 meses", () => {
  const PROD = { NODE_ENV: "production", APP_ENV: "" };
  const check = async (env: Record<string, string>) => (await runReadiness(env as never)).checks.find((c) => c.id === "BACKUP_RETENTION_MAX");
  const GD = { BACKUP_TARGET: "gdrive" };
  // M-5 da revisão do #102: a prova é a observação do destino (`backup.retention.observed`); sem ela nada fica "pronto"
  const observe = (days: number) => db.auditLog.create({ data: { actorType: "system", action: "backup.retention.observed", entityType: "backup", after: { oldestBackupAt: new Date(Date.now() - days * 86_400_000).toISOString() } } });
  beforeAll(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "backup." } } }); await observe(200); });
  it("modo app: mensal acima de 12 (11 no Google Drive, pela lixeira) bloqueia em produção; dentro do teto, pronto", async () => {
    expect((await check({ ...PROD, BACKUP_TARGET: "dir", BACKUP_RETENTION: "app", BACKUP_KEEP_MONTHLY: "13" }))?.status).toBe("BLOCKED");
    expect((await check({ ...PROD, ...GD, BACKUP_KEEP_MONTHLY: "12" }))?.status).toBe("BLOCKED");
    expect((await check({ ...PROD, ...GD, BACKUP_KEEP_MONTHLY: "11" }))?.status).toBe("READY");
    expect((await check({ ...PROD, ...GD, BACKUP_KEEP_MONTHLY: "11", BACKUP_KEEP_DAILY: "400" }))?.status).toBe("BLOCKED");
  });
  it("modo provider (S3): sem a declaração do ciclo de vida, bloqueia; com data e nome, pronto", async () => {
    expect((await check({ ...PROD, BACKUP_TARGET: "s3" }))?.status).toBe("BLOCKED");
    expect((await check({ ...PROD, BACKUP_TARGET: "s3", BACKUP_LIFECYCLE_DECLARED_AT: "2026-10-20", BACKUP_LIFECYCLE_DECLARED_BY: "Eduardo (dono)" }))?.status).toBe("READY");   // com a observação do beforeAll
    expect((await check({ ...PROD, BACKUP_TARGET: "s3", BACKUP_LIFECYCLE_DECLARED_AT: "2026-10-20", BACKUP_LIFECYCLE_DECLARED_BY: "TODO" }))?.status).toBe("BLOCKED");
  });
  it("prova observada: o backup mais velho visto no destino com mais de 12 meses bloqueia", async () => {
    await observe(400);
    expect((await check({ ...PROD, ...GD, BACKUP_KEEP_MONTHLY: "11" }))?.status).toBe("BLOCKED");
    await observe(300);
    expect((await check({ ...PROD, ...GD, BACKUP_KEEP_MONTHLY: "11" }))?.status).toBe("READY");
  });
  it("fora de produção, aviso em vez de bloqueio", async () => {
    expect((await check({ NODE_ENV: "development", BACKUP_TARGET: "dir", BACKUP_RETENTION: "app", BACKUP_KEEP_MONTHLY: "13" }))?.status).toBe("WARNING");
  });
  it("backup.sh local recusa RETENTION_DAYS acima de 365", () => {
    const sh = readFileSync(path.join("scripts", "ops", "backup.sh"), "utf8");
    expect(sh.includes('RETENTION_DAYS" -gt 365'), "trava dos 365 dias no backup.sh").toBe(true);
  });
  it("D-12 desligado em produção: aviso para ligar depois de publicar o parágrafo", async () => {
    const c = (await runReadiness({ ...PROD } as never)).checks.find((x) => x.id === "CUSTOMER_LOGIN_IP");
    expect(c?.status).toBe("WARNING");
    const on = (await runReadiness({ ...PROD, CUSTOMER_LOGIN_IP_LOG: "on" } as never)).checks.find((x) => x.id === "CUSTOMER_LOGIN_IP");
    expect(on?.status).toBe("READY");
  });
});
