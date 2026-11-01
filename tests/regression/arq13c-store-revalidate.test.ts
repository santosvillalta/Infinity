/**
 * Arquiteto 13-c — B-3 e B-5 da revisão do #166 (coordenacao/r13b-revisao.md). Preço, promoção, categoria e marca mudam o que a loja
 * mostra: depois de salvar com sucesso, as páginas da loja são renovadas (`revalidateStore`); ação com erro, não. Ação rápida da lista
 * com `op` desconhecido não é "sucesso": volta com erro e não mexe na loja. Substituídos: `next/*`, a sessão, a reautenticação e os
 * services chamados (sem banco).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";

const h = vi.hoisted(() => ({ paths: [] as string[], fail: false, redirects: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string, t?: string) => { h.paths.push(t ? `${p}|${t}` : p); } }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { h.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); } }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({ id: "00000000-0000-4000-8000-0000000013f9", email: "a@x", name: "a", roles: ["admin"], permissions: ["products.write"] }) }));
vi.mock("@/modules/auth/step-up", () => ({ requireStepUp: async () => undefined }));
vi.mock("@/lib/db", async () => ({ db: { product: { findUnique: async () => ({ name: "Produto X" }) }, channelPrice: { findFirst: async () => null } },
  Prisma: (await import("@/generated/prisma/client")).Prisma }));
const talvezFalhe = async () => { if (h.fail) throw new ValidationError("Valor inválido", "x"); return { id: "x", status: "active" }; };
// `zeroPriceWarning` (#184): o aviso "preço zerado pela promoção" que as ações de preço leem depois de salvar — aqui, sem aviso
vi.mock("@/modules/pricing/pricing.service", () => ({ setChannelPrice: talvezFalhe, setPriceTiers: talvezFalhe, zeroPriceWarning: async () => null }));
vi.mock("@/modules/categories/categories.service", () => ({ createCategory: talvezFalhe, updateCategory: talvezFalhe, deleteCategory: talvezFalhe }));
vi.mock("@/modules/brands/brands.service", () => ({ createBrand: talvezFalhe, updateBrand: talvezFalhe, deleteBrand: talvezFalhe }));
vi.mock("@/modules/promotions/promotions.service", () => ({ pausePromotion: talvezFalhe, endPromotion: talvezFalhe, unschedulePromotion: talvezFalhe,
  resumePromotion: talvezFalhe, savePromotion: talvezFalhe, discardDraft: talvezFalhe, previewPromotion: talvezFalhe }));
vi.mock("@/modules/products/products.service", () => ({ setProductStatus: talvezFalhe, updateProduct: talvezFalhe }));

const precos = await import("@/app/(admin)/admin/precos/actions");
const categorias = await import("@/app/(admin)/admin/categorias/actions");
const marcas = await import("@/app/(admin)/admin/marcas/actions");
const promocoes = await import("@/app/(admin)/admin/promocoes/actions");
const produtos = await import("@/app/(admin)/admin/produtos/actions");
const ID = "00000000-0000-4000-8000-0000000013fa";
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const roda = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw e; } };
const lojaRenovada = () => h.paths.includes("/") && h.paths.includes("/p/[slug]|page");

beforeEach(() => { h.paths.length = 0; h.redirects.length = 0; h.fail = false; });

describe("Arq13-c — preço, promoção, categoria e marca renovam a loja só quando salvaram", () => {
  const casos: [string, () => Promise<unknown>][] = [
    ["preço", () => precos.quickPriceAction(fd({ offerId: ID, price: "10,00" }))],
    ["categoria", () => categorias.createCategoryAction(fd({ name: "Fontes" }))],
    ["marca", () => marcas.createBrandAction(fd({ name: "Novastar" }))],
    ["pausar promoção", () => promocoes.pausePromotionAction(fd({ id: ID, version: "1" }))],
    ["publicar promoção", () => promocoes.savePromotionAction({ name: "x" })],
  ];
  for (const [nome, acao] of casos) it(`${nome}: sucesso renova; erro não`, async () => {
    await roda(acao());
    expect(lojaRenovada(), `${nome} ok`).toBe(true);
    h.paths.length = 0; h.fail = true;
    await roda(acao());
    expect(lojaRenovada(), `${nome} com erro`).toBe(false);
  });
});

describe("Arq13-c — ação rápida da lista com op desconhecido (B-5)", () => {
  it("volta com erro e não renova a loja", async () => {
    await roda(produtos.quickProductAction(fd({ $id: ID, op: "apagar-tudo" })));
    expect(lojaRenovada()).toBe(false);
    expect(new URL(h.redirects.at(-1) ?? "/", "http://x").searchParams.get("erro")).toBe("Ação desconhecida.");
  });
  it("publicar continua renovando", async () => {
    await roda(produtos.quickProductAction(fd({ $id: ID, op: "publish" })));
    expect(lojaRenovada()).toBe(true);
  });
});
