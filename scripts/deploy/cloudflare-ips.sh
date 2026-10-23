#!/usr/bin/env bash
# Faixas do Cloudflare (R-01, G-SECURITY: origem só pelo Cloudflare). Rode como root; idempotente. Também roda toda segunda
# (cron instalado pelo 05-proxy.sh). Baixa a lista oficial e:
#  1. firewall: 80/443 abertos SÓ para essas faixas (quem chega direto no IP do servidor não conversa com o site);
#  2. nginx: `set_real_ip_from` só para elas — o IP do visitante vem do CF-Connecting-IP apenas quando a conexão é do Cloudflare.
# Lista vazia, curta ou com linha estranha = NÃO muda nada (lado seguro: mantém a lista anterior).
# Falha = marca em /etc/infinity/ALERTA-cloudflare-ips (pasta de ROOT — este script roda como root e não escreve em pasta de
# outro usuário; aparece no login por SSH, no infinity-atualizar e no infinity-prontidao) + syslog, dizendo em que ponto parou;
# sucesso apaga a marca.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin   # o cron só tem /usr/bin:/bin (ufw e nginx ficam em sbin)
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
ESTADO=/etc/infinity
ALERTA="$ESTADO/ALERTA-cloudflare-ips"
install -d -m 755 -o root -g root "$ESTADO"
tmp="$(mktemp -d)"
SITUACAO="a lista anterior continua valendo (nada foi mudado)"
fim() { rc=$?; rm -rf "$tmp"
  if [ "$rc" -ne 0 ]; then
    echo "$(date -Iseconds) a atualização das faixas do Cloudflare FALHOU (código $rc): $SITUACAO. Rode: sudo infinity-cloudflare-ips" > "$ALERTA"
    logger -p user.err -t infinity-cloudflare-ips "falhou (código $rc): $SITUACAO" || true
  fi; }
trap fim EXIT

curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4 -o "$tmp/v4"
curl -fsS --max-time 20 https://www.cloudflare.com/ips-v6 -o "$tmp/v6"
sed -i 's/\r$//; /^$/d' "$tmp/v4" "$tmp/v6"
grep -qvE '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' "$tmp/v4" && { echo "lista v4 inesperada; nada mudou"; exit 1; }
grep -qvE '^[0-9a-f:]+/[0-9]{1,3}$' "$tmp/v6" && { echo "lista v6 inesperada; nada mudou"; exit 1; }
[ "$(wc -l < "$tmp/v4")" -ge 10 ] && [ "$(wc -l < "$tmp/v6")" -ge 5 ] || { echo "lista curta demais; nada mudou"; exit 1; }
# as listas vêm sem quebra de linha no fim: um `cat v4 v6` colaria a última faixa v4 na primeira v6
{ cat "$tmp/v4"; echo; cat "$tmp/v6"; echo; } | sed '/^$/d' | sort -u > "$tmp/novo"

anterior="$ESTADO/cloudflare-ips.txt"; touch "$anterior"
SITUACAO="o firewall pode estar com parte da lista nova; o nginx segue com a lista anterior"
# primeiro ABRE as novas, depois fecha as que saíram (sem janela com o site inacessível)
while read -r net; do ufw allow proto tcp from "$net" to any port 80,443 comment 'cloudflare' >/dev/null; done < "$tmp/novo"
comm -23 <(sort -u "$anterior") "$tmp/novo" | while read -r net; do
  ufw --force delete allow proto tcp from "$net" to any port 80,443 >/dev/null || true
done
install -m 644 "$tmp/novo" "$anterior"
SITUACAO="o firewall já está com a lista nova; o nginx segue com a lista anterior em memória"

if [ -d /etc/nginx/snippets ]; then
  SNIP=/etc/nginx/snippets/cloudflare-real-ip.conf
  [ -e "$SNIP" ] && cp -p "$SNIP" "$tmp/snippet-anterior"
  { echo "# gerado por cloudflare-ips.sh — não edite à mão"
    sed 's/^/set_real_ip_from /; s/$/;/' "$tmp/novo"
    echo "real_ip_header CF-Connecting-IP;"
    echo "real_ip_recursive off;"
  } > "$SNIP"
  SITUACAO="o firewall e o arquivo do nginx estão com a lista nova, mas o nginx NÃO foi recarregado"
  if systemctl is-active --quiet nginx; then
    if ! nginx -t -q; then
      # o nginx recusou: o arquivo dele VOLTA ao anterior (nada fica escrito esperando o próximo reload)
      if [ -e "$tmp/snippet-anterior" ]; then cp -p "$tmp/snippet-anterior" "$SNIP"; else rm -f "$SNIP"; fi
      SITUACAO="o firewall já está com a lista nova; o nginx RECUSOU a lista nova e o arquivo dele voltou ao anterior (nada recarregado)"
      echo "o nginx recusou a lista nova — arquivo do nginx restaurado, nada recarregado"; exit 1
    fi
    systemctl reload nginx
  fi
fi
rm -f "$ALERTA"
echo "$(date -Iseconds) faixas do Cloudflare aplicadas: $(wc -l < "$tmp/novo")"
