#!/usr/bin/env bash
# Passo 5: nginx na frente do app (127.0.0.1:3000), só HTTPS com o Cloudflare Origin Certificate ("Full (strict)").
#  - IP do visitante: `real_ip` aceita CF-Connecting-IP SÓ das faixas do Cloudflare (cloudflare-ips.sh) e o nginx SOBRESCREVE
#    X-Real-IP → app com CLIENT_IP_SOURCE=x-real-ip (R-01/R-52). X-Forwarded-For do visitante é descartado.
#  - Site FECHADO (fase 0): senha de porta (HTTP Basic) em tudo, exceto /api/health, /email/*.png e o POST do webhook do
#    Mercado Pago; `X-Robots-Tag: noindex` e /robots.txt
#    com Disallow: / servidos pelo nginx (o app, com domínio real, liberaria a indexação). Sem senha definida = ninguém entra.
#  - Host desconhecido (outro domínio apontado para este IP) = conexão fechada sem resposta.
# Uso: sudo bash 05-proxy.sh <dominio> [--aberto]   — --aberto só na abertura (§10); exige /etc/ssl/infinity/origin.key (04-certificado-csr.sh) e
# /etc/ssl/infinity/origin.pem (o certificado que o Cloudflare devolveu, colado num arquivo).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
DOMINIO="${1:?uso: $0 <dominio> [--aberto]}"
# --aberto = abertura ao público (fase 3, IMPLANTACAO_SERVIDOR.md §10): sem senha de porta, indexável; exige a CA do
# Authenticated Origin Pulls (aop-certificado.sh) e o pagamento em condição de abrir (pagamento.sh abertura)
[ "$#" -le 2 ] || { echo "uso: $0 <dominio> [--aberto]"; exit 1; }
ABRIR="${2:-}"; [ -z "$ABRIR" ] || [ "$ABRIR" = "--aberto" ] || { echo "uso: $0 <dominio> [--aberto]"; exit 1; }
AOP_CA=/etc/ssl/infinity/aop-ca.pem
[ -z "$ABRIR" ] || [ -r "$AOP_CA" ] || { echo "abrir exige o Authenticated Origin Pulls: falta $AOP_CA (aop-certificado.sh) — nada mudou"; exit 1; }
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { echo "domínio inválido"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"
C=/etc/ssl/infinity
[ -s "$C/origin.pem" ] || { echo "falta $C/origin.pem (certificado de origem do Cloudflare)"; exit 1; }
openssl x509 -in "$C/origin.pem" -noout >/dev/null 2>&1 || { echo "origin.pem não é um certificado"; exit 1; }
# o certificado tem de ser da NOSSA chave, do Cloudflare Origin CA, válido e cobrir o domínio
[ "$(openssl x509 -in "$C/origin.pem" -noout -pubkey | openssl sha256)" = "$(openssl pkey -in "$C/origin.key" -pubout | openssl sha256)" ] \
  || { echo "o certificado não corresponde à chave privada deste servidor"; exit 1; }
openssl x509 -in "$C/origin.pem" -noout -issuer | grep -qi "CloudFlare.*Origin" || { echo "emissor não é o Cloudflare Origin CA"; exit 1; }
openssl x509 -in "$C/origin.pem" -noout -checkend 2592000 >/dev/null || { echo "certificado vencido ou vencendo em 30 dias"; exit 1; }
openssl x509 -in "$C/origin.pem" -noout -checkhost "$DOMINIO" | grep -q "does match" || { echo "certificado não cobre $DOMINIO"; exit 1; }
chmod 644 "$C/origin.pem"; chmod 600 "$C/origin.key"

export DEBIAN_FRONTEND=noninteractive
dpkg -s nginx >/dev/null 2>&1 || apt-get -y -q install nginx
# gera snippets/cloudflare-real-ip.conf. Revisão do #155 (M-2): sem rede para baixar a lista, segue com a lista JÁ aplicada —
# fechar a loja (rodar sem --aberto) não pode depender do site do Cloudflare
bash "$DIR/cloudflare-ips.sh" \
  || { [ -s /etc/nginx/snippets/cloudflare-real-ip.conf ] && echo "AVISO: lista do Cloudflare não atualizada — usando a já aplicada"; } \
  || { echo "sem a lista de IPs do Cloudflare (nem a anterior) — nada mudou"; exit 1; }
# porta fechada até o dono escolher a senha (definir-senha-porta.sh): arquivo vazio = toda senha recusada
[ -e /etc/nginx/infinity-porta.htpasswd ] || install -m 640 -o root -g www-data /dev/null /etc/nginx/infinity-porta.htpasswd

# grava numa pasta temporária, troca, testa; se o `nginx -t` falhar, volta os arquivos anteriores
GERADOS=(/etc/nginx/conf.d/00-infinity-base.conf /etc/nginx/sites-available/infinity /etc/nginx/snippets/infinity-proxy-headers.conf)
ANT="$(mktemp -d)"; trap 'rm -rf "$ANT"' EXIT
for f in "${GERADOS[@]}"; do [ -e "$f" ] && cp -p "$f" "$ANT/$(basename "$f")"; done

cat > /etc/nginx/conf.d/00-infinity-base.conf <<'EOF'
client_max_body_size 30m;            # fotos de manutenção/atendimento; o app tem os próprios limites
limit_req_zone $binary_remote_addr zone=infinity_geral:10m rate=20r/s;
EOF
# o nginx.conf do Ubuntu 26.04 já traz `server_tokens build;` (mostra a versão; repetir a diretiva é erro): troca lá por `off`;
# se a distribuição não tiver a linha, põe no nosso arquivo
if grep -Eq '^\s*server_tokens\s' /etc/nginx/nginx.conf; then
  sed -i -E 's/^(\s*)server_tokens\s+[a-z]+;.*/\1server_tokens off; # Infinity: 05-proxy.sh/' /etc/nginx/nginx.conf
else
  echo "server_tokens off;" >> /etc/nginx/conf.d/00-infinity-base.conf
fi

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

  # monitor externo (G-OBSERVABILITY): só diz se app e banco respondem. URI FIXA no proxy (nunca a crua do visitante)
  location = /api/health {
    auth_basic off;
    limit_req zone=infinity_geral burst=10 nodelay;
    include snippets/infinity-proxy-headers.conf;
    proxy_pass http://127.0.0.1:3000/api/health;
  }

  # imagens ESTÁTICAS dos e-mails (logo): o proxy de imagens do Gmail/Outlook não tem a senha de porta e mostraria "?".
  # Só GET/HEAD, só PNG direto em /email/ (sem subpasta; os e-mails só usam PNG — teste r112 confere public/email/),
  # URI fixa no proxy; o resto segue fechado. Fim ancorado com \\z, nao com cifrao: no PCRE o cifrao aceita um "\n" no fim
  # (/email/x.png%0a). Sem crase nem cifrao nestes comentarios: o heredoc nao e citado e o bash os executaria.
  location ~ ^/email/[A-Za-z0-9._-]+\.png\z {
    auth_basic off;
    limit_except GET { deny all; }
    limit_req zone=infinity_geral burst=20 nodelay;
    include snippets/infinity-proxy-headers.conf;
    proxy_pass http://127.0.0.1:3000\$uri;
  }

  # avisos do MERCADO PAGO (R-06; docs/07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md): o servidor do Mercado Pago não tem a
  # senha de porta — com ela, o pagamento nunca seria confirmado pelo aviso. Só ESTE caminho exato (location =), só POST,
  # URI fixa no proxy (os parâmetros ?data.id=…&type=… seguem; o app só lê esses), corpo pequeno, com limite. O app recusa sem
  # MP_WEBHOOK_SECRET, confere a assinatura e CONSULTA o pagamento no Mercado Pago antes de qualquer efeito (o corpo nunca
  # decide). No Cloudflare: regra "Ignorar" (Skip) só para este caminho + POST (IMPLANTACAO_SERVIDOR.md §10).
  location = /api/webhooks/mercadopago {
    auth_basic off;
    limit_except POST { deny all; }
    limit_req zone=infinity_geral burst=20 nodelay;
    client_max_body_size 64k;
    include snippets/infinity-proxy-headers.conf;
    proxy_pass http://127.0.0.1:3000/api/webhooks/mercadopago\$is_args\$args;
  }

  # FASE 0 — fechado ao público: senha de porta escolhida pelo dono
  location / {
    auth_basic "Infinity - acesso restrito";
    auth_basic_user_file /etc/nginx/infinity-porta.htpasswd;
    limit_req zone=infinity_geral burst=60 nodelay;
    include snippets/infinity-proxy-headers.conf;
    proxy_pass http://127.0.0.1:3000;
  }
}
EOF

