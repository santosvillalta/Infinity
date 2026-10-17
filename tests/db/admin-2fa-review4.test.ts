/**
 * B1 (R-02) — 4ª revisão do PR #69 (docs/05-seguranca/R-02_2FA_PAINEL.md §15), no banco, escrito ANTES da correção:
 *  - M-1: "perdi o celular" de ponta a ponta — entra com um código de recuperação, troca de celular confirmando com OUTRO código de
 *    recuperação, o código do celular novo vale e o do antigo não; gerar códigos novos com um código de recuperação; clique duplo
 *    com o mesmo código; nas outras ações críticas o código de recuperação é recusado com mensagem própria, sem gastar e sem erro;
 *  - B4-1: editar orçamento ENVIADO pelo serviço sem a reautenticação (`beforeEdit`) é recusado (falha fechada);
 *  - B4-7: `quoteId` trocado ou vazio com a confirmação recente VÁLIDA (isola a conferência do item); adicionar e remover em
 *    orçamento enviado sem código.
 * Server actions reais com sessão simulada, como em `admin-2fa-review3.test.ts`. 5ª revisão (A-2): o código de recuperação nessas
 * duas ações vai junto com a senha (`stepUpPassword`).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ user: null as unknown, redirects: [] as string[] }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => session.user, auth: async () => null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { session.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${to}` }); } }));

const { db, truncateAll } = await import("./setup");
const H = await import("./helpers/stage25");
const { hashPassword } = await import("@/lib/password");
const { resetAdminLoginLimitsForTests } = await import("@/modules/auth/auth.service");
const { beginAdminLogin, completeAdminLogin } = await import("@/modules/auth/admin-login.service");
const { consumeLoginTicket, resolveAdminSession } = await import("@/modules/auth/admin-sessions.service");
const { confirmMfaEnrollment, enrollmentView, startMfaEnrollment } = await import("@/modules/auth/admin-mfa.service");
const { requireStepUp } = await import("@/modules/auth/step-up");
const { totpCode } = await import("@/modules/auth/totp");
const Q = await import("@/modules/quotes/quotes.service");
const O = await import("@/app/(admin)/admin/orcamentos/actions");
const S = await import("@/app/(admin)/admin/seguranca/actions");

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!rev4";
const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
let n = 0;

async function withMfa(role: "admin" | "financeiro") {
  const email = `${role}.rev4.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  const now = tick();
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "session") throw new Error(b.kind);
  const t = (await consumeLoginTicket(b.ticket, now))!;
  const s = (await resolveAdminSession(t.userId, t.sessionId, now))!;
  const { secret } = await startMfaEnrollment(s, now);
  const { recoveryCodes } = await confirmMfaEnrollment(s, totpCode(secret, now.getTime()), now);
  return { id: u.id, email, secret, recoveryCodes };
}
/** Login completo (senha + 2º fator) → a sessão do painel como as actions a recebem. `null` = o 2º fator foi recusado. */
async function login(email: string, code: (now: Date) => string) {
  const now = tick();
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "second_factor") throw new Error(b.kind);
  const c = await completeAdminLogin(b.challengeToken, code(now), ctx, null, now);
  if (c.kind !== "session") return null;
  const t = (await consumeLoginTicket(c.ticket, now))!;
  return (await resolveAdminSession(t.userId, t.sessionId, new Date()))!;
}

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [key, v] of Object.entries(o)) f.set(key, v); return f; };
const run = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as Error).message).includes("NEXT_REDIRECT")) throw e; } return session.redirects.at(-1) ?? ""; };
const erro = (url: string) => decodeURIComponent(new URL(url, "http://x").searchParams.get("erro") ?? "");
const unused = (userId: string) => db.adminRecoveryCode.count({ where: { userId, usedAt: null } });
const stepUpFailures = (sessionId: string) => db.auditLog.count({ where: { action: "auth.stepup.failed", entityId: sessionId } });
/** Administrador com 2FA ativo e a confirmação recente VENCIDA (a ação crítica pede o código). */
const staleAdmin = () => ({ ...H.admin, sessionId: randomUUID(), mfaEnabled: true, stepUpAt: null, mustEnrollMfa: false });
/** Administrador que acabou de confirmar com o código (a confirmação de 5 min vale): a reautenticação NÃO decide o resultado. */
const freshAdmin = () => ({ ...H.admin, sessionId: randomUUID(), mfaEnabled: true, stepUpAt: new Date(), mustEnrollMfa: false });

