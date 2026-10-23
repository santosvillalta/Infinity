#!/usr/bin/env bash
# Instala os scripts de operação em /opt/infinity/bin (root, 755 — fora do clone: um `infinity-atualizar` para um commit antigo
# não troca os próprios comandos) e os comandos curtos em /usr/local/bin A PARTIR DE LÁ:
#   infinity-compose        docker compose da produção (ex.: infinity-compose ps / logs -f app)
#   infinity-atualizar      atualizar a loja (atualizar.sh — com a trava de volta)
#   infinity-segredo        o dono põe um segredo com entrada escondida (definir-segredo.sh)
#   infinity-senha-porta    o dono escolhe a senha da porta do site — com sudo (definir-senha-porta.sh)
#   infinity-criar-admin    o dono cria o 1º administrador e vê a senha só na tela dele (criar-admin.sh)
#   infinity-prontidao      pnpm ops:readiness dentro do contêiner de ferramentas
# Uso: sudo bash instalar-comandos.sh <commit>
#   <commit> é OBRIGATÓRIO: os scripts desta pasta têm de ser idênticos (sha256) aos de scripts/deploy/ naquele commit do clone
#   /opt/infinity/app (faça `git fetch` antes); diferente = nada é instalado. No fim, confere os instalados contra o commit.
# Roteiro: IMPLANTACAO_SERVIDOR.md §8 ("instalar os comandos").
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode com sudo"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO=/opt/infinity/app
BIN=/opt/infinity/bin
COMMIT="${1:?uso: $0 <commit do qual estes scripts vieram>}"
SHA="$(git -c safe.directory="$REPO" -C "$REPO" rev-parse --verify "$COMMIT^{commit}")"
SCRIPTS=(01-endurecer.sh 02-ssh-so-chave.sh 03-docker.sh 04-certificado-csr.sh 05-proxy.sh 06-env.sh cloudflare-ips.sh
  atualizar.sh definir-segredo.sh definir-senha-porta.sh criar-admin.sh instalar-comandos.sh)
do_commit() { git -c safe.directory="$REPO" -C "$REPO" show "$SHA:scripts/deploy/$1" | sha256sum | cut -d' ' -f1; }

for s in "${SCRIPTS[@]}"; do
  [ "$(sha256sum "$DIR/$s" | cut -d' ' -f1)" = "$(do_commit "$s")" ] \
    || { echo "$s desta pasta é DIFERENTE do de ${SHA:0:7} — nada foi instalado"; exit 1; }
done

install -d -m 755 -o root -g root "$BIN"
for s in "${SCRIPTS[@]}"; do install -m 755 -o root -g root "$DIR/$s" "$BIN/$s"; done
install -m 755 "$BIN/atualizar.sh"           /usr/local/bin/infinity-atualizar
install -m 755 "$BIN/definir-segredo.sh"     /usr/local/bin/infinity-segredo
install -m 755 "$BIN/definir-senha-porta.sh" /usr/local/bin/infinity-senha-porta
install -m 755 "$BIN/criar-admin.sh"         /usr/local/bin/infinity-criar-admin
install -m 755 "$BIN/cloudflare-ips.sh"      /usr/local/sbin/infinity-cloudflare-ips
cat > /usr/local/bin/infinity-compose <<'EOF'
#!/usr/bin/env bash
cd /opt/infinity/app && exec docker compose --env-file .env.production -f docker-compose.prod.yml "$@"
EOF
cat > /usr/local/bin/infinity-prontidao <<'EOF'
#!/usr/bin/env bash
for f in /etc/infinity/ALERTA-*; do [ -e "$f" ] && echo "*** ALERTA: $(cat "$f")"; done
cd /opt/infinity/app && exec docker compose --env-file .env.production -f docker-compose.prod.yml run --rm -T \
  -e UPLOAD_DIR=/data/uploads -e PRIVATE_UPLOAD_DIR=/data/private migrate pnpm ops:readiness "$@"
EOF
chmod 755 /usr/local/bin/infinity-compose /usr/local/bin/infinity-prontidao

# dumps de antes do deploy têm DADO PESSOAL: apagados com 7 dias, todo dia (a exclusão/anonimização do titular não os alcança)
cat > /etc/cron.d/infinity-limpa-dumps <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
40 3 * * * root find /opt/infinity/backups -name '*.dump' -mmin +10080 -delete
EOF
# alertas deixados pelos scripts (ex.: faixas do Cloudflare) aparecem no login interativo (e no atualizar/prontidão)
cat > /etc/update-motd.d/90-infinity-alertas <<'EOF'
#!/bin/sh
for f in /etc/infinity/ALERTA-*; do [ -e "$f" ] && { echo; echo "*** ALERTA INFINITY: $(cat "$f")"; }; done
exit 0
EOF
chmod 755 /etc/update-motd.d/90-infinity-alertas

# conferência final: o que está instalado é o do commit
for par in "atualizar.sh:/usr/local/bin/infinity-atualizar" "definir-segredo.sh:/usr/local/bin/infinity-segredo" \
  "definir-senha-porta.sh:/usr/local/bin/infinity-senha-porta" "criar-admin.sh:/usr/local/bin/infinity-criar-admin" \
  "cloudflare-ips.sh:/usr/local/sbin/infinity-cloudflare-ips"; do
  s="${par%%:*}"; d="${par#*:}"
  [ "$(sha256sum "$d" | cut -d' ' -f1)" = "$(do_commit "$s")" ] || { echo "CONFERÊNCIA FALHOU: $d ≠ $s de ${SHA:0:7}"; exit 1; }
done
echo "comandos instalados e conferidos (sha256) contra ${SHA:0:12}"
