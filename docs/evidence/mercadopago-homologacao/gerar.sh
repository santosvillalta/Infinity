#!/usr/bin/env bash
# Prova do nginx (docs/evidence/mercadopago-homologacao/nginx-teste.log): roda fora do servidor, num contêiner descartável.
# Gera, a partir do PRÓPRIO 05-proxy.sh, os arquivos do nginx (site, base, cabeçalhos) numa pasta, para um nginx descartável.
# Uso: bash gerar.sh <05-proxy.sh> <pasta de saída>
set -euo pipefail
SRC="$1"; OUT="$2"; DOMINIO=exemplo.test; C=/etc/ssl/infinity
mkdir -p "$OUT/conf.d" "$OUT/snippets"
# corpo de cada heredoc "cat > ARQ <<MARCA ... MARCA"
corpo() { awk -v alvo="$1" '
  index($0, "cat > " alvo " <<")==1 { m=$0; sub(/.*<</, "", m); gsub(/'"'"'/, "", m); dentro=1; next }
  dentro && $0==m { exit }
  dentro { print }' "$SRC"; }
corpo /etc/nginx/conf.d/00-infinity-base.conf > "$OUT/conf.d/00-infinity-base.conf"
echo "server_tokens off;" >> "$OUT/conf.d/00-infinity-base.conf"
corpo /etc/nginx/snippets/infinity-proxy-headers.conf > "$OUT/snippets/infinity-proxy-headers.conf"
# o site usa heredoc SEM aspas (expande $DOMINIO e $C; \$ vira $) — expande do mesmo jeito
SITE="$(corpo /etc/nginx/sites-available/infinity)"
eval "cat > \"$OUT/conf.d/site.conf\" <<FIM_SITE
$SITE
FIM_SITE"
# faixas do Cloudflare: na prova o cliente é o próprio contêiner (sem real_ip)
: > "$OUT/snippets/cloudflare-real-ip.conf"
# senha de porta VAZIA = toda senha recusada (como no servidor antes do dono escolher)
: > "$OUT/infinity-porta.htpasswd"
