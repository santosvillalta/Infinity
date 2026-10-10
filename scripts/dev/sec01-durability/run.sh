#!/usr/bin/env bash
# SEC-01 — GARANTIA DE DURABILIDADE da validação de código de orçamento, com queda real do banco.
#
# Garantia verificada: quando a validação responde (e a action gravaria o cookie), (1) o CONSUMO de um código confirmado
# e (2) as TENTATIVAS erradas já estão no WAL em disco — após queda e recuperação, o código confirmado continua consumido
# e attempts = 3 depois de 3 erros.
#
# Isolamento: cluster PostgreSQL DESCARTÁVEL (initdb num diretório temporário, porta própria, socket próprio, banco
# `sec01_crash_test`), apagado no fim. Nunca toca o banco de desenvolvimento, de teste da suíte ou de produção.
# Configuração do cluster: fsync=on, synchronous_commit=on, full_page_writes=on (os padrões do PostgreSQL) e
# wal_writer_delay=10s — sem escrita do WAL em segundo plano, um commit que não espera o flush SE PERDE na queda
# (torna a regressão determinística; não muda o comportamento de quem espera o flush).
# Queda: `pg_ctl stop -m immediate` (SIGQUIT, sem checkpoint) logo após a resposta; reinício exige RECUPERAÇÃO pelo WAL
# (conferida no log do servidor). Não simula queda do SO/disco, restore de backup nem failover para réplica.
#
# Uso (root, PostgreSQL 16 local):
#   bash scripts/dev/sec01-durability/run.sh --mode verify    [--rev <commit>]   # APROVAÇÃO da correção
#   bash scripts/dev/sec01-durability/run.sh --mode reproduce --rev 7d191cc      # REPRODUÇÃO do bug (não é teste verde)
# Sem --rev: testa a árvore de trabalho deste repositório. Com --rev: o harness cria um worktree DESCARTÁVEL daquela revisão
# (git worktree no diretório temporário + node_modules por link + prisma generate lá dentro) e o remove no fim — nenhum
# checkout existente é alterado. O harness (este script e crash-check.ts) é sempre o desta árvore.
#
# Código de saída — reflete SEMPRE a garantia, em qualquer modo:
#   0 = garantia MANTIDA nos dois cenários · 1 = garantia VIOLADA (em algum cenário) · 2 = ERRO DO HARNESS (sem veredito)
# O modo só muda o rótulo: em `reproduce`, violar é o ESPERADO (bug reproduzido), mas a saída continua 1 — reprodução nunca
# sai como verde. Em `verify`, só 0 aprova.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd)
MODE=""; REV=""
while [ $# -gt 0 ]; do case "$1" in
  --mode) MODE=${2:-}; shift 2 ;; --rev) REV=${2:-}; shift 2 ;;
  *) echo "ERRO DO HARNESS: argumento desconhecido: $1"; exit 2 ;; esac; done