cat > /etc/nginx/snippets/infinity-proxy-headers.conf <<'EOF'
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

# fase do site (nginx-fase.sh): AOP quando a CA existe (fechado ou aberto); --aberto tira a FASE 0. Recusa ⇒ volta os anteriores
FASE=(); [ -r "$AOP_CA" ] && FASE+=(--aop "$AOP_CA"); [ -n "$ABRIR" ] && FASE+=(--aberto)
if ! bash "$DIR/nginx-fase.sh" /etc/nginx/sites-available/infinity "${FASE[@]}"; then
  echo "ajuste da fase do site RECUSADO (acima) — voltando os arquivos anteriores; nada recarregado"
  for f in "${GERADOS[@]}"; do
    if [ -e "$ANT/$(basename "$f")" ]; then cp -p "$ANT/$(basename "$f")" "$f"; else rm -f "$f"; fi
  done
  exit 1
fi
# revisão do #152 (A-1): abrir a loja (site sem a senha de porta no `location /`) só com o pagamento DESLIGADO, ou em PRODUÇÃO
# com a homologação registrada (MP_HOMOLOGATED_AT), e sem ALERTA-pagamento-*: quem confere é o pagamento.sh; recusa ⇒ volta os
# arquivos anteriores (nada recarregado). Site ainda fechado (fase 0) passa sem conferir nada.
if ! bash "$DIR/pagamento.sh" abertura /etc/nginx/sites-available/infinity; then
  echo "site novo RECUSADO pela conferência do pagamento (acima) — voltando os arquivos anteriores; nada recarregado"
  for f in "${GERADOS[@]}"; do
    if [ -e "$ANT/$(basename "$f")" ]; then cp -p "$ANT/$(basename "$f")" "$f"; else rm -f "$f"; fi
  done
  exit 1
