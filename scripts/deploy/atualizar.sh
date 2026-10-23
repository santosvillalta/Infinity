#!/usr/bin/env bash
# Atualiza a loja para um commit, com backup do banco ANTES das migrations (IMPLANTACAO_SERVIDOR.md §9).
# Uso:  infinity-atualizar                 → último commit da main
#       infinity-atualizar <commit>        → um commit específico
#       infinity-atualizar --sem-backup …  → SÓ na 1ª instalação (banco ainda não existe)
# Passos: trava (uma execução por vez) → backup do banco (pg_dump; sem banco no ar = RECUSA) → confere migrations →
# checkout → build → migrations → app/worker/backup → /api/health.
# VOLTAR NÃO É SÓ CÓDIGO: se o banco tem migration que o commit-alvo não conhece, RECUSA e lista os `docs/rollback/*.down.sql`
# (o código antigo sobre o schema novo pode expor dado ou agir errado em estorno — notas dos próprios down.sql).
set -euo pipefail
APP="${APP_DIR:-/opt/infinity/app}"
BK=/opt/infinity/backups
LOGD=/opt/infinity/deploys.log
cd "$APP"
dc() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
SEM_BACKUP=""
[ "${1:-}" = "--sem-backup" ] && { SEM_BACKUP=1; shift; }
ALVO="${1:-origin/main}"

exec 9>/opt/infinity/.atualizar.lock
flock -n 9 || { echo "já há uma atualização rodando — nada mudou"; exit 1; }

git fetch -q origin
NOVO="$(git rev-parse --verify "$ALVO^{commit}")"
ATUAL="$(git rev-parse HEAD)"
echo "atual: ${ATUAL:0:7}  →  novo: ${NOVO:0:7}"
[ -n "$(git status --porcelain --untracked-files=no)" ] && { echo "há mudança local no código do servidor — nada mudou"; exit 1; }
CHECKOUT_FEITO=""
falhou() {
  echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} FALHOU" >> "$LOGD"
  [ -n "$CHECKOUT_FEITO" ] && echo "O código ficou em ${NOVO:0:7}; os contêineres seguem na imagem anterior até o próximo 'up'. Veja o §9 do roteiro antes de voltar."
}
trap 'falhou' ERR

if [ -n "$SEM_BACKUP" ]; then
  dc ps --quiet db | grep -q . && { echo "--sem-backup é só para a 1ª instalação; o banco já existe — nada mudou"; exit 1; }
else
  dc ps --status running --quiet db | grep -q . || { echo "o banco não está no ar — sem backup, nada muda (suba o db: infinity-compose up -d db)"; exit 1; }

  # migrations aplicadas no banco que o commit-alvo NÃO tem = voltar só o código seria inseguro → recusa
  APLICADAS="$(printf '%s\n' "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1;" \
    | dc exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA')"
  [ -n "$APLICADAS" ] || { echo "não consegui ler as migrations aplicadas — nada mudou"; exit 1; }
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

  install -d -m 700 "$BK"
  ARQ="$BK/antes-${NOVO:0:7}-$(date +%Y%m%d-%H%M%S).dump"
  (umask 077; dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$ARQ")
  [ -s "$ARQ" ] || { echo "backup vazio — nada mudou"; rm -f "$ARQ"; exit 1; }
  echo "backup do banco: $ARQ (apagado em 7 dias — dado pessoal; o backup de verdade é o R-04)"
  find "$BK" -name 'antes-*.dump' -mtime +7 -delete
  ls -1t "$BK"/antes-*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f
fi

git checkout -q --detach "$NOVO"; CHECKOUT_FEITO=1
dc build
dc run --rm migrate
dc up -d --no-build app worker backup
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
falhou; trap - ERR
exit 1
