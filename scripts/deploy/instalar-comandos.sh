#!/usr/bin/env bash
# Instala os scripts de operação em /opt/infinity/bin (root, 755 — fora do clone: um `infinity-atualizar` para um commit antigo
# não troca os próprios comandos) e os comandos curtos em /usr/local/bin A PARTIR DE LÁ:
#   infinity-compose        docker compose da produção (ex.: infinity-compose ps / logs -f app)
#   infinity-atualizar      atualizar a loja (atualizar.sh — com a trava de volta; `--conferir` só confere)
#   infinity-segredo        o dono põe um segredo com entrada escondida (definir-segredo.sh)
#   infinity-senha-porta    o dono escolhe a senha da porta do site — com sudo (definir-senha-porta.sh)
#   infinity-criar-admin    o dono cria o 1º administrador e vê a senha só na tela dele (criar-admin.sh)
#   infinity-pagamento      o dono liga a homologação ou a produção, ou desliga o pagamento online (pagamento.sh; palavra de confirmação)
#   infinity-prontidao      pnpm ops:readiness dentro do contêiner de ferramentas
# Uso: sudo bash instalar-comandos.sh <commit> [--antes-do-merge]
#   <commit> é OBRIGATÓRIO: os scripts desta pasta têm de ser idênticos (sha256) aos de scripts/deploy/ naquele commit do clone
#   /opt/infinity/app (faça `git fetch` antes). O commit tem de estar na origin/main (`--antes-do-merge` aceita outro, para
#   ensaiar um PR — com aviso) e NUNCA pode ser anterior ao já instalado (reinstalar uma trava velha). No fim, confere as cópias
#   em /opt/infinity/bin e os comandos instalados contra o commit.
# Roteiro: IMPLANTACAO_SERVIDOR.md §8 ("instalar os comandos").
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode com sudo"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO=/opt/infinity/app
BIN=/opt/infinity/bin
G=(git -c safe.directory="$REPO" -C "$REPO")
COMMIT="${1:?uso: $0 <commit do qual estes scripts vieram> [--antes-do-merge]}"
SHA="$("${G[@]}" rev-parse --verify "$COMMIT^{commit}")"
# merge-base --is-ancestor: 0 = é ancestral, 1 = não é, outro código = ERRO (nunca tratado como "não é")
ancestral() { local rc=0; "${G[@]}" merge-base --is-ancestor "$1" "$2" || rc=$?
  [ "$rc" -le 1 ] || { echo "erro do git ao comparar ${1:0:7} e ${2:0:7} (código $rc) — nada foi instalado"; exit 1; }; return "$rc"; }
if ! ancestral "$SHA" origin/main; then
  [ "${2:-}" = "--antes-do-merge" ] || { echo "${SHA:0:7} não está na origin/main — nada foi instalado (ensaio de PR: --antes-do-merge)"; exit 1; }
  echo "AVISO: instalando ${SHA:0:7}, que NÃO está na main (ensaio de PR). Reinstale da main depois do merge."
fi
if [ -s "$BIN/.commit" ]; then
  ANTERIOR="$(cat "$BIN/.commit")"
  # o commit instalado tem de existir no clone (senão não dá para saber se o novo é mais velho): falha FECHADA
  "${G[@]}" cat-file -e "$ANTERIOR^{commit}" 2>/dev/null \
    || { echo "o commit instalado (${ANTERIOR:0:7}) não existe no clone — faça git fetch (inclusive do branch do PR, se foi um ensaio); nada foi instalado"; exit 1; }
  if [ "$ANTERIOR" != "$SHA" ] && ancestral "$SHA" "$ANTERIOR"; then
    echo "${SHA:0:7} é ANTERIOR ao instalado (${ANTERIOR:0:7}) — reinstalar comandos velhos traria travas velhas; nada foi instalado"; exit 1
  fi