fi
ln -sf /etc/nginx/sites-available/infinity /etc/nginx/sites-enabled/infinity
TINHA_DEFAULT=""; [ -e /etc/nginx/sites-enabled/default ] && TINHA_DEFAULT=1
rm -f /etc/nginx/sites-enabled/default
if ! nginx -t; then
  [ -n "$TINHA_DEFAULT" ] && ln -sf /etc/nginx/sites-available/default /etc/nginx/sites-enabled/default
  echo "configuração nova RECUSADA pelo nginx — voltando os arquivos anteriores"
  for f in "${GERADOS[@]}"; do
    if [ -e "$ANT/$(basename "$f")" ]; then cp -p "$ANT/$(basename "$f")" "$f"; else rm -f "$f"; fi
  done
  [ -e /etc/nginx/sites-available/infinity ] || rm -f /etc/nginx/sites-enabled/infinity
  if nginx -t -q; then echo "arquivos anteriores de volta; o nginx os aceita (nada recarregado)"
  else echo "ATENÇÃO: nem a configuração anterior passa no nginx -t — não recarregue o nginx; chame o técnico"; fi
  exit 1
fi
systemctl enable --now nginx
systemctl reload nginx
# revisão do #155 (M-1): conferência DEPOIS do reload, pelo Cloudflare (o caminho real, com o certificado AOP da zona). Falhou e
# havia site anterior ⇒ volta os arquivos anteriores e recarrega (ex.: AOP ligado com a chave errada no Cloudflare)
if [ -e "$ANT/infinity" ]; then
  # incidente de 26/10/2026 (AOP): logo depois do reload os workers ANTIGOS ainda atendem e a conferência passava com o site
  # já caído. Espera o reload valer e exige 3 acertos SEGUIDOS (5 s entre eles) no /api/health (200) E no webhook do Mercado
  # Pago (GET ⇒ 403 do nginx, junto com o /api/health = 200: chegou ao site; 400 = o Cloudflare não apresentou o certificado do AOP).
  # Conferência do #157: espera FIXA (BAIXA-1: o antigo botão por variável de ambiente, com valor ruim, encerrava o script logo depois do reload, sem
  # volta); curl com teto de 5 s e sem dormir depois da última rodada (BAIXA-2: pior caso de ~160 s para ~70 s)
  sleep 10   # espera o reload valer
  seguidos=0
  for i in 1 2 3 4 5 6; do
    h="$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "https://$DOMINIO/api/health" || true)"
    w="$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "https://$DOMINIO/api/webhooks/mercadopago" || true)"
    if [ "$h" = 200 ] && [ "$w" = 403 ]; then seguidos=$((seguidos + 1)); else seguidos=0; echo "conferência: /api/health=$h webhook=$w"; fi
    [ "$seguidos" -ge 3 ] && break
    if [ "$i" -lt 6 ]; then sleep 5; fi
  done
  ok=""; [ "$seguidos" -ge 3 ] && ok=1
  if [ -z "$ok" ]; then
    echo "o site NÃO respondeu pelo Cloudflare depois do reload — veja os códigos acima (/api/health tem de dar 200 e o webhook 403; 400 = AOP no Cloudflare; 5xx/000 = app, banco ou rede; 403 no health = desafio do Cloudflare)"
    # revisão do #155 (N-1): numa rodada que FECHA (sem --aberto), nunca voltar para um site ANTERIOR ABERTO (sem senha de
    # porta no location /) — fechar não pode reabrir a loja; o site novo (fechado) fica, e o técnico investiga
    if [ -z "$ABRIR" ] && ! awk '/^[[:space:]]*location \/ \{/{d=1;n++} d&&/^[[:space:]]*auth_basic[[:space:]]+"/{s=1} d&&/^[[:space:]]*\}/{d=0} END{exit !(n>0&&s)}' "$ANT/infinity"; then
      echo "o site anterior era ABERTO: NÃO volto para ele — o site novo (FECHADO) fica no ar. Chame o técnico"; exit 1
    fi
    echo "voltando os arquivos anteriores"
    for f in "${GERADOS[@]}"; do
      if [ -e "$ANT/$(basename "$f")" ]; then cp -p "$ANT/$(basename "$f")" "$f"; else rm -f "$f"; fi
    done
    if nginx -t -q; then systemctl reload nginx; echo "configuração anterior de volta e recarregada — confira o app (infinity-compose ps), o AOP no Cloudflare (chave Zone-level) e desafios do Cloudflare; chame o técnico"
    else echo "ATENÇÃO: a configuração anterior não passa no nginx -t — chame o técnico"; fi
    exit 1
  fi
  echo "conferido pelo Cloudflare (3 vezes seguidas): https://$DOMINIO/api/health responde e o webhook chega ao site"
fi
# revisão semanal das faixas do Cloudflare (falha = mantém a lista anterior e deixa ALERTA). O comando
# /usr/local/sbin/infinity-cloudflare-ips é instalado e conferido (sha256) pelo instalar-comandos.sh — não daqui.
[ -x /usr/local/sbin/infinity-cloudflare-ips ] || echo "AVISO: rode o instalar-comandos.sh (falta o infinity-cloudflare-ips do cron)"
cat > /etc/cron.d/infinity-cloudflare-ips <<'EOF'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
17 4 * * 1 root /usr/local/sbin/infinity-cloudflare-ips >>/var/log/infinity-cloudflare-ips.log 2>&1
EOF
echo "nginx pronto para $DOMINIO"
