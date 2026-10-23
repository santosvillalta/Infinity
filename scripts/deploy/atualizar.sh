#!/usr/bin/env bash
# Atualiza (ou volta) a loja para um commit, com backup do banco ANTES das migrations.
# Uso:  infinity-atualizar            → último commit da main
#       infinity-atualizar <sha>      → um commit específico (é assim que se VOLTA: passe o commit anterior, ver deploys.log)
# Passos: backup local do banco (pg_dump) → checkout → build → migrations → app/worker/backup → /api/health.
# NUNCA desfaz migration sozinho: migrations são só aditivas; voltar o banco é restaurar o dump (IMPLANTACAO_SERVIDOR.md §9).
set -euo pipefail
APP="${APP_DIR:-/opt/infinity/app}"
BK=/opt/infinity/backups
cd "$APP"
dc() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
ALVO="${1:-origin/main}"

git fetch -q origin
NOVO="$(git rev-parse --verify "$ALVO^{commit}")"
ATUAL="$(git rev-parse HEAD)"
echo "atual: ${ATUAL:0:7}  →  novo: ${NOVO:0:7}"
[ -n "$(git status --porcelain --untracked-files=no)" ] && { echo "há mudança local no código do servidor — nada mudou"; exit 1; }

install -d -m 700 "$BK"
if dc ps --status running db --quiet | grep -q .; then
  ARQ="$BK/antes-${NOVO:0:7}-$(date +%Y%m%d-%H%M%S).dump"
  (umask 077; dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$ARQ")
  [ -s "$ARQ" ] || { echo "backup vazio — nada mudou"; rm -f "$ARQ"; exit 1; }
  echo "backup do banco: $ARQ"
  ls -1t "$BK"/antes-*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f   # guarda os 10 mais recentes
fi

git checkout -q --detach "$NOVO"
dc build
dc run --rm migrate
dc up -d --no-build app worker backup
echo -n "esperando /api/health"
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo " OK"
    echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} ok" >> /opt/infinity/deploys.log
    exit 0
  fi
  sleep 2; echo -n "."
done
echo " FALHOU"
echo "$(date -Iseconds) ${ATUAL:0:12} -> ${NOVO:0:12} FALHOU" >> /opt/infinity/deploys.log
echo "Para voltar o código: infinity-atualizar ${ATUAL:0:12}   (o banco só volta restaurando o dump acima — §9 do roteiro)"
exit 1
