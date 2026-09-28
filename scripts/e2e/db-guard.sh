#!/usr/bin/env bash
# Guarda de banco de TESTE para scripts destrutivos (camada 1; a camada 2 é o `truncateAll` em tests/db/setup.ts).
# Política ÚNICA: o nome do banco em DATABASE_URL tem de TERMINAR EXATAMENTE em `_test` (ex.: infinity_store_test).
# `infinity_store`, `infinity_store_testing`, `..._TEST`, URL vazia/malformada ou em formato "chave=valor" → recusa.
# Nunca imprime a URL (tem senha) — só a mensagem fixa.
#
# Uso:  source scripts/e2e/db-guard.sh; require_test_database   → exporta E2E_PSQL_URL (URL sem query, para o psql)

# Imprime o nome do banco de uma URL postgres(ql)://… ou falha (status 1). Estrito: um único segmento de caminho,
# só [A-Za-z0-9_], sem codificação %. Não usa nada além de expansão de parâmetros do bash.
e2e_db_name_from_url() {
  local url="${1:-}" rest path
  case "$url" in postgres://*|postgresql://*) ;; *) return 1 ;; esac
  rest="${url#*://}"
  rest="${rest%%\?*}"; rest="${rest%%#*}"             # sem query/fragmento
  case "$rest" in */*) ;; *) return 1 ;; esac           # precisa de /<banco>
  path="${rest#*/}"                                     # tudo depois do 1º "/" (autoridade não pode ter "/" cru)
  [ -n "$path" ] || return 1
  case "$path" in */*|*%*) return 1 ;; esac             # um segmento só; nada codificado
  [[ "$path" =~ ^[A-Za-z0-9_]+$ ]] || return 1
  printf '%s\n' "$path"
}

e2e_is_test_db_name() {
  [[ "${1:-}" =~ ^[A-Za-z0-9_]+_test$ ]]
}

require_test_database() {
  local name
  if ! name="$(e2e_db_name_from_url "${DATABASE_URL:-}")"; then
    echo "E2E reset recusado: DATABASE_URL ausente ou inválida." >&2; exit 64
  fi
  if ! e2e_is_test_db_name "$name"; then
    echo "E2E reset recusado: banco não é um banco de teste." >&2; exit 64
  fi
  E2E_PSQL_URL="${DATABASE_URL%%\?*}"                   # psql recusa parâmetros do Prisma (?schema=…)
  export E2E_PSQL_URL
}
