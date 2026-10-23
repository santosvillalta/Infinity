#!/usr/bin/env bash
# Passo 5: nginx na frente do app (127.0.0.1:3000), só HTTPS com o Cloudflare Origin Certificate ("Full (strict)").
#  - IP do visitante: `real_ip` aceita CF-Connecting-IP SÓ das faixas do Cloudflare (cloudflare-ips.sh) e o nginx SOBRESCREVE
#    X-Real-IP → app com CLIENT_IP_SOURCE=x-real-ip (R-01/R-52). X-Forwarded-For do visitante é descartado.
#  - Site FECHADO (fase 0): senha de porta (HTTP Basic) em tudo, exceto /api/health; `X-Robots-Tag: noindex` e /robots.txt
#    com Disallow: / servidos pelo nginx (o app, com domínio real, liberaria a indexação). Sem senha definida = ninguém entra.
#  - Host desconhecido (outro domínio apontado para este IP) = conexão fechada sem resposta.
# Uso: sudo bash 05-proxy.sh <dominio>   — exige /etc/ssl/infinity/origin.key (04-certificado-csr.sh) e origin.pem (do Cloudflare).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
DOMINIO="${1:?uso: $0 <dominio>}"
DIR="$(cd "$(dirname "$0")" && pwd)"
C=/etc/ssl/infinity
[ -s "$C/origin.pem" ] || { echo "falta $C/origin.pem (certificado de origem do Cloudflare)"; exit 1; }
# o certificado tem de ser da NOSSA chave e cobrir o domínio
[ "$(openssl x509 -in "$C/origin.pem" -noout -pubkey | openssl sha256)" = "$(openssl pkey -in "$C/origin.key" -pubout | openssl sha256)" ] \
  || { echo "o certificado não corresponde à chave privada deste servidor"; exit 1; }
openssl x509 -in "$C/origin.pem" -noout -checkhost "$DOMINIO" | grep -q "does match" || { echo "certificado não cobre $DOMINIO"; exit 1; }
chmod 644 "$C/origin.pem"; chmod 600 "$C/origin.key"

export DEBIAN_FRONTEND=noninteractive
dpkg -s nginx >/dev/null 2>&1 || apt-get -y -q install nginx
bash "$DIR/cloudflare-ips.sh"   # gera snippets/cloudflare-real-ip.conf
# porta fechada até o dono escolher a senha (definir-senha-porta.sh): arquivo vazio = toda senha recusada
[ -e /etc/nginx/infinity-porta.htpasswd ] || install -m 640 -o root -g www-data /dev/null /etc/nginx/infinity-porta.htpasswd

cat > /etc/nginx/conf.d/00-infinity-base.conf <<'EOF'
server_tokens off;
client_max_body_size 30m;            # fotos de manutenção/atendimento; o app tem os próprios limites
limit_req_zone $binary_remote_addr zone=infinity_geral:10m rate=20r/s;
EOF

cat > /etc/nginx/sites-available/infinity <<EOF
# gerado por scripts/deploy/05-proxy.sh — não edite à mão (rode o script de novo)
server {
  listen 80 default_server; listen [::]:80 default_server;
  server_name _;
  return 444;
}
server {
  listen 443 ssl default_server; listen [::]:443 ssl default_server;
  server_name _;
  ssl_reject_handshake on;
}
server {
  listen 80; listen [::]:80;
  server_name $DOMINIO www.$DOMINIO;
  include snippets/cloudflare-real-ip.conf;
  return 301 https://$DOMINIO\$request_uri;
}
server {
  listen 443 ssl; listen [::]:443 ssl;
  http2 on;
  server_name $DOMINIO www.$DOMINIO;
  ssl_certificate     $C/origin.pem;
  ssl_certificate_key $C/origin.key;
  ssl_protocols TLSv1.2 TLSv1.3;
  include snippets/cloudflare-real-ip.conf;

  if (\$host = www.$DOMINIO) { return 301 https://$DOMINIO\$request_uri; }

  # FASE 0 — escondido do Google (remover na abertura pública, IMPLANTACAO_SERVIDOR.md §10)
  add_header X-Robots-Tag "noindex, nofollow" always;
  location = /robots.txt { auth_basic off; default_type text/plain; return 200 "User-agent: *\nDisallow: /\n"; }

  # monitor externo (G-OBSERVABILITY): só diz se app e banco respondem
  location = /api/health { auth_basic off; include snippets/infinity-proxy.conf; }

  # FASE 0 — fechado ao público: senha de porta escolhida pelo dono
  # (na homologação do Mercado Pago, abrir só a rota do webhook aqui, com auth_basic off)
  location / {
    auth_basic "Infinity - acesso restrito";
    auth_basic_user_file /etc/nginx/infinity-porta.htpasswd;
    limit_req zone=infinity_geral burst=60 nodelay;
    include snippets/infinity-proxy.conf;
  }
}
EOF

cat > /etc/nginx/snippets/infinity-proxy.conf <<'EOF'
proxy_pass http://127.0.0.1:3000;
proxy_http_version 1.1;
proxy_set_header Host $host;
# SOBRESCREVE (nunca acrescenta): o visitante não escolhe o IP que o app vê (R-01)
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header CF-Connecting-IP "";
proxy_set_header Authorization "";     # a senha da porta não chega ao app
proxy_read_timeout 120s;
proxy_buffering on;
EOF

ln -sf /etc/nginx/sites-available/infinity /etc/nginx/sites-enabled/infinity
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx
# revisão semanal das faixas do Cloudflare (falha = mantém a lista anterior)
install -m 755 "$DIR/cloudflare-ips.sh" /usr/local/sbin/infinity-cloudflare-ips
echo "17 4 * * 1 root /usr/local/sbin/infinity-cloudflare-ips >/var/log/infinity-cloudflare-ips.log 2>&1" > /etc/cron.d/infinity-cloudflare-ips
echo "nginx pronto para $DOMINIO"
