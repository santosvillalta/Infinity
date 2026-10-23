#!/usr/bin/env bash
# Restaura um backup em um banco ALVO. Etapa 22.
# Uso: TARGET_DATABASE_URL=... LAPIDES=<lista de fora mais nova> [PASTA=<pasta que CONTÉM private/; sem ela, os arquivos ficam pendentes> [CONFIRMO_AUSENTES=1]] bash scripts/ops/restore.sh backups/infinity_store_XXXX.dump
#      (ou SEM_LAPIDES=1 no lugar de LAPIDES: o banco fica marcado e a prontidão bloqueia até o `pnpm ops:privacy-reapply`)
# Seguro por padrão: recusa restaurar em banco que já tem tabelas, a menos que FORCE=1.
# Procedimento recomendado: restaurar num banco NOVO, validar (readiness + smoke) e só então apontar a aplicação.
# LGPD, PR-L2 (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14.6): depois do pg_restore, grava a marca de restauração
# (privacy_restore_marks) e reaplica as lápides da lista de fora, ANTES de apontar o app.
set -euo pipefail
: "${TARGET_DATABASE_URL:?defina TARGET_DATABASE_URL (banco de destino)}"
FILE="${1:?informe o arquivo .dump}"
test -f "$FILE" || { echo "arquivo não encontrado: $FILE"; exit 1; }
if [ -n "${LAPIDES:-}" ] && [ "${SEM_LAPIDES:-0}" = "1" ]; then echo "escolha LAPIDES=<arquivo> OU SEM_LAPIDES=1, não os dois"; exit 1; fi
if [ -z "${LAPIDES:-}" ] && [ "${SEM_LAPIDES:-0}" != "1" ]; then
  echo "LGPD (R-08 §14.6): defina LAPIDES=<lista de fora mais nova, baixada do destino do backup> ou SEM_LAPIDES=1"; exit 1
fi
if [ -n "${LAPIDES:-}" ] && [ ! -f "$LAPIDES" ]; then echo "lista de lápides não encontrada: $LAPIDES"; exit 1; fi
URL="${TARGET_DATABASE_URL%%\?*}"
TABLES=$(psql "$URL" ${PGHOST:+--host="$PGHOST"} -tAc "select count(*) from information_schema.tables where table_schema='public'")
if [ "$TABLES" != "0" ] && [ "${FORCE:-0}" != "1" ]; then
  echo "o banco de destino já tem $TABLES tabela(s). Restaure num banco vazio ou use FORCE=1 conscientemente."; exit 1
fi
pg_restore --no-owner --no-privileges --exit-on-error ${FORCE:+--clean --if-exists} --dbname="$URL" ${PGHOST:+--host="$PGHOST"} "$FILE"
echo "restore ok em $(psql "$URL" ${PGHOST:+--host="$PGHOST"} -tAc 'select current_database()'): $(psql "$URL" ${PGHOST:+--host="$PGHOST"} -tAc "select count(*) from information_schema.tables where table_schema='public'") tabelas"
if ! psql "$URL" ${PGHOST:+--host="$PGHOST"} -v ON_ERROR_STOP=1 -tAc "INSERT INTO privacy_restore_marks (id, source) VALUES (gen_random_uuid(), 'restore.sh')" >/dev/null; then
  echo "ERRO: não deu para gravar a marca de restauração da LGPD (backup anterior à migration 20261028200000, ou o banco recusou). Rode as migrations no banco restaurado e depois pnpm ops:privacy-reapply --lista <arquivo> --pasta <pasta que contém private/> --marcar-restaurado. NÃO aponte o app antes disso."
  exit 1
fi
if [ -n "${LAPIDES:-}" ]; then
  if [ -n "${PASTA:-}" ]; then
    TARGET_DATABASE_URL="$TARGET_DATABASE_URL" pnpm -s ops:privacy-reapply --lista "$LAPIDES" --pasta "$PASTA" $( [ "${CONFIRMO_AUSENTES:-0}" = "1" ] && echo --confirmo-ausentes )
  else
    TARGET_DATABASE_URL="$TARGET_DATABASE_URL" pnpm -s ops:privacy-reapply --lista "$LAPIDES" --sem-pasta
  fi
else
  echo "ATENÇÃO (SEM_LAPIDES=1): o banco ficou MARCADO e a prontidão bloqueia até pnpm ops:privacy-reapply --lista <lista de fora mais nova>. NÃO aponte o app antes disso."
fi
