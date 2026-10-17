/**
 * B1 (R-02) — 3ª revisão do PR #69 (docs/05-seguranca/R-02_2FA_PAINEL.md §13), no banco, escrito ANTES da correção:
 *  - R3-1: o 2º passo do login não faz argon2 para código "com cara de recuperação" — nem em rajada num desafio novo, nem num
 *    desafio já esgotado (a tentativa do desafio é gasta ANTES de qualquer conferência);
 *  - R3-2: quem só tem a senha não tranca o dono fora: o código de recuperação CERTO entra depois de muitos erros de recuperação
 *    e com o código do aplicativo bloqueado; erro de recuperação não estende o bloqueio do código do aplicativo;
 *  - R3-3: item de orçamento ENVIADO não muda sem o código mandando o `quoteId` de outro orçamento;
 *  - R3-4: a categoria de um produto não muda sem o código tirando o produto da loja antes.
 * Server actions reais com sessão simulada (2FA ativo, confirmação vencida), como em `admin-stepup-side-doors.test.ts`.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const argon = vi.hoisted(() => ({ verifyCalls: 0 }));
vi.mock("@node-rs/argon2", async (orig) => {
  const m = await orig<typeof import("@node-rs/argon2")>();
  return { ...m, verify: async (...a: Parameters<typeof m.verify>) => { argon.verifyCalls++; return m.verify(...a); } };
});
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
const { confirmMfaEnrollment, startMfaEnrollment } = await import("@/modules/auth/admin-mfa.service");
const { totpCode } = await import("@/modules/auth/totp");
const Q = await import("@/modules/quotes/quotes.service");
const P = await import("@/app/(admin)/admin/produtos/actions");
const O = await import("@/app/(admin)/admin/orcamentos/actions");

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!rev3";
const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
let n = 0;
const ERRADO = "aaaaa-bbbbb";   // formato de código de recuperação, mas de ninguém

async function withMfa(role: "admin" | "financeiro") {
  const email = `${role}.rev3.${++n}@exemplo.com`;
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
/** 1º passo (senha certa): o desafio do 2º fator. */
async function challenge(email: string) {
  const now = tick();
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "second_factor") throw new Error(b.kind);
  return { token: b.challengeToken, now };
}

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [key, v] of Object.entries(o)) f.set(key, v); return f; };
const run = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as Error).message).includes("NEXT_REDIRECT")) throw e; } return session.redirects.at(-1) ?? ""; };
const erro = (url: string) => decodeURIComponent(new URL(url, "http://x").searchParams.get("erro") ?? "");
/** Administrador numa sessão do painel com 2FA ativo e a confirmação recente VENCIDA (a ação crítica pede o código). */
const staleAdmin = () => ({ ...H.admin, sessionId: randomUUID(), mfaEnabled: true, stepUpAt: null, mustEnrollMfa: false });

