#!/usr/bin/env bash
# SEC-01 — queda forçada do banco logo após a validação (crash-check.ts). Cria um cluster PostgreSQL DESCARTÁVEL num
# diretório temporário (porta própria, banco `sec01_crash_test`), aplica as migrations do diretório do código testado,
# derruba com `stop -m immediate`, reinicia (recuperação pelo WAL) e confere no banco o que sobreviveu. Apaga tudo no fim.
# `wal_writer_delay=10s` deixa determinístico o que uma confirmação SEM flush perderia (nada é escrito em segundo plano).
# Uso (como root, Postgres 16 local): bash scripts/dev/sec01-durability/run.sh [diretório-do-código]
set -euo pipefail
CODE=$(cd "${1:-$(dirname "$0")/../../..}" && pwd)
PGBIN=${SEC01_PGBIN:-/usr/lib/postgresql/16/bin}; PORT=${SEC01_PORT:-5499}
DATA=$(mktemp -d /tmp/sec01-crash-XXXXXX); chown postgres "$DATA"
as_pg() { su postgres -c "$*"; }
cleanup() { as_pg "$PGBIN/pg_ctl -D $DATA stop -m fast" >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT
as_pg "$PGBIN/initdb -D $DATA -A trust -U postgres" >/dev/null
printf "port = %s\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = '%s'\nwal_writer_delay = 10000ms\nfsync = on\nsynchronous_commit = on\n" "$PORT" "$DATA" >> "$DATA/postgresql.conf"
start() { as_pg "$PGBIN/pg_ctl -D $DATA -l $DATA/log -w start" >/dev/null; }
start
URL="postgresql://postgres@127.0.0.1:$PORT/sec01_crash_test"
psql "postgresql://postgres@127.0.0.1:$PORT/postgres" -qc "CREATE DATABASE sec01_crash_test"
(cd "$CODE" && DATABASE_URL="$URL" node_modules/.bin/prisma migrate deploy >/dev/null)
q() { psql "$URL" -Atc "$1"; }
run() {   # $1 = modo
  local out; out=$(cd "$CODE" && set -a && . ./.env.test && set +a && DATABASE_URL="$URL" SEC01_PGDATA="$DATA" SEC01_PGBIN="$PGBIN" \
    node_modules/.bin/tsx --tsconfig tsconfig.json "$CODE/scripts/dev/sec01-durability/crash-check.ts" "$1" 2>/dev/null | tail -1)
  start; echo "$out"
}
echo "== código: $(git -C "$CODE" describe --always --dirty) · queda logo após a validação CONFIRMAR o código"
J=$(run consumo); QID=$(echo "$J" | sed -E 's/.*"quoteId":"([^"]+)".*/\1/')
echo "   após recuperação: $(q "select 'consumed_at '||coalesce(to_char(consumed_at,'HH24:MI:SS'),'NULO (código voltou a ser utilizável)')||' · attempts '||attempts from customer_access_codes where quote_id='$QID'")"
echo "== queda logo após 3 tentativas ERRADAS"
J=$(run tentativas); QID=$(echo "$J" | sed -E 's/.*"quoteId":"([^"]+)".*/\1/')
echo "   após recuperação: $(q "select 'attempts '||attempts||' (esperado 3) · consumed_at '||coalesce(to_char(consumed_at,'HH24:MI:SS'),'nulo') from customer_access_codes where quote_id='$QID'")"
