#!/usr/bin/env bash
# Instala os comandos curtos do servidor a partir desta pasta (rode de novo depois de mudar algum script). No servidor, os
# scripts ficam numa cópia fora do clone (`sudo install -d /opt/infinity/bin` e copiar scripts/deploy/*.sh para lá), para um
# `infinity-atualizar` para um commit antigo não trocar os próprios comandos de operação:
#   infinity-compose        docker compose da produção (ex.: infinity-compose ps / logs -f app)
#   infinity-atualizar      atualizar ou voltar a loja (atualizar.sh)
#   infinity-segredo        o dono põe um segredo com entrada escondida (definir-segredo.sh)
#   infinity-senha-porta    o dono escolhe a senha da porta do site — com sudo (definir-senha-porta.sh)
#   infinity-criar-admin    o dono cria o 1º administrador e vê a senha só na tela dele (criar-admin.sh)
#   infinity-prontidao      pnpm ops:readiness dentro do contêiner de ferramentas
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode com sudo"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"
install -m 755 "$DIR/atualizar.sh"          /usr/local/bin/infinity-atualizar
install -m 755 "$DIR/definir-segredo.sh"    /usr/local/bin/infinity-segredo
install -m 755 "$DIR/definir-senha-porta.sh" /usr/local/bin/infinity-senha-porta
install -m 755 "$DIR/criar-admin.sh"        /usr/local/bin/infinity-criar-admin
cat > /usr/local/bin/infinity-compose <<'EOF'
#!/usr/bin/env bash
cd /opt/infinity/app && exec docker compose --env-file .env.production -f docker-compose.prod.yml "$@"
EOF
cat > /usr/local/bin/infinity-prontidao <<'EOF'
#!/usr/bin/env bash
cd /opt/infinity/app && exec docker compose --env-file .env.production -f docker-compose.prod.yml run --rm -T \
  -e UPLOAD_DIR=/data/uploads -e PRIVATE_UPLOAD_DIR=/data/private migrate pnpm ops:readiness "$@"
EOF
chmod 755 /usr/local/bin/infinity-compose /usr/local/bin/infinity-prontidao

# dumps de antes do deploy têm DADO PESSOAL: apagados com 7 dias, todo dia (a exclusão/anonimização do titular não os alcança)
cat > /etc/cron.d/infinity-limpa-dumps <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
40 3 * * * root find /opt/infinity/backups -name 'antes-*.dump' -mtime +7 -delete
EOF
# alertas deixados pelos scripts (ex.: faixas do Cloudflare) aparecem para quem entra por SSH
cat > /etc/update-motd.d/90-infinity-alertas <<'EOF'
#!/bin/sh
for f in /etc/infinity/ALERTA-*; do [ -e "$f" ] && { echo; echo "*** ALERTA INFINITY: $(cat "$f")"; }; done
exit 0
EOF
chmod 755 /etc/update-motd.d/90-infinity-alertas
echo "comandos instalados"
