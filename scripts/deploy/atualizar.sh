#!/usr/bin/env bash
# Atualiza a loja para um commit, com backup do banco ANTES das migrations (IMPLANTACAO_SERVIDOR.md §9).
# Uso:  infinity-atualizar             → último commit da main
#       infinity-atualizar <commit>    → um commit específico
# Passos: trava (uma execução por vez, a mesma do infinity-segredo) → banco no ar (senão RECUSA) → confere migrations →
# backup (pg_dump) → checkout → build → migrations → app/worker/backup → /api/health.
# VOLTAR NÃO É SÓ CÓDIGO: se o banco tem migration que o commit-alvo não conhece, RECUSA e lista os `docs/rollback/*.down.sql`
# (o código antigo sobre o schema novo pode expor dado ou agir errado em estorno — notas dos próprios down.sql).
# Não há atalho sem backup: a 1ª instalação é feita à mão (§7).
set -euo pipefail
APP="${APP_DIR:-/opt/infinity/app}"
BK=/opt/infinity/backups
LOGD=/opt/infinity/deploys.log
cd "$APP"
dc() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
for f in /etc/infinity/ALERTA-*; do [ -e "$f" ] && echo "*** ALERTA: $(cat "$f")"; done
ALVO="${1:-origin/main}"
case "$ALVO" in -*) echo "opção desconhecida: $ALVO — nada mudou"; exit 2;; esac

exec 9>/opt/infinity/.atualizar.lock
flock -n 9 || { echo "já há uma atualização (ou troca de segredo) rodando — nada mudou"; exit 1; }

git fetch -q origin
NOVO="$(git rev-parse --verify "$ALVO^{commit}")"
ATUAL="$(git rev-parse HEAD)"
echo "atual: ${ATUAL:0:7}  →  novo: ${NOVO:0:7}"
[ -n "$(git status --porcelain --untracked-files=no)" ] && { echo "há mudança local no código do servidor — nada mudou"; exit 1; }
ETAPA="checagem"
falhou() {
  echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} FALHOU na etapa $ETAPA" >> "$LOGD"
  case "$ETAPA" in
    checagem|backup) echo "Nada mudou na loja.";;
    build) echo "O código ficou em ${NOVO:0:7}, mas a loja segue na imagem anterior (nada subiu). Veja o §9 antes de tentar de novo.";;
    migrate) echo "Migrations do commit ${NOVO:0:7} podem ter sido aplicadas em parte; a loja segue na imagem anterior. NÃO volte o código sem o §9 (o banco pode já estar no schema novo).";;
    *) echo "A loja JÁ subiu com ${NOVO:0:7} e não respondeu. Voltar exige o §9 (a trava recusa se o banco tiver migration nova).";;
  esac
}
trap 'falhou' ERR

dc ps --status running --quiet db | grep -q . || { echo "o banco não está no ar — sem backup, nada muda (suba o db: infinity-compose up -d db)"; exit 1; }
# estado das migrations no banco: migration que FALHOU (sem fim) trava tudo; aplicada que o alvo não conhece = recusa
# (um boolean concatenado vira 'true'/'false', não 't'/'f': o marcador é escrito por extenso no SQL)
MIG="$(printf '%s\n' "select migration_name || case when finished_at is null then '|FALHOU' else '|OK' end from _prisma_migrations where rolled_back_at is null order by 1;" \
  | dc exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA')"
[ -n "$MIG" ] || { echo "não consegui ler as migrations aplicadas — nada mudou"; exit 1; }
if printf '%s\n' "$MIG" | grep -q '|FALHOU$'; then
  echo "RECUSADO: há migration que FALHOU no banco (sem fim registrado):"; printf '%s\n' "$MIG" | sed -n 's/|FALHOU$//p' | sed 's/^/  /'
  echo "Resolva antes (prisma migrate resolve, com revisão) — nada mudou."; exit 3
fi
APLICADAS="$(printf '%s\n' "$MIG" | sed -n 's/|OK$//p')"
# toda linha tem de ter virado nome de migration: lista vazia ou formato inesperado = RECUSA (nunca "nada falta")
[ -n "$APLICADAS" ] && [ "$(printf '%s\n' "$APLICADAS" | wc -l)" -eq "$(printf '%s\n' "$MIG" | wc -l)" ] \
  || { echo "não entendi a lista de migrations do banco — nada mudou"; exit 1; }
NO_ALVO="$(git ls-tree --name-only "$NOVO" prisma/migrations/ | sed 's#^prisma/migrations/##')"
FALTAM="$(comm -23 <(printf '%s\n' "$APLICADAS" | sed '/^$/d' | sort) <(printf '%s\n' "$NO_ALVO" | sort))"
if [ -n "$FALTAM" ]; then
  echo "RECUSADO: o banco tem migrations que ${NOVO:0:7} não conhece. Voltar só o código pode expor dados ou agir errado."
  echo "Voltar = código E banco, na ordem inversa, com revisão (§9 do roteiro). Scripts, do mais novo para o mais antigo:"
  printf '%s\n' "$FALTAM" | sort -r | while read -r m; do
    f="docs/rollback/$m.down.sql"; [ -f "$f" ] && echo "  $f" || echo "  $m — SEM down.sql: não volte; corrija para a frente"
  done
  exit 3
fi

ETAPA="backup"
install -d -m 700 "$BK"
# o dump guarda o banco do commit ATUAL (de onde se sai); escrito como .parcial e só renomeado se o pg_dump terminar
ARQ="$BK/de-${ATUAL:0:7}-para-${NOVO:0:7}-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$ARQ.parcial"' EXIT
(umask 077; dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$ARQ.parcial")
[ -s "$ARQ.parcial" ] || { echo "backup vazio — nada mudou"; exit 1; }
mv "$ARQ.parcial" "$ARQ"
echo "backup do banco do commit ${ATUAL:0:7}: $ARQ (apagado em 7 dias — dado pessoal; o backup de verdade é o R-04)"
find "$BK" -name '*.dump' -mmin +$((7*24*60)) -delete
ls -1t "$BK"/*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f

ETAPA="build"
git checkout -q --detach "$NOVO"
dc build
ETAPA="migrate"
dc run --rm migrate
ETAPA="subida"
dc up -d --no-build app worker backup
ETAPA="health"
echo -n "esperando /api/health"
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo " OK"; trap - ERR
    echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} ok" >> "$LOGD"
    exit 0
  fi
  sleep 2; echo -n "."
done
echo " FALHOU (sem /api/health)"
trap - ERR; falhou
exit 1
