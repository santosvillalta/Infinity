#!/usr/bin/env bash
# Restaura um backup em um banco ALVO. Etapa 22.
# Uso: TARGET_DATABASE_URL=... bash scripts/ops/restore.sh backups/infinity_store_XXXX.dump
# Seguro por padrão: recusa restaurar em banco que já tem tabelas, a menos que FORCE=1.
# Procedimento recomendado: restaurar num banco NOVO, validar (readiness + smoke) e só então apontar a aplicação.
set -euo pipefail
: "${TARGET_DATABASE_URL:?defina TARGET_DATABASE_URL (banco de destino)}"
FILE="${1:?informe o arquivo .dump}"
test -f "$FILE" || { echo "arquivo não encontrado: $FILE"; exit 1; }
URL="${TARGET_DATABASE_URL%%\?*}"
TABLES=$(psql "$URL" ${PGHOST:+--host="$PGHOST"} -tAc "select count(*) from information_schema.tables where table_schema='public'")
if [ "$TABLES" != "0" ] && [ "${FORCE:-0}" != "1" ]; then
  echo "o banco de destino já tem $TABLES tabela(s). Restaure num banco vazio ou use FORCE=1 conscientemente."; exit 1
fi
pg_restore --no-owner --no-privileges --exit-on-error ${FORCE:+--clean --if-exists} --dbname="$URL" ${PGHOST:+--host="$PGHOST"} "$FILE"
echo "restore ok em $(psql "$URL" ${PGHOST:+--host="$PGHOST"} -tAc 'select current_database()'): $(psql "$URL" ${PGHOST:+--host="$PGHOST"} -tAc "select count(*) from information_schema.tables where table_schema='public'") tabelas"