beforeAll(async () => { await truncateAll(); await H.setupStore(); }, 180_000);
beforeEach(() => { session.user = staleAdmin(); session.redirects = []; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R3-1 — nenhum argon2 no 2º passo para código com cara de recuperação", () => {
  it("rajada: 20 envios ao mesmo tempo num desafio novo → nenhum argon2, só 5 tentativas gastas", async () => {
    const p = await withMfa("admin");
    const c = await challenge(p.email);
    argon.verifyCalls = 0;
    const rs = await Promise.all(Array.from({ length: 20 }, () => completeAdminLogin(c.token, ERRADO, ctx, null, c.now)));
    expect(argon.verifyCalls).toBe(0);
    expect(rs.every((r) => r.kind === "error")).toBe(true);
    expect(rs.filter((r) => r.kind === "error" && r.reason === "invalid_code")).toHaveLength(5);
    const ch = await db.adminLoginChallenge.findFirstOrThrow({ where: { userId: p.id }, orderBy: { createdAt: "desc" } });
    expect(ch.attempts).toBe(5);
  });

  it("desafio ESGOTADO: o envio com cara de recuperação é recusado sem nenhum argon2", async () => {
    const p = await withMfa("admin");
    const c = await challenge(p.email);
    for (let i = 0; i < 5; i++) await completeAdminLogin(c.token, String((Number(totpCode(p.secret, c.now.getTime())) + 1 + i) % 1_000_000).padStart(6, "0"), ctx, null, c.now);
    argon.verifyCalls = 0;
    expect(await completeAdminLogin(c.token, ERRADO, ctx, null, c.now)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
    expect(argon.verifyCalls).toBe(0);
  });
});

describe("R3-2 — quem só tem a senha não tranca o dono fora do login", () => {
  it("o código de recuperação CERTO entra depois de muitos erros de recuperação e com o código do aplicativo bloqueado", async () => {
    const p = await withMfa("admin");
    for (let i = 0; i < 6; i++) { const c = await challenge(p.email); await completeAdminLogin(c.token, ERRADO, ctx, null, c.now); }
    await db.user.update({ where: { id: p.id }, data: { mfaFailedCount: 10, mfaLockedUntil: new Date(Date.now() + 3_600_000) } });
    const c = await challenge(p.email);
    const r = await completeAdminLogin(c.token, p.recoveryCodes[0], ctx, null, c.now);
    expect(r).toMatchObject({ kind: "session", via: "recovery" });
    expect(await db.adminRecoveryCode.count({ where: { userId: p.id, usedAt: { not: null } } })).toBe(1);
  });

  it("erro de código de recuperação não soma no bloqueio do código do aplicativo (fica só na auditoria)", async () => {
    const p = await withMfa("financeiro");
    for (let i = 0; i < 5; i++) { const c = await challenge(p.email); await completeAdminLogin(c.token, ERRADO, ctx, null, c.now); }
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    expect([row.mfaFailedCount, row.mfaLockedUntil]).toEqual([0, null]);
    expect(await db.auditLog.count({ where: { action: "auth.mfa.recovery_failed", entityId: p.id } })).toBe(5);
    // e o código do aplicativo continua entrando
    const c = await challenge(p.email);
    expect(await completeAdminLogin(c.token, totpCode(p.secret, c.now.getTime()), ctx, null, c.now)).toMatchObject({ kind: "session", via: "totp" });
  });

  it("o banco guarda só o HMAC do código de recuperação (nunca o código; nada de argon2 para conferir)", async () => {
    const p = await withMfa("admin");
    const rows = await db.adminRecoveryCode.findMany({ where: { userId: p.id } });
    expect(rows).toHaveLength(10);
    for (const r of rows) { expect(r.codeHash).toMatch(/^[0-9a-f]{64}$/); for (const c of p.recoveryCodes) expect(r.codeHash).not.toContain(c.replace("-", "")); }
  });
});

describe("R3-3 — orçamento enviado: a chave do código vem do orçamento DO ITEM", () => {
  async function quoteIn(status: "sent" | "in_progress", email: string) {
    const r = await Q.requestQuote({ name: "Cliente Rev3", email, phone: "11999990000", items: [{ offerId: H.ctx.off100, quantity: 2 }] });
    await db.quote.update({ where: { id: r.quoteId }, data: { status, ...(status === "sent" ? { shippingCents: 0 } : {}) } });
    return { quoteId: r.quoteId, item: await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } }) };
  }
  it("mudar o preço do item de um orçamento ENVIADO mandando o quoteId de OUTRO orçamento (em análise) ou inexistente, sem código: recusado", async () => {
    const enviado = await quoteIn("sent", "rev3.enviado@exemplo.com");
    const outro = await quoteIn("in_progress", "rev3.outro@exemplo.com");
    for (const quoteId of [outro.quoteId, randomUUID()]) {
      const url = await run(O.updateItemAction(form({ quoteId, itemId: enviado.item.id, quantity: "2", unitPrice: "1,00", from: "sent" })));
      expect(erro(url)).not.toBe("");
      expect((await db.quoteItem.findUniqueOrThrow({ where: { id: enviado.item.id } })).unitPriceCents).toBe(enviado.item.unitPriceCents);
      const rem = await run(O.removeItemAction(form({ quoteId, itemId: enviado.item.id, from: "sent" })));
      expect(erro(rem)).not.toBe("");
      expect(await db.quoteItem.count({ where: { id: enviado.item.id } })).toBe(1);
    }
  });
});

describe("R3-4 — categoria não muda sem o código tirando o produto da loja", () => {
  it("publicado → tirar da loja → mudar a categoria sem código: recusado", async () => {
    const pub = await db.product.findUniqueOrThrow({ where: { id: H.ctx.productId } });
    expect(pub.status).toBe("active");
    const outra = (await db.category.findMany({ orderBy: { sortOrder: "asc" } })).find((c) => c.id !== pub.categoryId)!;
    expect(erro(await run(P.setStatusAction(form({ $id: pub.id, status: "inactive" }))))).toBe("");
    const url = await run(P.updateProductAction(form({ $id: pub.id, $tab: "informacoes", categoryId: outra.id })));
    expect(erro(url)).toMatch(/código/i);
    expect((await db.product.findUniqueOrThrow({ where: { id: pub.id } })).categoryId).toBe(pub.categoryId);
    expect(erro(await run(P.setStatusAction(form({ $id: pub.id, status: "active" }))))).toBe("");
  });
});
