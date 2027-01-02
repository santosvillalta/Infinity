/**
 * Guardador de curta duração dos números do topo de Painel › Clientes (docs/03-funcionalidades/LISTA_CLIENTES_RAPIDA.md).
 * Só em memória do servidor; não cria dado nem fonte de verdade. Guarda só números agregados da loja (nada de pessoa).
 * - fresco (até `ttlMs`): entrega o guardado, sem calcular;
 * - velho (até `maxStaleMs`): entrega o guardado na hora e renova em segundo plano, UMA renovação por vez; se a renovação falha, mantém o
 *   número anterior, avisa e só tenta de novo depois de `retryMs`;
 * - o prazo cresce com o custo: se calcular levou T, o prazo fresco é no mínimo 10×T (a renovação ocupa o banco no máximo ~10% do tempo, mesmo
 *   numa loja enorme em que a soma leva dezenas de segundos) e o limite de "velho" é no mínimo 3× o prazo fresco;
 * - sem valor ou passou do limite: calcula na hora; quem chega junto espera a MESMA conta. Falha sem valor guardado = erro (nunca um zero).
 */
export type SwrCache<T> = { get(load: () => Promise<T>): Promise<T>; clear(): void };

export function createSwrCache<T>(o: { ttlMs: number; maxStaleMs: number; retryMs?: number; clock?: () => number; onError?: (e: unknown) => void }): SwrCache<T> {
  const clock = o.clock ?? Date.now;
  const retryMs = o.retryMs ?? 10_000;
  let value: { v: T; at: number } | null = null;
  let inflight: Promise<T> | null = null;
  let failedAt = Number.NEGATIVE_INFINITY;
  let costMs = 0;
  const ttl = () => Math.max(o.ttlMs, costMs * 10);
  const maxStale = () => Math.max(o.maxStaleMs, ttl() * 3);

  function refresh(load: () => Promise<T>): Promise<T> {
    if (inflight) return inflight;
    const started = clock();
    const p = load().then(
      (v) => { value = { v, at: clock() }; costMs = Math.max(0, value.at - started); return v; },
      (e: unknown) => { failedAt = clock(); o.onError?.(e); throw e; },
    ).finally(() => { if (inflight === p) inflight = null; });
    inflight = p;
    return p;
  }

  return {
    async get(load) {
      const age = value ? clock() - value.at : Number.POSITIVE_INFINITY;
      if (value && age < ttl()) return value.v;
      if (value && age < maxStale()) {
        if (!inflight && clock() - failedAt >= retryMs) refresh(load).catch(() => undefined);
        return value.v;
      }
      return refresh(load);
    },
    clear() { value = null; inflight = null; failedAt = Number.NEGATIVE_INFINITY; costMs = 0; },
  };
}
