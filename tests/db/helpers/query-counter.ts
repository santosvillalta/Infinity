/**
 * Arquiteto 29 — conta as consultas que chegam ao Postgres (provas "antes/depois" do desempenho). O Prisma usa o driver `pg`
 * (adapter-pg); contar em `Client.prototype.query` pega TUDO que sai do processo, sem mexer no código da loja.
 * Uso: `const n = await countQueries(() => funcao())` — devolve o resultado e o número de consultas.
 */
import { createRequire } from "node:module";

// `pg` não traz tipos no projeto (não há @types/pg): carrega pelo require, a mesma classe que o adapter do Prisma usa
const pg = createRequire(import.meta.url)("pg") as { Client: { prototype: unknown } };

type QueryFn = (...a: unknown[]) => unknown;
const proto = pg.Client.prototype as unknown as { query: QueryFn };
const original = proto.query;
let counting = 0; let seen: string[] = [];

proto.query = function patched(this: unknown, ...a: unknown[]) {
  if (counting > 0) { const q = a[0]; seen.push(typeof q === "string" ? q : (q as { text?: string })?.text ?? ""); }
  return original.apply(this, a);
};

/** Roda `fn` e devolve { result, queries } — `queries` é o número de comandos SQL enviados ao banco; `sql` o texto de cada um. */
export async function countQueries<T>(fn: () => Promise<T>): Promise<{ result: T; queries: number; sql: string[] }> {
  counting++; const before = seen.length;
  try { const result = await fn(); const sql = seen.slice(before); return { result, queries: sql.length, sql }; }
  finally { counting--; if (counting === 0) seen = []; }
}
