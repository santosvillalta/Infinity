#!/usr/bin/env bash
# Atualiza a loja para um commit, com backup do banco ANTES das migrations (IMPLANTACAO_SERVIDOR.md §9).
# Uso:  infinity-atualizar                       → último commit da main
#       infinity-atualizar <commit>              → um commit específico
#       infinity-atualizar --conferir [<commit>] → SÓ confere (trava de volta, banco certo); sai antes do backup e do checkout
# Passos: trava (uma execução por vez, a mesma do infinity-segredo) → o banco do app é o do contêiner `db` (senão RECUSA) →
# banco no ar (senão RECUSA) → confere migrations → backup (pg_dump) → checkout → build → migrations → subida → /api/health.
# VOLTAR NÃO É SÓ CÓDIGO: se o banco tem migration que o commit-alvo não conhece, RECUSA e lista os `docs/rollback/*.down.sql`
# (o código antigo sobre o schema novo pode expor dado ou agir errado em estorno — notas dos próprios down.sql).
# Não há atalho sem backup: a 1ª instalação é feita à mão (§7). Teste: config/__tests__/deploy-atualizar.test.ts (docker falso).
set -Eeuo pipefail
BASE="${INFINITY_HOME:-/opt/infinity}"
APP="${APP_DIR:-$BASE/app}"
BK="$BASE/backups"
LOGD="$BASE/deploys.log"
ALERTAS="$BASE/alertas"
INCOMPLETO="$ALERTAS/ALERTA-deploy-incompleto"
EM_PRODUCAO="$BASE/em-producao"
cd "$APP"
# array, não função: falha de `docker compose` no topo do script dispara o trap ERR (numa função sem -E, não dispararia)
DC=(docker compose --env-file .env.production -f docker-compose.prod.yml)
for f in "$ALERTAS"/ALERTA-*; do if [ -e "$f" ]; then echo "*** ALERTA: $(cat "$f")"; fi; done

CONFERIR=""
[ "${1:-}" = "--conferir" ] && { CONFERIR=1; shift; }
ALVO="${1:-origin/main}"
case "$ALVO" in -*) echo "opção desconhecida: $ALVO — nada mudou"; exit 2;; esac

LOCK="$BASE/.atualizar.lock"
{ [ -e "$LOCK" ] && [ -w "$LOCK" ]; } || { [ ! -e "$LOCK" ] && [ -w "$BASE" ]; } || { echo "sem permissão na trava $LOCK — nada mudou"; exit 1; }
exec 9>>"$LOCK"
flock -n 9 || { echo "já há uma atualização (ou troca de segredo) rodando — nada mudou"; exit 1; }

ETAPA="checagem"; ATUAL=""; NOVO=""; REGISTRADO=""
falhou() {
  # com -E o trap também roda dentro de $(...): só o processo principal registra (uma linha só)
  [ "$BASHPID" = "$$" ] || return 0
  [ -n "$REGISTRADO" ] && return 0; REGISTRADO=1
  echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} FALHOU na etapa $ETAPA" >> "$LOGD"
  case "$ETAPA" in
    checagem|backup) echo "Nada mudou na loja.";;
    build) echo "O código ficou em ${NOVO:0:7}, mas a loja segue na imagem anterior (nada subiu). Veja o §9 antes de tentar de novo.";;
    migrate) echo "Migrations do commit ${NOVO:0:7} podem ter sido aplicadas em parte; a loja segue na imagem anterior. NÃO volte o código sem o §9 (o banco pode já estar no schema novo).";;
    *) echo "A loja pode JÁ ter subido com ${NOVO:0:7} sem responder. Voltar exige o §9 (a trava recusa se o banco tiver migration nova).";;
  esac
}
trap 'falhou' ERR
trap 'echo; echo "interrompido"; falhou; exit 130' INT TERM HUP

git fetch -q origin
NOVO="$(git rev-parse --verify "$ALVO^{commit}")"
# de onde se sai: o último commit que SUBIU com sucesso (depois de uma falha, o HEAD pode ser o commit que falhou)
ATUAL="$(cat "$EM_PRODUCAO" 2>/dev/null || git rev-parse HEAD)"
echo "em produção: ${ATUAL:0:7}  →  novo: ${NOVO:0:7}"
[ -n "$(git status --porcelain --untracked-files=no)" ] && { echo "há mudança local no código do servidor — nada mudou"; exit 1; }

# o banco que a trava lê e o pg_dump copia TEM de ser o do app (DATABASE_URL); depois de um restore em "banco novo" (§9,
# caminho 2) eles se separam — então recusa até o roteiro ser seguido de novo
val() { sed -n "s/^$1='\(.*\)'\$/\1/p" .env.production | tail -1; }
PGDB="$(val POSTGRES_DB)"; URL="$(val DATABASE_URL)"
URL_HOST="$(printf '%s' "$URL" | sed -n 's#^postgres\(ql\)\{0,1\}://[^@/]*@\([^:/?]*\).*#\2#p')"
URL_DB="$(printf '%s' "$URL" | sed -n 's#^postgres\(ql\)\{0,1\}://[^/]*/\([^?]*\).*#\2#p')"
if [ -z "$PGDB" ] || [ "$URL_HOST" != "db" ] || [ "$URL_DB" != "$PGDB" ]; then
  echo "RECUSADO: o app (DATABASE_URL) não usa o banco '${PGDB:-?}' do contêiner db (host '${URL_HOST:-?}', banco '${URL_DB:-?}')."
  echo "A trava e o backup leriam o banco errado. Siga o §9 (restauração) antes de atualizar — nada mudou."; exit 1
