/**
 * Arquiteto 29 — M-3 do #159, o que faltava: a planilha de produtos (aplicar/desfazer) e a importação de vendas do Mercado Livre mudam preço,
 * custo e ESTOQUE em massa, mas não renovavam a loja (a ordem por preço e o filtro "só disponíveis" ficam guardados por até 1 minuto, e as
 * páginas do Next também). Agora, quando DÁ CERTO, renovam só as páginas da loja que mostram preço e estoque (`revalidateStore`) — nunca o
 * layout raiz do site; quando falha, nada é renovado; prévia não muda nada na loja. Substituídos: `next/*` e os services chamados (sem banco).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";

const h = vi.hoisted(() => ({ paths: [] as string[], fail: false, redirects: [] as string[], cacheCleared: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string, t?: string) => { h.paths.push(t ? `${p}|${t}` : p); } }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { h.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); } }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({ id: "00000000-0000-4000-8000-0000000029f9", email: "a@x", name: "a", roles: ["admin"], permissions: ["products.write"] }) }));
vi.mock("@/modules/auth/step-up", () => ({ requireStepUp: async () => undefined }));
vi.mock("@/modules/catalog/sort-cache", () => ({ clearCatalogSortCache: () => { h.cacheCleared++; } }));
const talvezFalhe = async () => { if (h.fail) throw new ValidationError("A planilha mudou depois da prévia.", "x"); return { importId: "i1" }; };
vi.mock("@/modules/imports/catalog-import.service", () => ({ applyCatalogImport: talvezFalhe, rollbackCatalogImport: talvezFalhe, previewCatalogImport: talvezFalhe }));
vi.mock("@/modules/imports/imports.service", () => ({ applyMercadoLivreSales: talvezFalhe, rollbackImport: talvezFalhe, previewMercadoLivreSales: talvezFalhe, parseSalesCsv: () => [] }));

const planilha = await import("@/app/(admin)/admin/produtos/planilha/actions");
const vendas = await import("@/app/(admin)/admin/importacao/actions");
const ID = "00000000-0000-4000-8000-0000000029fa";
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const roda = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw e; } };
const lojaRenovada = () => h.paths.includes("/") && h.paths.includes("/p/[slug]|page") && h.paths.includes("/c");

beforeEach(() => { h.paths.length = 0; h.redirects.length = 0; h.fail = false; h.cacheCleared = 0; });

describe("Arq29 — planilha e importação de vendas renovam a loja só quando deram certo", () => {
  const casos: [string, () => Promise<unknown>][] = [
    ["planilha: aplicar", () => planilha.applyCatalogAction(fd({ importId: ID }))],
    ["planilha: desfazer", () => planilha.rollbackCatalogAction(fd({ importId: ID }))],
    ["vendas do Mercado Livre: aplicar", () => vendas.applyAction(fd({ importId: ID }))],
    ["vendas do Mercado Livre: desfazer", () => vendas.rollbackAction(fd({ importId: ID }))],
  ];
  for (const [nome, acao] of casos) it(`${nome}: sucesso renova a loja e limpa a ordem guardada; erro não renova nada`, async () => {
    await roda(acao());
    expect(lojaRenovada(), `${nome} ok`).toBe(true);
    expect(h.cacheCleared, "a ordem por preço guardada é descartada").toBeGreaterThanOrEqual(1);
    expect(h.paths.some((p) => p.includes("layout")), "nunca o layout raiz").toBe(false);
    h.paths.length = 0; h.cacheCleared = 0; h.fail = true;
    await roda(acao());
    expect(lojaRenovada(), `${nome} com erro`).toBe(false);
    expect(h.cacheCleared).toBe(0);
    expect(new URL(h.redirects.at(-1) ?? "/", "http://x").searchParams.get("erro")).toBeTruthy();
  });
  it("só a prévia da planilha NÃO mexe na loja (nada foi aplicado)", async () => {
    const envio = new FormData(); envio.set("file", new File(["sku"], "p.csv"));
    await roda(planilha.previewCatalogAction(envio));
    expect(lojaRenovada()).toBe(false);
    expect(h.cacheCleared).toBe(0);
  });
});
