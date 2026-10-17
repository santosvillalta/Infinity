/**
 * B1 (R-02) — 2ª revisão do PR #69 (docs/05-seguranca/R-02_2FA_PAINEL.md §12): o preço pelas portas laterais também pede o código
 * (N-3: composição do kit, categoria de produto publicado, orçamento já enviado), pelas SERVER ACTIONS reais com sessão simulada
 * (2FA ativo, confirmação vencida); e a reautenticação do cancelamento pago é obrigatória no serviço (N-5).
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
const Q = await import("@/modules/quotes/quotes.service");
const { createAfterSalesRequest, changeAfterSalesStatus, resetAfterSalesLimiterForTests } = await import("@/modules/after-sales/after-sales.service");
const { executeCancellation } = await import("@/modules/after-sales/cancellation.service");
const P = await import("@/app/(admin)/admin/produtos/actions");
const O = await import("@/app/(admin)/admin/orcamentos/actions");
const C = await import("@/app/(admin)/admin/categorias/actions");

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const run = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as Error).message).includes("NEXT_REDIRECT")) throw e; } return session.redirects.at(-1) ?? ""; };
const erro = (url: string) => decodeURIComponent(new URL(url, "http://x").searchParams.get("erro") ?? "");
/** Administrador numa sessão do painel com 2FA ativo e a confirmação recente VENCIDA (a ação crítica pede o código). */
const staleAdmin = () => ({ ...H.admin, sessionId: randomUUID(), mfaEnabled: true, stepUpAt: null, mustEnrollMfa: false });

let cid = "";
beforeAll(async () => { await truncateAll(); await H.setupStore(); cid = await H.customer("cli-portas@exemplo.com"); }, 180_000);
beforeEach(() => { session.user = staleAdmin(); session.redirects = []; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("N-3 — preço pelas portas laterais pede o código", () => {
  it("composição do kit (acrescentar peça) sem o código: recusado, nada muda", async () => {
    const kit = await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } });
    const antes = await db.bundleItem.findMany({ where: { bundleProductId: kit.id } });
    const url = await run(P.addBundleComponentAction(form({ $id: kit.id, componentProductId: H.ctx.productId, quantity: "10" })));
    expect(erro(url)).toMatch(/código/i);
    expect(await db.bundleItem.findMany({ where: { bundleProductId: kit.id } })).toEqual(antes);
  });

  it("categoria de produto PUBLICADO sem o código: recusado; em rascunho TAMBÉM (3ª revisão, R3-4); com o código certo, muda", async () => {
    const cats = await db.category.findMany({ take: 2, orderBy: { sortOrder: "asc" } });
    const pub = await db.product.findUniqueOrThrow({ where: { id: H.ctx.productId } });
    const outra = cats.find((c) => c.id !== pub.categoryId)!;
    const url = await run(P.updateProductAction(form({ $id: pub.id, $tab: "informacoes", categoryId: outra.id })));
    expect(erro(url)).toMatch(/código/i);
    expect((await db.product.findUniqueOrThrow({ where: { id: pub.id } })).categoryId).toBe(pub.categoryId);
    const rascunho = await db.product.findFirstOrThrow({ where: { status: "draft", kind: { not: "bundle" } } });
    const alvo = cats.find((c) => c.id !== rascunho.categoryId)!;
    const semCodigo = await run(P.updateProductAction(form({ $id: rascunho.id, $tab: "informacoes", categoryId: alvo.id })));
    expect(erro(semCodigo)).toMatch(/código/i);
    expect((await db.product.findUniqueOrThrow({ where: { id: rascunho.id } })).categoryId).toBe(rascunho.categoryId);
    // confirmação recente (dentro dos 5 min): muda sem digitar de novo
    session.user = { ...staleAdmin(), stepUpAt: new Date() };
    const ok = await run(P.updateProductAction(form({ $id: rascunho.id, $tab: "informacoes", categoryId: alvo.id })));
    expect(erro(ok)).toBe("");
    expect((await db.product.findUniqueOrThrow({ where: { id: rascunho.id } })).categoryId).toBe(alvo.id);
  });

  it("editar categoria (o que entra na promoção da categoria) sem o código: recusado", async () => {
    const cat = (await db.category.findFirstOrThrow({}));
    const url = await run(C.updateCategoryAction(form({ $id: cat.id, name: "Renomeada sem código" })));
    expect(erro(url)).toMatch(/código/i);
    expect((await db.category.findUniqueOrThrow({ where: { id: cat.id } })).name).toBe(cat.name);
  });

  it("orçamento JÁ ENVIADO: mudar preço do item sem o código é recusado; em análise, muda sem código", async () => {
    const r = await Q.requestQuote({ name: "Cliente Portas", email: "portas@exemplo.com", phone: "11999990000", items: [{ offerId: H.ctx.off100, quantity: 2 }] });
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } });
    await db.quote.update({ where: { id: r.quoteId }, data: { status: "in_progress" } });
    const ok = await run(O.updateItemAction(form({ quoteId: r.quoteId, itemId: item.id, quantity: "2", unitPrice: "100,00", from: "in_progress" })));
    expect(erro(ok)).toBe("");
    await db.quote.update({ where: { id: r.quoteId }, data: { status: "sent", shippingCents: 0 } });
    const url = await run(O.updateItemAction(form({ quoteId: r.quoteId, itemId: item.id, quantity: "2", unitPrice: "1,00", from: "sent" })));
    expect(erro(url)).toMatch(/código/i);
    expect((await db.quoteItem.findUniqueOrThrow({ where: { id: item.id } })).unitPriceCents).toBe(10_000);
    const termos = await run(O.termsAction(form({ quoteId: r.quoteId, discount: "190,00", shipping: "0,00", from: "sent" })));
    expect(erro(termos)).toMatch(/código/i);
  });
});