beforeAll(async () => { await truncateAll(); await H.setupStore(); }, 180_000);
beforeEach(() => { session.user = null; session.redirects = []; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("M-1 — perdi o celular: o código de recuperação leva até o celular novo", () => {
  it("entra com o código 1, troca de celular com o código 2, confirma o celular novo: o novo vale, o antigo não; 10 códigos novos", async () => {
    const p = await withMfa("admin");
    const u = await login(p.email, () => p.recoveryCodes[0]);
    expect(u).not.toBeNull();
    session.user = u;
    expect(await run(S.startMfaChangeAction(form({ stepUpCode: p.recoveryCodes[1], stepUpPassword: SENHA })))).toBe("/admin/seguranca/ativar");
    const v = (await enrollmentView(u!, new Date()))!;
    expect(v.change).toBe(true);
    const now = new Date();
    const { recoveryCodes } = await confirmMfaEnrollment(u!, totpCode(v.secret, now.getTime()), now);
    expect(recoveryCodes).toHaveLength(10);
    expect(await unused(p.id)).toBe(10);
    expect(await login(p.email, (t) => totpCode(p.secret, t.getTime()))).toBeNull();              // celular antigo: não entra
    expect(await login(p.email, () => p.recoveryCodes[2])).toBeNull();                            // códigos antigos: não valem
    expect(await login(p.email, (t) => totpCode(v.secret, t.getTime()))).not.toBeNull();          // celular novo: entra
    expect(await db.auditLog.count({ where: { action: "auth.mfa.recovery_used", entityId: p.id } })).toBe(2);
  });

  it("gerar novos códigos confirmando com um código de recuperação: 10 novos, os antigos deixam de valer", async () => {
    const p = await withMfa("admin");
    session.user = await login(p.email, () => p.recoveryCodes[0]);
    const r = await S.regenerateRecoveryCodesAction({}, form({ stepUpCode: p.recoveryCodes[1], stepUpPassword: SENHA }));
    expect(r.error).toBeUndefined();
    expect(r.recoveryCodes).toHaveLength(10);
    expect(await login(p.email, () => p.recoveryCodes[2])).toBeNull();
    expect(await login(p.email, () => r.recoveryCodes![0])).not.toBeNull();
  });

  it("clique duplo com o MESMO código de recuperação na troca de celular: só um envio o gasta", async () => {
    const p = await withMfa("admin");
    const u = await login(p.email, () => p.recoveryCodes[0]);
    session.user = u;
    const before = session.redirects.length;
    await Promise.all([0, 1].map(() => run(S.startMfaChangeAction(form({ stepUpCode: p.recoveryCodes[1], stepUpPassword: SENHA })))));
    const got = session.redirects.slice(before);
    expect(got).toHaveLength(2);
    expect(got.filter((x) => x === "/admin/seguranca/ativar")).toHaveLength(1);
    expect(erro(got.find((x) => x !== "/admin/seguranca/ativar")!)).toMatch(/recuperação/i);
    expect(await unused(p.id)).toBe(8);
  });

  it("nas outras ações críticas o código de recuperação é recusado com mensagem própria — não é gasto e não conta erro", async () => {
    const p = await withMfa("admin");
    const u = (await login(p.email, (t) => totpCode(p.secret, t.getTime())))!;
    const later = new Date(Date.now() + 60 * 60_000);   // a confirmação do login já venceu: a ação crítica pede o código
    for (const key of ["store.company", "refund.execute", "access.roles", "access.user_create"] as const) {
      await expect(requireStepUp(u, p.recoveryCodes[3], key, later)).rejects.toThrow(/recuperação/i);
    }
    expect(await unused(p.id)).toBe(10);
    expect(await stepUpFailures(u.sessionId!)).toBe(0);
  });

  it("código de recuperação ERRADO na troca de celular conta como erro da sessão (o limite de 5 vale)", async () => {
    const p = await withMfa("admin");
    const u = (await login(p.email, (t) => totpCode(p.secret, t.getTime())))!;
    await expect(requireStepUp(u, form({ stepUpCode: "aaaaa-bbbbb", stepUpPassword: SENHA }), "access.mfa_change")).rejects.toThrow(/recuperação|incorreto/i);
    expect(await stepUpFailures(u.sessionId!)).toBe(1);
    expect(await unused(p.id)).toBe(10);
  });
});

describe("B4-1 / B4-7 — edição de orçamento ENVIADO", () => {
  async function quoteIn(status: "sent" | "in_progress", email: string) {
    const r = await Q.requestQuote({ name: "Cliente Rev4", email, phone: "11999990000", items: [{ offerId: H.ctx.off100, quantity: 2 }] });
    await db.quote.update({ where: { id: r.quoteId }, data: { status, ...(status === "sent" ? { shippingCents: 0 } : {}) } });
    return { quoteId: r.quoteId, item: await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } }) };
  }

  it("B4-1: pelo SERVIÇO, sem a reautenticação (`beforeEdit`), orçamento enviado não muda (falha fechada); em análise, muda", async () => {
    const enviado = await quoteIn("sent", "rev4.servico@exemplo.com");
    await expect(Q.updateQuoteItem(H.admin, enviado.item.id, { quantity: 3 })).rejects.toThrow(/código|confirma/i);
    await expect(Q.addQuoteItem(H.admin, enviado.quoteId, { description: "Item avulso", quantity: 1, unitPriceCents: 100 })).rejects.toThrow(/código|confirma/i);
    await expect(Q.removeQuoteItem(H.admin, enviado.item.id)).rejects.toThrow(/código|confirma/i);
    await expect(Q.updateQuoteTerms(H.admin, enviado.quoteId, { discountCents: 1 })).rejects.toThrow(/código|confirma/i);
    expect(await db.quoteItem.count({ where: { quoteId: enviado.quoteId } })).toBe(1);
    expect((await db.quoteItem.findUniqueOrThrow({ where: { id: enviado.item.id } })).quantity).toBe(2);
    expect((await db.quote.findUniqueOrThrow({ where: { id: enviado.quoteId } })).discountCents).toBe(0);
    const analise = await quoteIn("in_progress", "rev4.analise@exemplo.com");
    await Q.updateQuoteItem(H.admin, analise.item.id, { quantity: 3 });
    expect((await db.quoteItem.findUniqueOrThrow({ where: { id: analise.item.id } })).quantity).toBe(3);
  });

  it("B4-7: `quoteId` de OUTRO orçamento ou VAZIO, com a confirmação recente válida: \"não encontrado\", nada muda", async () => {
    const enviado = await quoteIn("sent", "rev4.trocado@exemplo.com");
    const outro = await quoteIn("sent", "rev4.outro@exemplo.com");
    session.user = freshAdmin();
    for (const quoteId of [outro.quoteId, ""]) {
      expect(erro(await run(O.updateItemAction(form({ quoteId, itemId: enviado.item.id, quantity: "5", unitPrice: "1,00", from: "sent" }))))).toMatch(/não encontrad/i);
      expect(erro(await run(O.removeItemAction(form({ quoteId, itemId: enviado.item.id, from: "sent" }))))).toMatch(/não encontrad/i);
    }
    const item = await db.quoteItem.findUniqueOrThrow({ where: { id: enviado.item.id } });
    expect([item.quantity, item.unitPriceCents]).toEqual([enviado.item.quantity, enviado.item.unitPriceCents]);
  });

  it("B4-7: adicionar e remover item de orçamento ENVIADO sem o código (confirmação vencida): recusado", async () => {
    const enviado = await quoteIn("sent", "rev4.semcodigo@exemplo.com");
    session.user = staleAdmin();
    expect(erro(await run(O.addItemAction(form({ quoteId: enviado.quoteId, description: "Item avulso", quantity: "1", unitPrice: "1,00", from: "sent" }))))).toMatch(/código/i);
    expect(erro(await run(O.removeItemAction(form({ quoteId: enviado.quoteId, itemId: enviado.item.id, from: "sent" }))))).toMatch(/código/i);
    expect(await db.quoteItem.count({ where: { quoteId: enviado.quoteId } })).toBe(1);
  });
});
