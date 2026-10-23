# Lido com `source` pelo atualizar.sh e pelo criar-admin.sh (não é comando): descobre o banco que o APP usa, a partir do
# próprio DATABASE_URL do .env.production da pasta atual. Define PG_USER e PG_NOME, ou explica e devolve 1 (nunca adivinha).
# Regras (revisões do #104): UMA única linha não comentada com a chave DATABASE_URL, com QUALQUER separador (o leitor de .env
# do compose aceita `=` e `:`, e vale a última repetida); no formato que o 06-env.sh escreve (aspas simples, host `db`, sem `?`,
# usuário e banco simples); e nenhuma variável PG* no arquivo (o psql/pg_dump dentro do contêiner obedeceria a elas).
banco_do_app() {
  local n linha url
  n="$(grep -cE '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL([^A-Za-z0-9_]|$)' .env.production || true)"
  if grep -qE '^[[:space:]]*(export[[:space:]]+)?PG[A-Za-z0-9_]*([^A-Za-z0-9_]|$)' .env.production; then
    echo "RECUSADO: o .env.production tem variável PG* (PGHOST, PGOPTIONS…): o psql e o pg_dump poderiam ler outro banco."
    return 1
  fi
  linha="$(grep -E "^DATABASE_URL='[^']*'\$" .env.production || true)"
  url="${linha#DATABASE_URL=\'}"; url="${url%\'}"
  if [ "$n" != 1 ] || [ -z "$linha" ] || [ "$(wc -l <<<"$linha")" != 1 ] \
    || ! [[ "$url" =~ ^postgres(ql)?://([a-z0-9_]+):[^@/?#]*@db(:5432)?/([a-z0-9_]+)$ ]]; then
    echo "RECUSADO: o DATABASE_URL do .env.production não está no formato esperado (uma linha, host db, sem '?')."
    return 1
  fi
  PG_USER="${BASH_REMATCH[2]}"; PG_NOME="${BASH_REMATCH[4]}"
}
