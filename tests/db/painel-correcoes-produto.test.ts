/**
 * Arq 41 (18/11/2026) — correções do painel de produtos (docs/03-funcionalidades/PAINEL_CORRECOES_PRODUTO.md), pelas SERVER ACTIONS reais
 * com sessão simulada: (1) Garantia/Prazo vazios voltam ao padrão; (2) renomear a opção mexe só no nome.
 * (O item 3, trocar o SKU, NÃO foi implementado: o banco o declara imutável — ver o documento.)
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
const S = await import("@/modules/products/products.service");
const P = await import("@/app/(admin)/admin/produtos/actions");

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const run = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as Error).message).includes("NEXT_REDIRECT")) throw e; } return session.redirects.at(-1) ?? ""; };
const param = (url: string, k: string) => decodeURIComponent(new URL(url, "http://x").searchParams.get(k) ?? "");
const freshAdmin = () => ({ ...H.admin, sessionId: randomUUID(), mfaEnabled: true, stepUpAt: new Date(), mustEnrollMfa: false });
const draft = (sku: string) => S.createProduct(H.admin, { sku, name: `Rascunho ${sku}` });
const audits = (action: string, entityId: string) => db.auditLog.count({ where: { action, entityId } });

beforeAll(async () => { await truncateAll(); await H.setupStore(); }, 180_000);
beforeEach(() => { session.user = freshAdmin(); session.redirects = []; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("1 — Garantia e Prazo vazios voltam ao padrão (só esses dois campos)", () => {
  it("campo esvaziado grava null; os outros textos esvaziados NÃO são apagados", async () => {
    const p = await draft("GAR-1");
    await db.product.update({ where: { id: p.id }, data: { warrantyText: "Garantia especial", leadTimeDays: 9, shortDescription: "Resumo que fica", returnPolicyText: "Troca que fica" } });
    const url = await run(P.updateProductAction(form({ $id: p.id, $tab: "informacoes", $checks: "isFeatured,needsReview", name: "Rascunho GAR-1", warrantyText: "", leadTimeDays: "", shortDescription: "", returnPolicyText: "" })));
    expect(param(url, "erro")).toBe("");
    const dep = await db.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(dep.warrantyText).toBeNull();
    expect(dep.leadTimeDays).toBeNull();
    expect(dep.shortDescription).toBe("Resumo que fica");        // comportamento dos outros textos NÃO mudou
    expect(dep.returnPolicyText).toBe("Troca que fica");
    expect(await audits("product.updated", p.id)).toBe(1);
  });
  it("envio de outra aba (sem o campo) não limpa a garantia", async () => {
    const p = await draft("GAR-2");
    await db.product.update({ where: { id: p.id }, data: { warrantyText: "Garantia especial" } });
    await run(P.updateProductAction(form({ $id: p.id, $tab: "medidas", $checks: "", name: "Rascunho GAR-2", weightKg: "0,2", heightCm: "1", widthCm: "1", lengthCm: "1" })));
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).warrantyText).toBe("Garantia especial");
  });
});

describe("2 — renomear a opção de venda: só o nome", () => {
  it("troca o rótulo e deixa preço, unidades, mínimo, ordem e situação como estavam; audita antes/depois", async () => {
    const p = await draft("REN-1");
    const o = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    const antes = await db.productOffer.findUniqueOrThrow({ where: { id: o.id } });
    const url = await run(P.renameOfferAction(form({ $id: p.id, $tab: "venda", offerId: o.id, label: "  Unidade avulsa  " })));
    expect(param(url, "erro")).toBe("");
    const dep = await db.productOffer.findUniqueOrThrow({ where: { id: o.id } });
    expect(dep.label).toBe("Unidade avulsa");
    expect({ ...dep, label: antes.label, updatedAt: antes.updatedAt }).toEqual(antes);   // todo o resto igual
    expect(await db.channelPrice.count({ where: { offerId: o.id } })).toBe(0);
    expect(await audits("product.offer.updated", p.id)).toBe(1);
  });
  it("opção de OUTRO produto é recusada (anti-IDOR) e nada muda", async () => {
    const a = await draft("REN-2"); const b = await draft("REN-3");
    const ob = await db.productOffer.findFirstOrThrow({ where: { productId: b.id } });
    const url = await run(P.renameOfferAction(form({ $id: a.id, $tab: "venda", offerId: ob.id, label: "Invasora" })));
    expect(param(url, "erro")).toMatch(/não pertence/i);
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: ob.id } })).label).toBe("Unidade");
  });
  it("r236 M-2: nome que cita outra quantidade que o pacote é recusado (preço é o do pacote); o mesmo número passa", async () => {
    const p = await draft("REN-5"); const o = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    await db.productOffer.update({ where: { id: o.id }, data: { label: "100 unidades", packQty: 100 } });
    const erro = param(await run(P.renameOfferAction(form({ $id: p.id, $tab: "venda", offerId: o.id, label: "1000 unidades" }))), "erro");
    expect(erro).toMatch(/diz 1\.000 unidades, mas esta opção vende 100/);
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: o.id } })).label).toBe("100 unidades");
    expect(param(await run(P.renameOfferAction(form({ $id: p.id, $tab: "venda", offerId: o.id, label: "Pacote com 100 unidades" }))), "erro")).toBe("");
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: o.id } })).label).toBe("Pacote com 100 unidades");
  });
  it("r236 B-2: nome repetido no mesmo produto é recusado (sem diferenciar maiúsculas); em outro produto pode", async () => {
    const p = await draft("REN-6"); const q = await draft("REN-7");
    const o1 = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    await db.productOffer.create({ data: { productId: p.id, label: "Pacote 10", packQty: 10, sortOrder: 5 } });
    expect(param(await run(P.renameOfferAction(form({ $id: p.id, $tab: "venda", offerId: o1.id, label: "pacote 10" }))), "erro")).toMatch(/já existe uma opção/i);
    const oq = await db.productOffer.findFirstOrThrow({ where: { productId: q.id } });
    expect(param(await run(P.renameOfferAction(form({ $id: q.id, $tab: "venda", offerId: oq.id, label: "Pacote 10" }))), "erro")).toBe("");
  });
  it("nome vazio é recusado; sem permissão de escrita é recusado", async () => {
    const p = await draft("REN-4"); const o = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    expect(param(await run(P.renameOfferAction(form({ $id: p.id, $tab: "venda", offerId: o.id, label: "   " }))), "erro")).not.toBe("");
    session.user = { ...H.leitor, sessionId: randomUUID(), mfaEnabled: false, stepUpAt: null, mustEnrollMfa: false };
    expect(param(await run(P.renameOfferAction(form({ $id: p.id, $tab: "venda", offerId: o.id, label: "Hack" }))), "erro")).not.toBe("");
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: o.id } })).label).toBe("Unidade");
  });
});

describe("3 — o SKU continua imutável (decisão do banco): a tela não oferece troca e o banco recusa", () => {
  it("UPDATE direto do SKU é recusado pelo trigger products_sku_immutable", async () => {
    const p = await draft("IMUT-1");
    await expect(db.product.update({ where: { id: p.id }, data: { sku: "IMUT-2" } })).rejects.toThrow(/imutável/i);
  });
});