fi
SCRIPTS=(01-endurecer.sh 02-ssh-so-chave.sh 03-docker.sh 04-certificado-csr.sh 05-proxy.sh 06-env.sh cloudflare-ips.sh
  atualizar.sh banco-do-app.sh definir-segredo.sh definir-senha-porta.sh criar-admin.sh pagamento.sh instalar-comandos.sh
  nginx-fase.sh aop-certificado.sh)
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
# conteúdo de cada script NO COMMIT (falha do git show = para tudo, nunca "hash vazio")
for s in "${SCRIPTS[@]}"; do "${G[@]}" show "$SHA:scripts/deploy/$s" > "$TMP/$s"; done
do_commit() { sha256sum "$TMP/$1" | cut -d' ' -f1; }
igual() { [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$(do_commit "$2")" ]; }

for s in "${SCRIPTS[@]}"; do igual "$DIR/$s" "$s" || { echo "$s desta pasta é DIFERENTE do de ${SHA:0:7} — nada foi instalado"; exit 1; }; done

install -d -m 755 -o root -g root "$BIN"
for s in "${SCRIPTS[@]}"; do install -m 755 -o root -g root "$TMP/$s" "$BIN/$s"; done
install -m 755 "$BIN/atualizar.sh"           /usr/local/bin/infinity-atualizar
install -m 755 "$BIN/definir-segredo.sh"     /usr/local/bin/infinity-segredo
install -m 755 "$BIN/definir-senha-porta.sh" /usr/local/bin/infinity-senha-porta
install -m 755 "$BIN/criar-admin.sh"         /usr/local/bin/infinity-criar-admin
install -m 755 "$BIN/pagamento.sh"           /usr/local/bin/infinity-pagamento
install -m 755 "$BIN/cloudflare-ips.sh"      /usr/local/sbin/infinity-cloudflare-ips
cat > /usr/local/bin/infinity-compose <<'EOF'
#!/usr/bin/env bash
cd /opt/infinity/app && exec docker compose --env-file .env.production -f docker-compose.prod.yml "$@"
EOF
cat > /usr/local/bin/infinity-prontidao <<'EOF'
#!/usr/bin/env bash
for f in /opt/infinity/alertas/ALERTA-* /etc/infinity/ALERTA-*; do
  if [ -f "$f" ] && [ ! -L "$f" ]; then echo "*** ALERTA: $(timeout 2 dd if="$f" iflag=nofollow,nonblock bs=600 count=1 2>/dev/null | tr -d '\000-\010\013-\037\177')"; fi
done
cd /opt/infinity/app && exec docker compose --env-file .env.production -f docker-compose.prod.yml run --rm -T \
  -e UPLOAD_DIR=/data/uploads -e PRIVATE_UPLOAD_DIR=/data/private migrate pnpm ops:readiness "$@"
EOF
chmod 755 /usr/local/bin/infinity-compose /usr/local/bin/infinity-prontidao
# alertas: /opt/infinity/alertas é do usuário de operação (a marca de deploy incompleto); os de root ficam em /etc/infinity.
# Root só LÊ a pasta do usuário, e só arquivo comum (nunca link/FIFO), sem caracteres de controle.
install -d -m 755 -o infinity -g infinity /opt/infinity/alertas
install -d -m 755 -o root -g root /etc/infinity

# dumps de antes do deploy têm DADO PESSOAL: apagados com 7 dias, todo dia — inclusive o .parcial de um pg_dump interrompido
cat > /etc/cron.d/infinity-limpa-dumps <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
40 3 * * * root find /opt/infinity/backups -type f \( -name '*.dump' -o -name '*.dump.parcial' -o -name '*.dump.migrations' \) -mmin +10080 -delete
EOF
# alertas aparecem no login interativo (e na saída do atualizar e da prontidão: `ssh … comando` não mostra o motd)
cat > /etc/update-motd.d/90-infinity-alertas <<'EOF'
#!/bin/sh
for f in /opt/infinity/alertas/ALERTA-* /etc/infinity/ALERTA-*; do
  if [ -f "$f" ] && [ ! -L "$f" ]; then echo; echo "*** ALERTA INFINITY: $(timeout 2 dd if="$f" iflag=nofollow,nonblock bs=600 count=1 2>/dev/null | tr -d '\000-\010\013-\037\177')"; fi
done
exit 0
EOF
chmod 755 /etc/update-motd.d/90-infinity-alertas

# conferência final: as cópias em /opt/infinity/bin e os comandos instalados são os do commit
for s in "${SCRIPTS[@]}"; do igual "$BIN/$s" "$s" || { echo "CONFERÊNCIA FALHOU: $BIN/$s ≠ ${SHA:0:7}"; exit 1; }; done
for par in "atualizar.sh:/usr/local/bin/infinity-atualizar" "definir-segredo.sh:/usr/local/bin/infinity-segredo" \
  "definir-senha-porta.sh:/usr/local/bin/infinity-senha-porta" "criar-admin.sh:/usr/local/bin/infinity-criar-admin" \
  "pagamento.sh:/usr/local/bin/infinity-pagamento" "cloudflare-ips.sh:/usr/local/sbin/infinity-cloudflare-ips"; do
  s="${par%%:*}"; d="${par#*:}"
  igual "$d" "$s" || { echo "CONFERÊNCIA FALHOU: $d ≠ $s de ${SHA:0:7}"; exit 1; }
done
echo "$SHA" > "$BIN/.commit"
echo "comandos instalados e conferidos (sha256) contra ${SHA:0:12}"
