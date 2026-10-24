#!/usr/bin/env bash
# Atualiza a loja para um commit, com backup do banco ANTES das migrations (IMPLANTACAO_SERVIDOR.md §9).
# Uso:  infinity-atualizar                                  → último commit da main
#       infinity-atualizar <commit>                         → um commit específico
#       infinity-atualizar --conferir [<commit>]            → SÓ confere (trava, banco certo); sai antes do backup e do checkout
#       infinity-atualizar --conferir-dump <arquivo.dump> <commit>
#                                                           → SÓ confere se o banco daquele dump pode rodar com o código do commit
#                                                             (§9, caminho 2: antes de restaurar e voltar o código)
# Rode dentro do `tmux` (queda do SSH no meio não derruba a atualização).
# Passos: trava (uma execução por vez, a mesma do infinity-segredo) → o banco é o do DATABASE_URL (uma linha, host `db`, sem `?`)
# → banco no ar (senão RECUSA) → confere migrations → backup (pg_dump + lista de migrations ao lado) → checkout → build →
# migrations → subida → /api/health.
# VOLTAR NÃO É SÓ CÓDIGO: se o banco tem migration que o commit-alvo não conhece, RECUSA e lista os `docs/rollback/*.down.sql`
# (o código antigo sobre o schema novo pode expor dado ou agir errado em estorno — notas dos próprios down.sql).
# Não há atalho sem backup: a 1ª instalação é feita à mão (§7). Teste: config/__tests__/deploy-atualizar.test.ts (docker falso).
set -Eeuo pipefail
BASE="${INFINITY_HOME:-/opt/infinity}"
APP="${APP_DIR:-$BASE/app}"
BK="$BASE/backups"
LOGD="$BASE/deploys.log"
ALERTAS="$BASE/alertas"                       # do usuário de operação (marca de deploy incompleto)
ALERTAS_ROOT="${INFINITY_ALERTAS_ROOT:-/etc/infinity}"   # dos scripts de root (faixas do Cloudflare)
INCOMPLETO="$ALERTAS/ALERTA-deploy-incompleto"
EM_PRODUCAO="$BASE/em-producao"
AQUI="$(cd "$(dirname "$0")" && pwd)"
# banco_do_app (lido do DATABASE_URL): ao lado deste script (repositório/testes) ou na cópia instalada
if [ -f "$AQUI/banco-do-app.sh" ]; then . "$AQUI/banco-do-app.sh"; else . "${INFINITY_BIN:-$BASE/bin}/banco-do-app.sh"; fi
cd "$APP"
# array, não função: falha de `docker compose` no topo do script dispara o trap ERR (numa função sem -E, não dispararia)
DC=(docker compose --env-file .env.production -f docker-compose.prod.yml)
# alertas: só arquivo comum, sem seguir link, sem travar num FIFO, sem caracteres de controle
for f in "$ALERTAS"/ALERTA-* "$ALERTAS_ROOT"/ALERTA-*; do
  if [ -f "$f" ] && [ ! -L "$f" ]; then
    echo "*** ALERTA: $(timeout 2 dd if="$f" iflag=nofollow,nonblock bs=600 count=1 2>/dev/null | tr -d '\000-\010\013-\037\177')"
  fi
done

# migrations que um commit conhece (nomes das pastas de prisma/migrations)
migrations_do_commit() { git ls-tree --name-only "$1" prisma/migrations/ | sed 's#^prisma/migrations/##' | grep -v '^migration_lock.toml$' || true; }
# lista as que o banco (ou o dump) tem e o commit não conhece; vazio = pode. As duas listas vêm para variáveis ANTES do comm:
# erro dentro de um <( ) seria engolido e viraria "nada falta"
faltam_no_commit() {
  local a b; a="$(sed '/^$/d' <<<"$1" | sort)"; b="$(migrations_do_commit "$2" | sort)"
  comm -23 <(printf '%s\n' "$a") <(printf '%s\n' "$b")
}
recusa_faltam() {  # $1 = lista que falta, $2 = commit
  echo "RECUSADO: o banco tem migrations que ${2:0:7} não conhece. Voltar só o código pode expor dados ou agir errado."
  echo "Voltar = código E banco, na ordem inversa, com revisão (§9 do roteiro). Scripts, do mais novo para o mais antigo:"
  sort -r <<<"$1" | while read -r m; do
    f="docs/rollback/$m.down.sql"; if [ -f "$f" ]; then echo "  $f"; else echo "  $m — SEM down.sql: não volte; corrija para a frente"; fi
  done
}

