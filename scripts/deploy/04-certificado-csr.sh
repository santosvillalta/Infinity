#!/usr/bin/env bash
# Passo 4: chave privada + pedido de certificado (CSR) para o Cloudflare Origin Certificate ("Full (strict)").
# A chave privada nasce AQUI e nunca sai do servidor (root, 600). O CSR impresso no fim é PÚBLICO: o dono cola no Cloudflare
# (SSL/TLS → Servidor de origem → Criar certificado → "Usar minha chave privada e CSR") e devolve o certificado, também público,
# gravado em /etc/ssl/infinity/origin.pem, para `sudo bash 05-proxy.sh <dominio>`.
# Uso: sudo bash 04-certificado-csr.sh infinityled.com.br   — não sobrescreve uma chave existente.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode como root (sudo)"; exit 1; }
DOMINIO="${1:?uso: $0 <dominio>}"
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { echo "domínio inválido"; exit 1; }
D=/etc/ssl/infinity
install -d -m 700 "$D"
if [ ! -f "$D/origin.key" ]; then
  (umask 077; openssl ecparam -name prime256v1 -genkey -noout -out "$D/origin.key")
fi
openssl req -new -key "$D/origin.key" -subj "/CN=$DOMINIO" \
  -addext "subjectAltName=DNS:$DOMINIO,DNS:*.$DOMINIO" -out "$D/origin.csr"
chmod 600 "$D/origin.key"; chmod 644 "$D/origin.csr"
cat "$D/origin.csr"
