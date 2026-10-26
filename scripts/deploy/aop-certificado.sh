#!/usr/bin/env bash
# Authenticated Origin Pulls com certificado PRÓPRIO da zona (IMPLANTACAO_SERVIDOR.md §10). Rodado pelo DONO, no terminal dele:
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> sudo bash /opt/infinity/bin/aop-certificado.sh
# Cria uma CA nova só para isso e um certificado de cliente assinado por ela (10 anos). Grava SÓ a CA (pública) em
# /etc/ssl/infinity/aop-ca.pem — o nginx exige clientes dela quando o 05-proxy.sh roda (nginx-fase.sh --aop). O certificado e a
# CHAVE do cliente aparecem UMA vez na tela, para o dono colar no Cloudflare (SSL/TLS → Servidor de origem → Authenticated
# Origin Pulls → Zone-level → Upload certificate) e não ficam no disco; a chave da CA é apagada no fim. Perdeu a tela? Rode de
# novo (gera outra CA: suba o novo certificado no Cloudflare e rode o 05-proxy.sh de novo).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "rode com sudo"; exit 1; }
[ -t 1 ] || [ -n "${AOP_SEM_TERMINAL:-}" ] || { echo "rode num terminal (ssh -t): o certificado e a chave aparecem só na sua tela"; exit 1; }
DIR="${AOP_DIR:-/etc/ssl/infinity}"
install -d -m 755 "$DIR"
# revisão do #155 (B-1): as chaves ficam em memória (/dev/shm) enquanto o script roda; AOP_SEM_TERMINAL é só para o teste
T="$(mktemp -d -p /dev/shm 2>/dev/null || mktemp -d)"; trap 'rm -rf "$T"' EXIT; chmod 700 "$T"
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=Infinity AOP CA" -keyout "$T/ca.key" -out "$T/ca.pem" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=Cloudflare AOP Infinity" -keyout "$T/cliente.key" -out "$T/cliente.csr" 2>/dev/null
printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=clientAuth\n' > "$T/ext"
openssl x509 -req -in "$T/cliente.csr" -CA "$T/ca.pem" -CAkey "$T/ca.key" -CAcreateserial -days 3650 -extfile "$T/ext" -out "$T/cliente.pem" 2>/dev/null
openssl verify -CAfile "$T/ca.pem" "$T/cliente.pem" >/dev/null || { echo "o certificado do cliente não conferiu com a CA — nada foi gravado"; exit 1; }
install -m 644 "$T/ca.pem" "$DIR/aop-ca.pem"
echo "CA gravada em $DIR/aop-ca.pem (pública). Agora, no Cloudflare: SSL/TLS → Servidor de origem → Authenticated Origin Pulls"
echo "→ seção ZONE-LEVEL → Upload certificate. Cole o CERTIFICADO e a CHAVE abaixo (cada um com as linhas BEGIN/END). Depois ligue"
echo "a chave da seção ZONE-LEVEL e confira o certificado como Active. NÃO use a chave global (certificado do Cloudflare): com"
echo "ela o site cai. A chave NÃO fica no servidor e não aparece de novo. Não mande nada disto pelo chat."
echo; echo "===== CERTIFICADO (Certificate) ====="; cat "$T/cliente.pem"
echo "===== CHAVE (Private key) ====="; cat "$T/cliente.key"
echo "===== fim ====="
echo "Depois de subir e LIGAR o AOP Zone-level, avise o técnico: ele roda o 05-proxy.sh (ainda fechado; ele mesmo confere pelo"
echo "Cloudflare e volta atrás se falhar) e prova o AOP NO SERVIDOR: curl -sk --resolve <domínio>:443:127.0.0.1 https://<domínio>/api/health ⇒ 400."
echo "Antes de fechar a janela, digite clear (ou cls) para limpar a tela."