if [ "${1:-}" = "--conferir-dump" ]; then
  DUMP="${2:?uso: --conferir-dump <arquivo.dump> <commit>}"; ALVO="${3:?uso: --conferir-dump <arquivo.dump> <commit>}"
  case "$DUMP" in /*|[A-Za-z]:[\\/]*) ;; *) echo "use o caminho COMPLETO do dump (ex.: $BK/de-…dump) — nada conferido"; exit 2;; esac
  [ -s "$DUMP" ] || { echo "o dump $DUMP não existe ou está vazio — não restaure por este caminho"; exit 1; }
  [ -s "$DUMP.migrations" ] || { echo "falta $DUMP.migrations (a lista de migrations do dump) — sem ela, não restaure por este caminho"; exit 1; }
  git fetch -q origin
  NOVO="$(git rev-parse --verify "$ALVO^{commit}")"
  NO_DUMP="$(cat "$DUMP.migrations")"
  grep -qvE '^[0-9]{14}_[a-z0-9_]+$' <<<"$NO_DUMP" && { echo "lista de migrations do dump com linha estranha — não restaure por este caminho"; exit 1; }
  FALTAM="$(faltam_no_commit "$NO_DUMP" "$NOVO")"
  if [ -n "$FALTAM" ]; then recusa_faltam "$FALTAM" "$NOVO"; exit 3; fi
  echo "conferido: o banco deste dump roda com o código de ${NOVO:0:7} (nenhuma migration do dump é desconhecida). Nada mudou."
  exit 0
fi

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
  echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} FALHOU na etapa $ETAPA" >> "$LOGD" || true
  case "$ETAPA" in
    checagem|backup) echo "Nada mudou na loja.";;
    checkout) echo "O código pode ter ficado no commit anterior ou no novo (confira: git -C $APP log -1); a loja segue na imagem anterior. Veja o §9.";;
    build) echo "O código ficou em ${NOVO:0:7}, mas a loja segue na imagem anterior (nada subiu). Veja o §9 antes de tentar de novo.";;
    migrate) echo "Migrations do commit ${NOVO:0:7} podem ter sido aplicadas em parte; a loja segue na imagem anterior. NÃO volte o código sem o §9 (o banco pode já estar no schema novo).";;
    worker) echo "O SITE subiu com ${NOVO:0:7} e responde, mas o WORKER não rodou os jobs (pagamentos, estornos, e-mails e alertas ficam parados). Veja 'infinity-compose logs worker' e o §9; não deixe assim.";;
    prontidao) echo "O site e o worker subiram com ${NOVO:0:7}, mas a prontidão não conectou no banco pela imagem de ferramentas. Veja 'infinity-prontidao' e o §9.";;
    *) echo "A loja pode JÁ ter subido com ${NOVO:0:7} sem responder; o banco JÁ está no schema de ${NOVO:0:7}. Voltar exige o §9 (a trava recusa se o banco tiver migration nova).";;
  esac
}
trap 'falhou' ERR
trap 'echo; echo "interrompido"; falhou; exit 130' INT TERM HUP

git fetch -q origin
NOVO="$(git rev-parse --verify "$ALVO^{commit}")"
# de onde se sai: o último commit que SUBIU com sucesso (depois de uma falha, o HEAD pode ser o commit que falhou)
ATUAL="$(cat "$EM_PRODUCAO" 2>/dev/null || true)"
[[ "$ATUAL" =~ ^[0-9a-f]{40}$ ]] || ATUAL="$(git rev-parse HEAD)"
echo "em produção: ${ATUAL:0:7}  →  novo: ${NOVO:0:7}"
[ -n "$(git status --porcelain --untracked-files=no)" ] && { echo "há mudança local no código do servidor — nada mudou"; exit 1; }

# O banco que a trava lê e o pg_dump copia sai do PRÓPRIO DATABASE_URL do app (banco-do-app.sh): qualquer forma fora do
# esperado = RECUSA (nunca adivinhar). psql/pg_dump pelo socket local do contêiner (-h): nenhuma variável PG* escolhe o servidor.
banco_do_app || { echo "A trava e o backup poderiam ler um banco diferente do app. Siga o §9 (restauração) — nada mudou."; exit 1; }
PSQL=("${DC[@]}" exec -T db psql -h /var/run/postgresql -U "$PG_USER" -d "$PG_NOME" -tA)
SQL_MIG="select migration_name || case when finished_at is null then '|FALHOU' else '|OK' end from public._prisma_migrations where rolled_back_at is null order by 1;"

"${DC[@]}" ps --status running --quiet db | grep -q . || { echo "o banco não está no ar — sem backup, nada muda (suba o db: infinity-compose up -d db)"; exit 1; }
# estado das migrations no banco (um boolean concatenado vira 'true'/'false': o marcador é escrito por extenso no SQL)
MIG="$(printf '%s\n' "$SQL_MIG" | "${PSQL[@]}")"
[ -n "$MIG" ] || { echo "não consegui ler as migrations aplicadas — nada mudou"; exit 1; }
if grep -q '|FALHOU$' <<<"$MIG"; then
  echo "RECUSADO: há migration que FALHOU no banco (sem fim registrado):"; sed -n 's/|FALHOU$//p' <<<"$MIG" | sed 's/^/  /'
  echo "Resolva antes (prisma migrate resolve, com revisão) — nada mudou."; exit 3
fi
APLICADAS="$(sed -n 's/|OK$//p' <<<"$MIG")"
# toda linha tem de ter virado nome de migration: lista vazia ou formato inesperado = RECUSA (nunca "nada falta")
[ -n "$APLICADAS" ] && [ "$(wc -l <<<"$APLICADAS")" -eq "$(wc -l <<<"$MIG")" ] \
  || { echo "não entendi a lista de migrations do banco — nada mudou"; exit 1; }
FALTAM="$(faltam_no_commit "$APLICADAS" "$NOVO")"
if [ -n "$FALTAM" ]; then recusa_faltam "$FALTAM" "$NOVO"; exit 3; fi
if [ -n "$CONFERIR" ]; then echo "conferido: ${NOVO:0:7} pode ser implantado (a trava passou). Nada mudou."; exit 0; fi

ETAPA="backup"
mkdir -p "$BK"; chmod 700 "$BK"
# O NOME diz de onde se saiu; o que vale para voltar é a LISTA de migrations gravada ao lado (`.migrations`): depois de uma
# atualização que falhou na subida, o banco já pode estar no schema do commit novo. Antes de restaurar: --conferir-dump.
ARQ="$BK/de-${ATUAL:0:7}-para-${NOVO:0:7}-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$ARQ.parcial"' EXIT
(umask 077; "${DC[@]}" exec -T db pg_dump -h /var/run/postgresql -U "$PG_USER" -d "$PG_NOME" -Fc > "$ARQ.parcial")
[ -s "$ARQ.parcial" ] || { echo "backup vazio — nada mudou"; falhou; exit 1; }
# relê depois do dump: um `migrate` rodado à mão (fora da trava) no meio deixaria a lista diferente do que o dump tem
DEPOIS="$(printf '%s\n' "$SQL_MIG" | "${PSQL[@]}")"
[ "$DEPOIS" = "$MIG" ] || { rm -f "$ARQ.parcial"; echo "as migrations do banco MUDARAM durante o backup (alguém rodou migrate?) — nada mudou; tente de novo"; falhou; exit 1; }
(umask 077; printf '%s\n' "$APLICADAS" > "$ARQ.migrations")
mv "$ARQ.parcial" "$ARQ"
echo "backup do banco (migrations em $ARQ.migrations): $ARQ (apagado em 7 dias — dado pessoal; o backup de verdade é o R-04)"
find "$BK" \( -name '*.dump' -o -name '*.dump.parcial' -o -name '*.dump.migrations' \) -mmin +$((7*24*60)) -delete
ls -1t "$BK"/*.dump 2>/dev/null | tail -n +11 | while read -r velho; do rm -f "$velho" "$velho.migrations"; done

# a partir daqui o servidor fica "armado" até a subida dar certo: a marca vira ALERTA e trava o reinício do infinity-segredo
mkdir -p "$ALERTAS"
echo "$(date -Iseconds) atualização ${ATUAL:0:7} → ${NOVO:0:7} NÃO terminou (veja o deploys.log e o §9). Não reinicie a loja antes de resolver." > "$INCOMPLETO"
ETAPA="checkout"
git checkout -q --detach "$NOVO"
ETAPA="build"
"${DC[@]}" build
ETAPA="migrate"
"${DC[@]}" run --rm migrate
ETAPA="subida"
SUBIU_EM="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
"${DC[@]}" up -d --no-build app worker backup
ETAPA="health"
echo -n "esperando /api/health"
HEALTH=""
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then HEALTH=1; echo " OK"; break; fi
  sleep "${HEALTH_INTERVALO:-2}"; echo -n "."
done
[ -n "$HEALTH" ] || { echo " FALHOU (sem /api/health)"; trap - ERR; falhou; exit 1; }

# V-58: site saudável NÃO basta — o worker (pagamentos, estornos, e-mails, alertas) tem de rodar. Espera ao menos um `job.ok`
# depois da subida (o worker roda todos os jobs ao iniciar). Falha FECHADA (marca fica, log registra) se nenhum job.ok chegar ou
# se aparecer erro de INICIALIZAÇÃO (motor do Prisma, banco, `fatal`) — o caso R-141. Um `job.error` comum (ex.: provedor fora)
# não é falha da atualização: aparece como AVISO, e a loja segue (o job tenta de novo no próximo ciclo).
ETAPA="worker"
echo -n "esperando o worker (job.ok)"
WOK=""
for i in $(seq 1 "${WORKER_TENTATIVAS:-36}"); do
  WLOG="$("${DC[@]}" logs --no-log-prefix --since "$SUBIU_EM" worker 2>&1 || true)"
  if grep -qE 'PrismaClientInitializationError|Query Engine|"event":"fatal"' <<<"$WLOG"; then
    echo " FALHOU (erro de inicialização)"; grep -E 'PrismaClientInitializationError|Query Engine|"event":"fatal"' <<<"$WLOG" | head -3 | cut -c1-200
    trap - ERR; falhou; exit 1
  fi
  if grep -q '"event":"job.ok"' <<<"$WLOG"; then WOK=1; echo " OK ($(grep -c '"event":"job.ok"' <<<"$WLOG") job.ok)"; break; fi
  sleep "${WORKER_INTERVALO:-5}"; echo -n "."
done
[ -n "$WOK" ] || { echo " FALHOU (nenhum job.ok depois da subida)"; trap - ERR; falhou; exit 1; }
if grep -q '"event":"job.error"' <<<"$WLOG"; then
  echo "AVISO: o worker rodou, mas houve job.error (veja 'infinity-compose logs worker'):"
  grep '"event":"job.error"' <<<"$WLOG" | head -3 | cut -c1-200
fi

# a prontidão pela imagem de ferramentas tem de CONECTAR no banco (o resultado geral pode seguir BLOQUEADO pela configuração).
# Lida pelo `--json` (não pelo texto): o check DATABASE_CONNECTION tem de aparecer como READY e NENHUM DATABASE_CONNECTION pode vir
# BLOCKED (se a consulta falha depois, o catch acrescenta outro com o mesmo id). Sem a linha JSON = falha fechada.
ETAPA="prontidao"
PRONTA="$("${DC[@]}" run --rm -T migrate pnpm ops:readiness --json 2>&1 || true)"
JSONL="$(grep -E '^\{"status":' <<<"$PRONTA" | tail -1 || true)"
if [ -z "$JSONL" ] || ! grep -q '"id":"DATABASE_CONNECTION","status":"READY"' <<<"$JSONL" \
  || grep -qE '"id":"DATABASE_CONNECTION","status":"(BLOCKED|WARNING)"' <<<"$JSONL"; then
  echo "prontidão sem conexão confirmada com o banco:"; grep -E 'Conexão com o banco|Query Engine|falhou' <<<"$PRONTA" | head -3 | cut -c1-200
  trap - ERR; falhou; exit 1
fi
echo "prontidão: conecta no banco ($(grep -oE 'Resultado: .*' <<<"$PRONTA" | head -1))"

trap - ERR
{ echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} ok" >> "$LOGD" && echo "$NOVO" > "$EM_PRODUCAO" && rm -f "$INCOMPLETO"; } \
  || { echo "AVISO: a loja SUBIU com ${NOVO:0:7}, mas não consegui gravar o deploys.log/em-producao — escreva ${NOVO} em $EM_PRODUCAO e apague $INCOMPLETO"; exit 1; }
exit 0
