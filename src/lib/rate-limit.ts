/**
 * Rate limit em memória (janela fixa). Suficiente para uma instância; para várias instâncias
 * trocar por implementação no Postgres/Redis mantendo esta interface.
 */
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

/** `count` (26A.7): tentativas na janela atual, incluindo esta — permite agir só na PRIMEIRA vez que estoura. */
export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number; count: number };

export function createRateLimiter(opts: { max: number; windowMs: number; now?: () => number }) {
  const now = opts.now ?? (() => Date.now());   // lido a cada uso (relógio simulado nos testes alcança os limitadores do módulo)
  return {
    hit(key: string): RateLimitResult {
      const t = now();
      const b = buckets.get(key);
      if (!b || b.resetAt <= t) {
        buckets.set(key, { count: 1, resetAt: t + opts.windowMs });
        return { allowed: true, remaining: opts.max - 1, retryAfterSeconds: 0, count: 1 };
      }
      b.count += 1;
      const allowed = b.count <= opts.max;
      return { allowed, remaining: Math.max(0, opts.max - b.count), retryAfterSeconds: allowed ? 0 : Math.ceil((b.resetAt - t) / 1000), count: b.count };
    },
    /** 26A.7: consulta SEM contar (ex.: limite que só soma falhas). `allowed` = ainda cabe mais uma. */
    peek(key: string): { allowed: boolean; count: number; retryAfterSeconds: number } {
      const t = now();
      const b = buckets.get(key);
      if (!b || b.resetAt <= t) return { allowed: true, count: 0, retryAfterSeconds: 0 };
      const allowed = b.count < opts.max;
      return { allowed, count: b.count, retryAfterSeconds: allowed ? 0 : Math.ceil((b.resetAt - t) / 1000) };
    },
    reset(key: string) { buckets.delete(key); },
  };
}
