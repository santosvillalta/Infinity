/**
 * R-235 (docs/03-funcionalidades/PESO_UM_LUGAR.md) — peso num lugar só, pelas SERVER ACTIONS reais com sessão simulada.
 * Prova: (1) a gravação em gramas dá a MESMA linha que o caminho de antes (serviço `updateProduct` com gramas); (2) uma aba aberta antes do deploy
 * (campo `weightKg`, sem `weightG`) é recusada e NÃO apaga o peso gravado; (3) decimal em gramas é recusado; (4) o pacote volta para a aba Frete e medidas
 * e grava igual; (5) o peso que o frete usa (offerPackage) não mudou.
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
const { offerPackage } = await import("@/modules/shipping/offer-package");
const F = await import("@/app/(admin)/admin/frete/actions");
const Ship = await import("@/modules/shipping/shipping-admin.service");

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const run = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as Error).message).includes("NEXT_REDIRECT")) throw e; } return session.redirects.at(-1) ?? ""; };
const param = (url: string, k: string) => decodeURIComponent(new URL(url, "http://x").searchParams.get(k) ?? "");
const freshAdmin = () => ({ ...H.admin, sessionId: randomUUID(), mfaEnabled: true, stepUpAt: new Date(), mustEnrollMfa: false });
const draft = (sku: string) => S.createProduct(H.admin, { sku, name: `Rascunho ${sku}` });
const medidas = (id: string, extra: Record<string, string>) => form({ $id: id, $tab: "medidas", $checks: "", name: "Rascunho", heightCm: "1", widthCm: "2", lengthCm: "3", ...extra });
const row = (id: string) => db.product.findUniqueOrThrow({ where: { id }, select: { weightGrams: true, heightMm: true, widthMm: true, lengthMm: true } });
const audits = (id: string) => db.auditLog.count({ where: { action: "product.updated", entityId: id } });

beforeAll(async () => { await truncateAll(); await H.setupStore(); }, 180_000);
beforeEach(() => { session.user = freshAdmin(); session.redirects = []; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("peso da peça em gramas (aba Frete e medidas)", () => {
  it("grava a MESMA linha que o caminho de antes: 250 g pela tela = 250 g pelo serviço", async () => {
    const a = await draft("R235-A"); const b = await draft("R235-B");
    const url = await run(P.updateProductAction(medidas(a.id, { weightG: "250" })));
    expect(param(url, "erro")).toBe("");
    await S.updateProduct(H.admin, b.id, { weightGrams: 250, heightMm: 10, widthMm: 20, lengthMm: 30 });
    expect(await row(a.id)).toEqual(await row(b.id));
    expect((await row(a.id)).weightGrams).toBe(250);
    expect(await audits(a.id)).toBe(1);
  });
  it("campo em branco grava null, como antes", async () => {
    const p = await draft("R235-C");
    await db.product.update({ where: { id: p.id }, data: { weightGrams: 90 } });
    const url = await run(P.updateProductAction(medidas(p.id, { weightG: "" })));
    expect(param(url, "erro")).toBe("");
    expect((await row(p.id)).weightGrams).toBeNull();
  });
  it("aba aberta ANTES do deploy (só weightKg): recusa com texto claro e NÃO apaga o peso gravado", async () => {
    const p = await draft("R235-D");
    await db.product.update({ where: { id: p.id }, data: { weightGrams: 90 } });
    const antes = await audits(p.id);
    const url = await run(P.updateProductAction(medidas(p.id, { weightKg: "0,2" })));
    expect(param(url, "erro")).toMatch(/Recarregue a página/);
    expect((await row(p.id)).weightGrams).toBe(90);
    expect(await audits(p.id)).toBe(antes);
  });
  it("decimal em gramas ('0,250') é recusado, sem gravar", async () => {
    const p = await draft("R235-E");
    await db.product.update({ where: { id: p.id }, data: { weightGrams: 90 } });
    const url = await run(P.updateProductAction(medidas(p.id, { weightG: "0,250" })));
    expect(param(url, "erro")).toMatch(/gramas/);
    expect((await row(p.id)).weightGrams).toBe(90);
  });
});

describe("pacote da opção: grava igual, volta para a aba Frete e medidas, e o frete usa o mesmo peso", () => {
  it("setOfferPackageAction grava o pacote e redireciona para ?aba=medidas", async () => {
    const p = await draft("R235-F");
    await db.product.update({ where: { id: p.id }, data: { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    const o = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    const url = await run(P.setOfferPackageAction(form({ $id: p.id, $tab: "medidas", offerId: o.id, packageWeightGrams: "1900", packageHeightCm: "12", packageWidthCm: "10", packageLengthCm: "20" })));
    expect(url).toMatch(/aba=medidas/);
    expect(param(url, "erro")).toBe("");
    const dep = await db.productOffer.findUniqueOrThrow({ where: { id: o.id } });
    expect([dep.packageWeightGrams, dep.packageHeightMm, dep.packageWidthMm, dep.packageLengthMm]).toEqual([1900, 120, 100, 200]);
    const prod = await db.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(offerPackage({ ...dep, product: prod })).toMatchObject({ weightGrams: 1900, source: "package" });
  });
  it("sem pacote, o frete segue usando peso da peça × unidades (regra de sempre)", async () => {
    const p = await draft("R235-G");
    await db.product.update({ where: { id: p.id }, data: { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    await db.productOffer.updateMany({ where: { productId: p.id }, data: { packQty: 500 } });
    const o = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    const prod = await db.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(offerPackage({ ...o, product: prod })).toMatchObject({ weightGrams: 1000, source: "unit" });
  });
});

describe("Testar frete (/admin/frete) em gramas — o resultado é o MESMO de antes para o mesmo peso", () => {
  const pacote = { destinationZip: "04567-000", quantity: "1", subtotal: "", heightCm: "10", widthCm: "10", lengthCm: "10" };
  const opcoes = (r: { options?: { displayName: string; priceLabel: string; priceCents: number }[] }) => (r.options ?? []).map((o) => [o.displayName, o.priceCents, o.priceLabel]);
  it("250 g dá o mesmo que 0,25 kg dava (serviço de antes, em kg) — e cotação de verdade, não vazia", async () => {
    const antes = await Ship.testShippingQuote(H.admin, { ...pacote, weightKg: 0.25 });
    const agora = await F.testQuoteAction({}, form({ ...pacote, weightG: "250" }));
    expect(agora.error).toBeUndefined();
    expect(agora.options?.length).toBeGreaterThan(0);
    expect(opcoes(agora)).toEqual(antes.options.map((o) => [o.displayName, o.priceCents, expect.any(String)]));
  });
  it("vários pesos: 1 g, 333 g, 1.500 g e 30.000 g batem com o serviço em kg", async () => {
    for (const g of [1, 333, 1500, 30000]) {
      const antes = await Ship.testShippingQuote(H.admin, { ...pacote, weightKg: g / 1000 }).catch((e) => ({ erro: String(e.message) }));
      const agora = await F.testQuoteAction({}, form({ ...pacote, weightG: String(g) }));
      if ("erro" in antes) expect(agora.error, String(g)).toBeTruthy();
      else expect(opcoes(agora).map((x) => x[1]), String(g)).toEqual(antes.options.map((o) => o.priceCents));
    }
  });
  it("página aberta ANTES da instalação (campo em kg, sem weightG): recusa, nunca lê 0,25 como gramas", async () => {
    const r = await F.testQuoteAction({}, form({ ...pacote, weightKg: "0,25" }));
    expect(r.options).toBeUndefined();
    expect(r.error).toMatch(/Recarregue a página/);
  });
  it("decimal em gramas (0,25) é recusado com o mesmo texto da aba do produto", async () => {
    const r = await F.testQuoteAction({}, form({ ...pacote, weightG: "0,25" }));
    expect(r.options).toBeUndefined();
    expect(r.error).toMatch(/números inteiros, em gramas/);
  });
  it("com produto escolhido o peso do pacote manual (em branco) não atrapalha", async () => {
    const p = await draft("R235-T");
    await db.product.update({ where: { id: p.id }, data: { weightGrams: 300, heightMm: 100, widthMm: 100, lengthMm: 100 } });
    const o = await db.productOffer.findFirstOrThrow({ where: { productId: p.id } });
    const r = await F.testQuoteAction({}, form({ destinationZip: "04567-000", quantity: "1", subtotal: "", offerId: o.id, weightG: "" }));
    expect(r.error).toBeUndefined();
  });
});
