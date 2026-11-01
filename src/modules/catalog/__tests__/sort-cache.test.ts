import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { cachedSortKeys, clearCatalogSortCache, setCatalogSortCacheTtlForTests } from "../sort-cache";
import { revalidateStore } from "@/lib/store-revalidate";
import { catalogSortCache } from "@config/storefront";

afterEach(() => { setCatalogSortCacheTtlForTests(null); vi.useRealTimers(); });

describe("R-186 — cache das chaves de ordenação da vitrine", () => {
  it("desligado nos testes por padrão: cada chamada calcula", async () => {
    let n = 0; const f = async () => ++n;
    await cachedSortKeys("a", f); await cachedSortKeys("a", f);
    expect(n).toBe(2);
  });
  it("ligado: acessos simultâneos ao mesmo recorte fazem UMA conta; outro recorte faz a sua", async () => {
    setCatalogSortCacheTtlForTests(60_000);
    let n = 0; const f = async () => { n++; await new Promise((r) => setTimeout(r, 10)); return [n]; };
    const all = await Promise.all([cachedSortKeys("a", f), cachedSortKeys("a", f), cachedSortKeys("a", f), cachedSortKeys("b", f)]);
    expect(n).toBe(2);
    expect(all[0]).toBe(all[1]);
  });
  it("vence depois do prazo; erro não fica guardado; limpar renova", async () => {
    setCatalogSortCacheTtlForTests(1_000);
    vi.useFakeTimers({ toFake: ["Date"] });
    let n = 0; const f = async () => ++n;
    await cachedSortKeys("a", f); await cachedSortKeys("a", f);
    expect(n).toBe(1);
    vi.setSystemTime(Date.now() + 1_001);
    await cachedSortKeys("a", f);
    expect(n).toBe(2);
    await expect(cachedSortKeys("x", async () => { throw new Error("banco fora"); })).rejects.toThrow("banco fora");
    await expect(cachedSortKeys("x", async () => "ok")).resolves.toBe("ok");
    clearCatalogSortCache(); await cachedSortKeys("a", f);
    expect(n).toBe(3);
  });
  it("guarda no máximo `maxEntries` recortes (sai o mais antigo)", async () => {
    setCatalogSortCacheTtlForTests(60_000);
    let n = 0; const f = async () => ++n;
    for (let i = 0; i <= catalogSortCache.maxEntries; i++) await cachedSortKeys(`k${i}`, f);
    const before = n;
    await cachedSortKeys(`k${catalogSortCache.maxEntries}`, f);    // o mais novo continua
    expect(n).toBe(before);
    await cachedSortKeys("k0", f);                                  // o mais antigo saiu
    expect(n).toBe(before + 1);
  });
  it("revalidateStore (toda ação do painel que muda a loja) limpa o cache", async () => {
    setCatalogSortCacheTtlForTests(60_000);
    let n = 0; const f = async () => ++n;
    await cachedSortKeys("a", f);
    revalidateStore();
    await cachedSortKeys("a", f);
    expect(n).toBe(2);
  });
});