fi

"${DC[@]}" ps --status running --quiet db | grep -q . || { echo "o banco não está no ar — sem backup, nada muda (suba o db: infinity-compose up -d db)"; exit 1; }
# estado das migrations no banco (um boolean concatenado vira 'true'/'false': o marcador é escrito por extenso no SQL)
MIG="$(printf '%s\n' "select migration_name || case when finished_at is null then '|FALHOU' else '|OK' end from _prisma_migrations where rolled_back_at is null order by 1;" \
  | "${DC[@]}" exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA')"
[ -n "$MIG" ] || { echo "não consegui ler as migrations aplicadas — nada mudou"; exit 1; }
if grep -q '|FALHOU$' <<<"$MIG"; then
  echo "RECUSADO: há migration que FALHOU no banco (sem fim registrado):"; sed -n 's/|FALHOU$//p' <<<"$MIG" | sed 's/^/  /'
  echo "Resolva antes (prisma migrate resolve, com revisão) — nada mudou."; exit 3
fi
APLICADAS="$(sed -n 's/|OK$//p' <<<"$MIG")"
# toda linha tem de ter virado nome de migration: lista vazia ou formato inesperado = RECUSA (nunca "nada falta")
[ -n "$APLICADAS" ] && [ "$(wc -l <<<"$APLICADAS")" -eq "$(wc -l <<<"$MIG")" ] \
  || { echo "não entendi a lista de migrations do banco — nada mudou"; exit 1; }
NO_ALVO="$(git ls-tree --name-only "$NOVO" prisma/migrations/ | sed 's#^prisma/migrations/##')"
FALTAM="$(comm -23 <(sed '/^$/d' <<<"$APLICADAS" | sort) <(sort <<<"$NO_ALVO"))"
if [ -n "$FALTAM" ]; then
  echo "RECUSADO: o banco tem migrations que ${NOVO:0:7} não conhece. Voltar só o código pode expor dados ou agir errado."
  echo "Voltar = código E banco, na ordem inversa, com revisão (§9 do roteiro). Scripts, do mais novo para o mais antigo:"
  sort -r <<<"$FALTAM" | while read -r m; do
    f="docs/rollback/$m.down.sql"; [ -f "$f" ] && echo "  $f" || echo "  $m — SEM down.sql: não volte; corrija para a frente"
  done
  exit 3
fi
if [ -n "$CONFERIR" ]; then echo "conferido: ${NOVO:0:7} pode ser implantado (a trava passou). Nada mudou."; exit 0; fi

ETAPA="backup"
mkdir -p "$BK"; chmod 700 "$BK"
# o dump guarda o banco do commit em produção (de onde se sai); escrito como .parcial e só renomeado se o pg_dump terminar
ARQ="$BK/de-${ATUAL:0:7}-para-${NOVO:0:7}-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$ARQ.parcial"' EXIT
(umask 077; "${DC[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$ARQ.parcial")
[ -s "$ARQ.parcial" ] || { echo "backup vazio — nada mudou"; falhou; exit 1; }
mv "$ARQ.parcial" "$ARQ"
echo "backup do banco do commit ${ATUAL:0:7}: $ARQ (apagado em 7 dias — dado pessoal; o backup de verdade é o R-04)"
find "$BK" \( -name '*.dump' -o -name '*.dump.parcial' \) -mmin +$((7*24*60)) -delete
ls -1t "$BK"/*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f

# a partir daqui o servidor fica "armado" até a subida dar certo: a marca vira ALERTA e trava o reinício do infinity-segredo
mkdir -p "$ALERTAS"
echo "$(date -Iseconds) atualização ${ATUAL:0:7} → ${NOVO:0:7} NÃO terminou (código no commit novo; veja o deploys.log e o §9). Não reinicie a loja antes de resolver." > "$INCOMPLETO"
ETAPA="build"
git checkout -q --detach "$NOVO"
"${DC[@]}" build
ETAPA="migrate"
"${DC[@]}" run --rm migrate
ETAPA="subida"
"${DC[@]}" up -d --no-build app worker backup
ETAPA="health"
echo -n "esperando /api/health"
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo " OK"; trap - ERR
    echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} ok" >> "$LOGD"
    echo "$NOVO" > "$EM_PRODUCAO"; rm -f "$INCOMPLETO"
    exit 0
  fi
  sleep "${HEALTH_INTERVALO:-2}"; echo -n "."
done
echo " FALHOU (sem /api/health)"
trap - ERR; falhou
exit 1
