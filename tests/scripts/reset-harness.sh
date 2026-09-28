#!/usr/bin/env bash
# Apoio de tests/scripts/reset-guard.test.ts. Lê da ENTRADA PADRÃO (o bash do WSL descarta/reinterpreta argumentos):
#   linha 1: modo — "reset" (roda scripts/e2e/reset.sh com psql/pnpm FALSOS) ou "guard" (só a política de nome)
#   linha 2: DATABASE_URL a testar (pode ser vazia)
# Nenhum banco é tocado: no modo "reset", psql e pnpm são stubs que só anotam a chamada.
set -u
IFS= read -r MODE || true
IFS= read -r URL || true
cd "$(dirname "$0")/../.."

if [ "$MODE" = "guard" ]; then
  source scripts/e2e/db-guard.sh
  if n="$(e2e_db_name_from_url "$URL")" && e2e_is_test_db_name "$n"; then echo "OK:$n"; else echo "RECUSADO"; fi
  exit 0
fi

T="$(mktemp -d)"
for c in psql pnpm; do
  printf '#!/bin/sh\necho "%s $*" >> "%s/calls"\n' "$c" "$T" > "$T/$c"; chmod +x "$T/$c"
done
export PATH="$T:$PATH"
if [ -n "$URL" ]; then export DATABASE_URL="$URL"; else unset DATABASE_URL; fi
bash scripts/e2e/reset.sh > "$T/out" 2>&1; code=$?
echo "EXIT=$code"; echo "---OUT"; cat "$T/out"; echo "---CALLS"; cat "$T/calls" 2>/dev/null
rm -rf "$T"