case "$MODE" in verify|reproduce) ;; *) echo "ERRO DO HARNESS: use --mode verify|reproduce"; exit 2 ;; esac
PGBIN=${SEC01_PGBIN:-/usr/lib/postgresql/16/bin}; PORT=${SEC01_PORT:-5499}
herr() { echo "ERRO DO HARNESS: $*"; exit 2; }
[ -x "$PGBIN/pg_ctl" ] || herr "pg_ctl não encontrado em $PGBIN"
[ -f "$REPO/.env.test" ] || herr ".env.test ausente (segredo de teste do HMAC)"
TMP=$(mktemp -d /tmp/sec01-crash-XXXXXX) || herr "mktemp"; DATA="$TMP/pgdata"; mkdir "$DATA"; chown postgres "$DATA" "$TMP"
as_pg() { su postgres -c "$*"; }
CODE="$REPO"
cleanup() {
  as_pg "$PGBIN/pg_ctl -D $DATA stop -m fast" >/dev/null 2>&1 || true
  [ "$CODE" != "$REPO" ] && git -C "$REPO" worktree remove --force "$CODE" >/dev/null 2>&1
  rm -rf "$TMP"; git -C "$REPO" worktree prune >/dev/null 2>&1 || true
}
trap cleanup EXIT
if [ -n "$REV" ]; then
  CODE="$TMP/code"
  git -C "$REPO" worktree add --detach "$CODE" "$REV" >/dev/null 2>&1 || herr "revisão inválida: $REV"
  ln -s "$REPO/node_modules" "$CODE/node_modules"
  (cd "$CODE" && DATABASE_URL=postgresql://x@localhost/x_test "$REPO/node_modules/.bin/prisma" generate >/dev/null 2>&1) || herr "prisma generate no worktree descartável"
fi
LABEL=$(git -C "$CODE" describe --always --dirty 2>/dev/null) || herr "git describe"

as_pg "$PGBIN/initdb -D $DATA -A trust -U postgres" >/dev/null 2>&1 || herr "initdb"
printf "port = %s\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = '%s'\nfsync = on\nsynchronous_commit = on\nfull_page_writes = on\nwal_writer_delay = 10000ms\n" "$PORT" "$DATA" >> "$DATA/postgresql.conf"
start() { as_pg "$PGBIN/pg_ctl -D $DATA -l $DATA/server.log -w -t 60 start" >/dev/null 2>&1; }
start || herr "o cluster descartável não subiu"
ADMIN="postgresql://postgres@127.0.0.1:$PORT/postgres"; URL="postgresql://postgres@127.0.0.1:$PORT/sec01_crash_test"
psql "$ADMIN" -qc "CREATE DATABASE sec01_crash_test" >/dev/null 2>&1 || herr "CREATE DATABASE"
q() { psql "$URL" -Atc "$1" 2>/dev/null; }
EFFECTIVE=$(q "select string_agg(name||'='||setting, ' ' order by name) from pg_settings where name in ('fsync','synchronous_commit','full_page_writes','wal_writer_delay')")
[ "$EFFECTIVE" = "fsync=on full_page_writes=on synchronous_commit=on wal_writer_delay=10000" ] || herr "configuração efetiva inesperada: $EFFECTIVE"
(cd "$CODE" && DATABASE_URL="$URL" "$REPO/node_modules/.bin/prisma" migrate deploy >/dev/null 2>&1) || herr "migrations do código testado"

echo "== SEC-01 durabilidade · modo: $MODE · código testado: $LABEL · cluster descartável: $EFFECTIVE"
VERDICT=0
scenario() {   # $1 = modo do crash-check · $2 = SQL que devolve 'ok' quando a garantia se manteve · $3 = descrição
  local before out qid recovered row
  before=$(grep -c "" "$DATA/server.log" 2>/dev/null || echo 0)
  out=$(cd "$CODE" && set -a && . "$REPO/.env.test" && set +a && DATABASE_URL="$URL" SEC01_PGDATA="$DATA" SEC01_PGBIN="$PGBIN" \
    "$REPO/node_modules/.bin/tsx" --tsconfig "$CODE/tsconfig.json" "$HERE/crash-check.ts" "$1" 2>"$TMP/err.$1" | tail -1) \
    || herr "crash-check '$1' falhou: $(tail -1 "$TMP/err.$1" | cut -c1-160)"
  qid=$(printf '%s' "$out" | sed -nE 's/^\{"quoteId":"([0-9a-f-]{36})"\}$/\1/p')
  [ -n "$qid" ] || herr "crash-check '$1' não devolveu resultado (saída vazia ou inválida)"
  as_pg "$PGBIN/pg_ctl -D $DATA status" >/dev/null 2>&1 && herr "o servidor ainda está no ar: a queda não aconteceu"
  start || herr "recuperação falhou: o cluster não voltou depois da queda"
  recovered=$(tail -n +"$((before + 1))" "$DATA/server.log" | grep -cE "not properly shut down|automatic recovery in progress|redo starts at")
  [ "$recovered" -gt 0 ] || herr "o log não mostra recuperação pelo WAL (a queda não foi uma queda)"
  row=$(q "select count(*) from customer_access_codes where quote_id='$qid'")
  [ "$row" = "1" ] || herr "esperava 1 código para o orçamento de teste, achei '${row:-nada}'"
  local res; res=$(q "$2 from customer_access_codes where quote_id='$qid'")
  case "$res" in
    ok*) echo "   MANTIDA  · $3 · ${res#ok }" ;;
    falha*) echo "   VIOLADA  · $3 · ${res#falha }"; VERDICT=1 ;;
    *) herr "consulta de conferência sem resultado ('$res')" ;;
  esac
}
scenario consumo "select case when consumed_at is not null then 'ok consumed_at preenchido' else 'falha consumed_at NULO (código confirmado voltou a ser utilizável)' end" \
  "queda logo após CONFIRMAR o código: o consumo sobrevive"
scenario tentativas "select case when attempts = 3 and consumed_at is null then 'ok' else 'falha' end||' attempts='||attempts||' (esperado 3)'" \
  "queda logo após 3 tentativas ERRADAS: as tentativas sobrevivem"

if [ "$MODE" = "verify" ]; then
  [ $VERDICT -eq 0 ] && echo "RESULTADO (aprovação): garantia MANTIDA — passa" || echo "RESULTADO (aprovação): garantia VIOLADA — REPROVA"
else
  [ $VERDICT -eq 1 ] && echo "RESULTADO (reprodução): garantia VIOLADA, como esperado no código antigo — bug REPRODUZIDO (não é teste verde; saída 1)" \
    || echo "RESULTADO (reprodução): garantia mantida — bug NÃO reproduzido nesta revisão (saída 0)"
fi
exit $VERDICT
