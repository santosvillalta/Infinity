#!/usr/bin/env bash
# Faixas do Cloudflare (R-01, G-SECURITY: origem sem acesso direto). Rode como root; idempotente. Também roda toda semana
# (cron instalado pelo 03-proxy.sh). Baixa a lista oficial e:
#  1. firewall: 80/443 abertos SÓ para essas faixas (quem chega direto no IP do servidor não conversa com o site);
#  2. nginx: `set_real_ip_from` só para elas — o IP do visitante vem do CF-Connecting-IP apenas quando a conexão é do Cloudflare.
# Lista vazia, curta ou com linha estranha = NÃO muda nada (lado seguro: mantém a lista anterior).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
ESTADO=/etc/infinity
install -d -m 755 "$ESTADO"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4 -o "$tmp/v4"
curl -fsS --max-time 20 https://www.cloudflare.com/ips-v6 -o "$tmp/v6"
sed -i 's/\r$//; /^$/d' "$tmp/v4" "$tmp/v6"
grep -qvE '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' "$tmp/v4" && { echo "lista v4 inesperada; nada mudou"; exit 1; }
grep -qvE '^[0-9a-f:]+/[0-9]{1,3}$' "$tmp/v6" && { echo "lista v6 inesperada; nada mudou"; exit 1; }
[ "$(wc -l < "$tmp/v4")" -ge 10 ] && [ "$(wc -l < "$tmp/v6")" -ge 5 ] || { echo "lista curta demais; nada mudou"; exit 1; }
# as listas vêm sem quebra de linha no fim: um `cat v4 v6` colaria a última faixa v4 na primeira v6
{ cat "$tmp/v4"; echo; cat "$tmp/v6"; echo; } | sed '/^$/d' | sort -u > "$tmp/novo"

anterior="$ESTADO/cloudflare-ips.txt"; touch "$anterior"
# primeiro ABRE as novas, depois fecha as que saíram (sem janela com o site inacessível)
while read -r net; do ufw allow proto tcp from "$net" to any port 80,443 comment 'cloudflare' >/dev/null; done < "$tmp/novo"
comm -23 <(sort -u "$anterior") "$tmp/novo" | while read -r net; do
  ufw --force delete allow proto tcp from "$net" to any port 80,443 >/dev/null || true
done
install -m 644 "$tmp/novo" "$anterior"

if [ -d /etc/nginx/snippets ]; then
  { echo "# gerado por cloudflare-ips.sh — não edite à mão"
    sed 's/^/set_real_ip_from /; s/$/;/' "$tmp/novo"
    echo "real_ip_header CF-Connecting-IP;"
    echo "real_ip_recursive off;"
  } > /etc/nginx/snippets/cloudflare-real-ip.conf
  if systemctl is-active --quiet nginx; then nginx -t -q && systemctl reload nginx; fi
fi
echo "faixas do Cloudflare aplicadas: $(wc -l < "$tmp/novo")"
