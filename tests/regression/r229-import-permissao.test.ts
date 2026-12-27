/** r263 M-1 — sem `integrations.write`, a ação NÃO lê o arquivo (ler um arquivo hostil ocupa o único processo da loja). */
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ lidos: 0, redirects: [] as string[], permissions: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { h.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); } }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({ id: "00000000-0000-4000-8000-0000000229f1", email: "a@x", name: "a", roles: ["stock"], permissions: h.permissions }) }));
vi.mock("@/modules/auth/step-up", () => ({ requireStepUp: async () => undefined }));
vi.mock("@/modules/catalog/sort-cache", () => ({ clearCatalogSortCache: () => undefined }));
vi.mock("@/modules/imports/ml-report", () => ({ parseMlReport: () => { h.lidos++; return { rows: [], excluded: [], sales: 0 }; } }));
vi.mock("@/modules/imports/imports.service", () => ({ parseSalesCsv: () => { h.lidos++; return []; }, previewMercadoLivreSales: async () => ({ importId: "i1" }), applyMercadoLivreSales: async () => undefined, rollbackImport: async () => undefined, linkSalesCode: async () => undefined }));

const { previewAction } = await import("@/app/(admin)/admin/importacao/actions");
const enviar = async (nome: string) => {
  const fd = new FormData(); fd.set("file", new File(["conteudo"], nome));
  try { await previewAction(fd); } catch (e) { if (!String((e as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw e; }
};

describe("importação de vendas — permissão antes da leitura", () => {
  it.each(["relatorio.xlsx", "vendas.csv"])("%s: sem a permissão, nada é lido", async (nome) => {
    h.permissions = ["products.write"]; await enviar(nome);
    expect(h.lidos).toBe(0);
    expect(new URL(h.redirects.at(-1)!, "http://x").searchParams.get("erro")).toBeTruthy();
  });
  it("com a permissão, lê", async () => {
    h.permissions = ["integrations.write"]; await enviar("relatorio.xlsx");
    expect(h.lidos).toBe(1);
  });
});
