/**
 * R-88 — botão "Liberar códigos deste e-mail" no painel (condição do dono ao aceitar o R-88). Mesmo desbloqueio do
 * `pnpm ops:unlock-codes`, por quem gere clientes, com o operador vindo da sessão. Plano: docs/05-seguranca/R-88_BOTAO_LIBERAR_CODIGOS.md.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { customerAccount } from "@config/customer-account";
import { ForbiddenError } from "@/modules/auth/rbac";
import type { SessionUser } from "@/modules/auth/rbac";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import * as Auth from "@/modules/customers/customer-auth.service";
import { unlockAccessCodesFromPanel } from "@/modules/customers/access-codes-admin.service";

const IP = "198.51.100.89";
const NOVA = "outra frase bem comprida";
const SENHA = "bancada de testes azul";
const sent: EmailMessage[] = [];
const staff = (role: keyof typeof roles, id: string, name: string): SessionUser => ({ id, email: `${role}@infinity.local`, name, roles: [role], permissions: [...roles[role]] });
let atendente: SessionUser; let financeiro: SessionUser; let estoque: SessionUser;

/** Trava "trocar senha" do e-mail: 10 erradas (vale para qualquer e-mail digitado, com ou sem conta). */
async function lockReset(email: string) {
  for (let i = 0; i < customerAccount.code.maxWrongPerWindow; i++) {
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    await Auth.resetPassword({ email, code: "000000", password: NOVA, confirm: NOVA }, { ip: IP });
  }
  Auth.resetCustomerAuthLimitsForTests(IP, email);
  expect(await Auth.resetPassword({ email, code: "000000", password: NOVA, confirm: NOVA }, { ip: IP })).toMatchObject({ ok: false, reason: "locked" });
}
const lastAudit = () => db.auditLog.findFirst({ where: { action: "customer.access_codes_unlocked" }, orderBy: { createdAt: "desc" } });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
  const mk = async (role: "atendimento" | "financeiro" | "estoque", name: string) =>
    (await db.user.create({ data: { email: `${role}-r88@infinity.local`, name, passwordHash: "x" } })).id;
  atendente = staff("atendimento", await mk("atendimento", "Ana Atendimento"), "Ana Atendimento");
  financeiro = staff("financeiro", await mk("financeiro", "Fábio Financeiro"), "Fábio Financeiro");
  estoque = staff("estoque", await mk("estoque", "Edu Estoque"), "Edu Estoque");
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); });

describe("quem pode liberar", () => {
  it("financeiro e estoque são recusados e nada é apagado nem auditado", async () => {
    const email = "r88-painel-perm@exemplo.com"; await lockReset(email);
    for (const u of [financeiro, estoque])
      await expect(unlockAccessCodesFromPanel(u, { email, purpose: "all", confirmed: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await lastAudit()).toBeNull();
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.resetPassword({ email, code: "000000", password: NOVA, confirm: NOVA }, { ip: IP })).toMatchObject({ reason: "locked" });
  });

  it("sem marcar que o cliente pediu e a identidade foi conferida: recusado, nada apagado", async () => {
    const email = "r88-painel-confirma@exemplo.com"; await lockReset(email);
    await expect(unlockAccessCodesFromPanel(atendente, { email, purpose: "all" })).rejects.toThrow(/confer/i);
    expect(await lastAudit()).toBeNull();
  });
});

describe("liberar", () => {
  it("atendimento libera uma finalidade: o código volta a valer, auditado com o usuário do painel e sem o e-mail", async () => {
    const email = "r88-painel-ok@exemplo.com"; await lockReset(email);
    const r = await unlockAccessCodesFromPanel(atendente, { email: ` ${email.toUpperCase()} `, purpose: "password_reset", confirmed: "1" });
    expect(r.deletedFailures).toBe(customerAccount.code.maxWrongPerWindow);
    expect(r.message).toMatch(/Trocar senha/);
    expect(r.message).toMatch(/10 tentativas erradas/);
    expect(r.message).not.toMatch(/cadastro em andamento/);   // só quando inclui a confirmação de cadastro
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.resetPassword({ email, code: "000000", password: NOVA, confirm: NOVA }, { ip: IP })).toMatchObject({ ok: false, reason: "invalid" });
    const log = (await lastAudit())!;
    expect(log).toMatchObject({ actorType: "user", actorId: atendente.id });
    expect(log.after).toMatchObject({ operator: "Ana Atendimento", purpose: "password_reset" });
    expect(JSON.stringify(log)).not.toMatch(/exemplo/);
  });

  it("todas as finalidades com cadastro em andamento: o código de confirmação deixa de valer e a mensagem avisa", async () => {
    const email = "r88-painel-cadastro@exemplo.com";
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    const s = await Auth.signUp({ name: "Cliente Painel", email, password: SENHA, confirm: SENHA }, { ip: IP });
    if (s.status !== "sent") throw new Error("cadastro falhou");
    await Auth.settleQuoteCodeIssuesForTests(); await new Promise((res) => setTimeout(res, 30));
    const code = /\b(\d{6})\b/.exec(sent.filter((m) => m.to === email && /Confirme/.test(m.subject)).at(-1)!.text)![1]!;
    const r = await unlockAccessCodesFromPanel(atendente, { email, purpose: "all", confirmed: "1" });
    expect(r.deletedCodes).toBeGreaterThanOrEqual(1);
    expect(r.message).toMatch(/todas as finalidades/);
    expect(r.message).toMatch(/cadastro em andamento/);
    Auth.resetCustomerAuthLimitsForTests(IP, email);
    expect(await Auth.confirmEmail({ code }, s.ticket, { ip: IP })).toMatchObject({ ok: false });
  });

  it("e-mail inválido ou finalidade desconhecida: recusado sem apagar nada", async () => {
    await expect(unlockAccessCodesFromPanel(atendente, { email: "não-é-email", purpose: "all", confirmed: "1" })).rejects.toThrow();
    await expect(unlockAccessCodesFromPanel(atendente, { email: "x@exemplo.com", purpose: "tudo", confirmed: "1" })).rejects.toThrow();
  });
});
