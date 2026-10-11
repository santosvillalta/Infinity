/**
 * Revisão do trilho do orçamento (10/10/2026) — ligação das correções na camada das AÇÕES (como o Next as chama):
 *  A5: ação do painel sem o estado visto (`from`) → conflito "Recarregue" (redirect com ?erro), nada muda; com `from` → muda.
 *  A2: pedido de orçamento pela loja sem Origin (ou de outro site) → recusado sem gravar; com a origem do site → registrado.
 *  R-102 (revisão do PR #43, B4): "Aprovar" pela loja sem os valores vistos (página antiga) → recusado ANTES do serviço.
 * `next/headers`, `next/cache`, `next/navigation` e a sessão do painel são substituídos — nada mais.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000007f3", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const req = { origin: null as string | null };
vi.mock("next/headers", () => ({
  headers: async () => new Headers(req.origin ? { origin: req.origin } : {}),
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` }); } }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => admin }));

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { env } = await import("@config/env");
const Q = await import("@/modules/quotes/quotes.service");
const { statusAction } = await import("@/app/(admin)/admin/orcamentos/actions");
const { requestQuoteAction, respondQuoteAction } = await import("@/app/(storefront)/orcamento/actions");

/** roda a action e devolve o destino do redirect (a action do painel sempre termina com redirect) */
const redirectOf = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return String((e as { digest?: string }).digest ?? "").split(";")[2] ?? null; } };
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("A5 — painel: sem o estado visto, falha fechada", () => {
  it("sem `from` → ?erro=…Recarregue e o orçamento NÃO muda; com `from` atual → muda", async () => {
    const r = await Q.requestQuote({ name: "Cliente Ação", email: "acao@exemplo.com", phone: "(11) 98888-7777", items: [{ description: "Peça sob medida", quantity: 1 }] });
    const semFrom = await redirectOf(statusAction(form({ quoteId: r.quoteId, status: "in_progress" })));
    expect(decodeURIComponent(semFrom ?? "")).toMatch(/erro=.*Recarregue/);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("new_");
    const inventado = await redirectOf(statusAction(form({ quoteId: r.quoteId, status: "in_progress", from: "qualquer" })));
    expect(decodeURIComponent(inventado ?? "")).toMatch(/erro=.*Recarregue/);
    const ok = await redirectOf(statusAction(form({ quoteId: r.quoteId, status: "in_progress", from: "new_" })));
    expect(ok).toMatch(/\?ok=1$/);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("in_progress");
  });
});

describe("A2 — loja: pedido de orçamento exige a origem do site", () => {
  const payload = (email: string) => form({ payload: JSON.stringify({ name: "Cliente Origem", email, phone: "(11) 98888-7777", items: [{ description: "Peça sob medida", quantity: 2 }] }), idempotencyKey: crypto.randomUUID() });
  it("sem Origin ou de outro site → recusado, nada gravado; com a origem do site → registrado", async () => {
    const email = "origem@exemplo.com";
    for (const origin of [null, "https://site-falso.example", "null"]) {
      req.origin = origin;
      expect(await requestQuoteAction({}, payload(email))).toEqual({ error: expect.stringMatching(/origem do pedido/) });
    }
    expect(await db.quote.count({ where: { email } })).toBe(0);
    req.origin = new URL(env.NEXT_PUBLIC_SITE_URL).origin;
    const r = await requestQuoteAction({}, payload(email));
    expect(r.quoteNumber).toMatch(/^\d+$/);
    expect(await db.quote.count({ where: { email } })).toBe(1);
  });
});

describe("R-102 — loja: \"Aprovar\" exige os valores que a página mostrou", () => {
  it("sem o campo (página antiga) ou com valor que não é impressão digital → recusa sem chamar o serviço; o orçamento continua como está", async () => {
    const r = await Q.requestQuote({ name: "Cliente Visto", email: "visto.acao@exemplo.com", phone: "(11) 98888-7777", items: [{ description: "Peça sob medida", quantity: 1 }] });
    req.origin = new URL(env.NEXT_PUBLIC_SITE_URL).origin;
    for (const extra of [{}, { seenValues: "11450" }, { seenTotalCents: "11450" }] as Record<string, string>[]) {
      expect(await respondQuoteAction({}, form({ quoteId: r.quoteId, accept: "1", ...extra }))).toEqual({ error: expect.stringMatching(/página está desatualizada/), conflict: true });
    }
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("new_");
    expect(await db.auditLog.count({ where: { entityType: "quote", entityId: r.quoteId, action: { startsWith: "quote.status." } } })).toBe(0);
  });
});
