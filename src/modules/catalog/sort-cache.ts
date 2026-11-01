/**
 * R-186 (docs/03-funcionalidades/R-186_R-187_VITRINE_ESTOQUE_PAGINADOS.md): cache curto, em memória do processo, das chaves de ordenação
 * por preço da vitrine, por recorte. Só o que a loja MOSTRA (ordem e filtros); o cartão e o preço cobrado são calculados na hora. Acessos
 * simultâneos ao mesmo recorte esperam a mesma conta; erro não fica guardado. `revalidateStore` limpa tudo depois de uma ação do painel.
 */
import { catalogSortCache } from "@config/storefront";

type Entry = { at: number; value: Promise<unknown> };
const entries = new Map<string, Entry>();
let ttlMs: number = catalogSortCache.ttlMs;

export function cachedSortKeys<T>(key: string, compute: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = entries.get(key);
  if (hit && now - hit.at < ttlMs) { entries.delete(key); entries.set(key, hit); return hit.value as Promise<T>; }   // mais recente no fim
  const value = compute();
  if (ttlMs <= 0) return value;
  entries.set(key, { at: now, value });
  value.catch(() => { if (entries.get(key)?.value === value) entries.delete(key); });
  while (entries.size > catalogSortCache.maxEntries) entries.delete(entries.keys().next().value!);
  return value;
}

export function clearCatalogSortCache() { entries.clear(); }

/** Só testes: liga/desliga o cache (desligado nos testes por padrão — ver `config/storefront.ts`). */
export function setCatalogSortCacheTtlForTests(ms: number | null) { ttlMs = ms ?? catalogSortCache.ttlMs; entries.clear(); }
