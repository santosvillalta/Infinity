/**
 * Arquiteto 13-b — M-3 da revisão do #159 (coordenacao/r159-revisao.md), escrito ANTES da mudança. A loja era renovada
 * (`revalidatePath` do site inteiro) em TODA ação da tela do produto e da tela Estoque, inclusive quando a ação FALHOU e nas que não
 * mudam nada do que a loja mostra (identificador externo). Agora: só depois de dar certo, só nas ações que mudam a loja, e só as
 * páginas da loja (`revalidateStore`). Substituídos: `next/*`, a sessão e os services chamados (sem banco).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";

const h = vi.hoisted(() => ({ paths: [] as string[], fail: false }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string, t?: string) => { h.paths.push(t ? `${p}|${t}` : p); } }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); } }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({ id: "00000000-0000-4000-8000-0000000013e1", email: "a@x", name: "a", roles: ["admin"], permissions: ["products.write", "inventory.write"] }) }));
vi.mock("@/lib/db", async () => ({ db: {}, Prisma: (await import("@/generated/prisma/client")).Prisma }));
const talvezFalhe = async () => { if (h.fail) throw new ValidationError("Quantidade inválida", "quantity"); return {}; };
vi.mock("@/modules/inventory/inventory.service", () => ({ adjustStock: talvezFalhe, recordMovement: talvezFalhe, recordInventoryCount: talvezFalhe, reverseMovement: talvezFalhe }));
vi.mock("@/modules/products/products.service", () => ({ addAlias: talvezFalhe, removeAlias: talvezFalhe, removeImage: talvezFalhe }));

const produtos = await import("@/app/(admin)/admin/produtos/actions");
const estoque = await import("@/app/(admin)/admin/estoque/actions");
const PID = "00000000-0000-4000-8000-0000000013e2";
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const roda = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw e; } };
const lojaRenovada = () => h.paths.some((p) => p === "/" || p.startsWith("/|") || p.startsWith("/c") || p.startsWith("/p/"));

beforeEach(() => { h.paths.length = 0; h.fail = false; });

describe("Arq13-b — a loja só é renovada quando a ação deu certo e muda o que ela mostra", () => {
  it("ajuste de estoque pela tela do produto: deu certo → renova a loja; falhou → não", async () => {
    await roda(produtos.adjustStockAction(fd({ $id: PID, kind: "entrada", quantity: "5", reason: "compra" })));
    expect(lojaRenovada()).toBe(true);
    h.paths.length = 0; h.fail = true;
    await roda(produtos.adjustStockAction(fd({ $id: PID, kind: "entrada", quantity: "-1", reason: "compra" })));
    expect(lojaRenovada()).toBe(false);
    expect(h.paths).toContain(`/admin/produtos/${PID}`);                          // a tela do painel continua renovada
  });
  it("tela Estoque: lançamento que falhou não renova a loja; o que deu certo renova", async () => {
    h.fail = true;
    await roda(estoque.movementAction(fd({ productId: PID, type: "in_", quantity: "x" })));
    expect(lojaRenovada()).toBe(false);
    h.fail = false;
    await roda(estoque.movementAction(fd({ productId: PID, type: "in_", quantity: "2" })));
    expect(lojaRenovada()).toBe(true);
  });
  it("identificador externo (alias) não aparece na loja: não renova", async () => {
    await roda(produtos.addAliasAction(fd({ $id: PID, alias: "MLB123" })));
    await roda(produtos.removeAliasAction(fd({ $id: PID, alias: "MLB123" })));
    expect(lojaRenovada()).toBe(false);
  });
  it("renovação da loja = só as páginas da loja (início, catálogo, produto), não o layout raiz de tudo", async () => {
    await roda(produtos.adjustStockAction(fd({ $id: PID, kind: "entrada", quantity: "5", reason: "compra" })));
    expect(h.paths).not.toContain("/|layout");
    expect(h.paths).toEqual(expect.arrayContaining(["/", "/c", "/c/[slug]|page", "/p/[slug]|page"]));
  });
});