describe("N-5 — reautenticação do cancelamento pago é obrigatória no serviço", () => {
  async function approvedCancel(state: "paid" | "awaiting_payment") {
    const o = await H.orderFor(cid, "cli-portas@exemplo.com", state);
    resetAfterSalesLimiterForTests(cid);
    const req = await createAfterSalesRequest(cid, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    const r = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } });
    await changeAfterSalesStatus(H.atendimento, { id: r.id, to: "approved", version: r.version });
    return { orderId: o.orderId, requestId: r.id };
  }
  const refunds = (orderId: string) => db.paymentRefund.count({ where: { orderId } });

  it("pedido pago SEM a reautenticação informada: recusado, nada estornado", async () => {
    const a = await approvedCancel("paid");
    await expect((executeCancellation as (u: unknown, r: unknown) => Promise<unknown>)(H.admin, { requestId: a.requestId, idempotencyKey: randomUUID() })).rejects.toThrow();
    expect(await refunds(a.orderId)).toBe(0);
  });

  it("pedido pago: a reautenticação roda ANTES do estorno, e um erro nela não estorna nada", async () => {
    const a = await approvedCancel("paid");
    const ordem: string[] = [];
    await expect(executeCancellation(H.admin, { requestId: a.requestId, idempotencyKey: randomUUID() },
      { beforeRefund: async () => { ordem.push(`antes:${H.gatewayCalls.refund.length}`); throw new Error("código errado"); } })).rejects.toThrow("código errado");
    expect(await refunds(a.orderId)).toBe(0);
    expect(ordem).toHaveLength(1);
    const b = await approvedCancel("paid");
    const antes = H.gatewayCalls.refund.length;
    let visto = -1;
    const out = await executeCancellation(H.admin, { requestId: b.requestId, idempotencyKey: randomUUID() }, { beforeRefund: async () => { visto = H.gatewayCalls.refund.length; } });
    expect(out.kind).toBe("refund");
    expect(visto).toBe(antes);
  });

  it("pedido NÃO pago: a reautenticação não é chamada (cancelamento sem dinheiro é operação)", async () => {
    const a = await approvedCancel("awaiting_payment");
    let chamada = false;
    const out = await executeCancellation(H.admin, { requestId: a.requestId, idempotencyKey: randomUUID() }, { beforeRefund: async () => { chamada = true; } });
    expect(out.kind).toBe("cancelled");
    expect(chamada).toBe(false);
  });
});
