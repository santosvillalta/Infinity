#!/usr/bin/env bash
# Prova do nginx com AOP e com a loja ABERTA (revisão do #155, M-3). Roda DENTRO de um contêiner nginx:1.27 descartável:
#   docker run --rm -v <repo>:/src:ro nginx:1.27 bash /src/docs/evidence/abertura-aop/prova.sh
# Site GERADO pelo próprio 05-proxy.sh (gerar.sh), ajustado pelo nginx-fase.sh; certificados de teste; sem app atrás (502 = passou).
set -euo pipefail
apt-get -qq update >/dev/null && apt-get -qq install -y curl openssl >/dev/null
W=/tmp/w; mkdir -p $W /etc/ssl/infinity
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=exemplo.test -addext subjectAltName=DNS:exemplo.test \
  -keyout /etc/ssl/infinity/origin.key -out /etc/ssl/infinity/origin.pem 2>/dev/null
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=AOP CA teste" -keyout $W/ca.key -out /etc/ssl/infinity/aop-ca.pem 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj /CN=cloudflare -keyout $W/cli.key -out $W/cli.csr 2>/dev/null
printf 'extendedKeyUsage=clientAuth\n' > $W/ext
openssl x509 -req -in $W/cli.csr -CA /etc/ssl/infinity/aop-ca.pem -CAkey $W/ca.key -CAcreateserial -days 1 -extfile $W/ext -out $W/cli.pem 2>/dev/null
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=outro -keyout $W/outro.key -out $W/outro.pem 2>/dev/null
roda() { # $1 = rótulo, resto = opções do nginx-fase.sh
  local rot="$1"; shift
  rm -rf $W/n; bash /src/docs/evidence/mercadopago-homologacao/gerar.sh /src/scripts/deploy/05-proxy.sh $W/n
  bash /src/scripts/deploy/nginx-fase.sh $W/n/conf.d/site.conf "$@"
  rm -f /etc/nginx/conf.d/*; cp $W/n/conf.d/*.conf /etc/nginx/conf.d/; mkdir -p /etc/nginx/snippets; cp $W/n/snippets/* /etc/nginx/snippets/
  cp $W/n/infinity-porta.htpasswd /etc/nginx/
  echo "== $rot"; nginx -t 2>&1 | tail -1
  nginx -s stop 2>/dev/null || true; sleep 1; nginx
  c() { printf '%-55s %s\n' "$1" "$(curl -sk -o /dev/null -w '%{http_code}' --resolve exemplo.test:443:127.0.0.1 "${@:2}" https://exemplo.test/api/health)"; }
  c "sem certificado de cliente (outro cliente do Cloudflare)"
  c "certificado de OUTRA CA" --cert $W/outro.pem --key $W/outro.key
  c "certificado da NOSSA CA (Cloudflare da zona)" --cert $W/cli.pem --key $W/cli.key
  printf '%-55s %s\n' "/ com o certificado da zona (senha de porta?)" "$(curl -sk -o /dev/null -w '%{http_code}' --resolve exemplo.test:443:127.0.0.1 --cert $W/cli.pem --key $W/cli.key https://exemplo.test/)"
  printf '%-55s %s\n' "X-Robots-Tag no /api/health" "$(curl -sk -D - -o /dev/null --resolve exemplo.test:443:127.0.0.1 --cert $W/cli.pem --key $W/cli.key https://exemplo.test/api/health | grep -ci x-robots-tag || true)"
}
roda "FECHADO + AOP (05-proxy.sh <dom> com a CA)" --aop /etc/ssl/infinity/aop-ca.pem
roda "ABERTO + AOP (05-proxy.sh <dom> --aberto)" --aop /etc/ssl/infinity/aop-ca.pem --aberto
echo "(400 = barrado pelo nginx sem chegar ao app; 502 = passou do nginx e não há app atrás nesta prova; 401 = senha de porta)"
