/**
 * URL do banco para o `pg`/libpq (R-04, revisão B-4): tira só os parâmetros do Prisma (`schema`, `connection_limit`, `pgbouncer`…),
 * que a libpq recusa, e MANTÉM os de conexão segura (`sslmode` e afins) — antes, cortar tudo depois do `?` derrubava o TLS de um
 * banco remoto sem avisar.
 */
const LIBPQ_PARAMS = new Set(["sslmode", "sslrootcert", "sslcert", "sslkey", "sslcrl", "connect_timeout", "application_name", "target_session_attrs"]);

export function libpqUrl(url: string) {
  const u = new URL(url.trim());
  for (const k of [...u.searchParams.keys()]) if (!LIBPQ_PARAMS.has(k)) u.searchParams.delete(k);
  return u.href;
}
