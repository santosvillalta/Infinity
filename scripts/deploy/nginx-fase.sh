#!/usr/bin/env bash
# Ajusta o site do nginx GERADO pelo 05-proxy.sh (que sempre nasce na FASE 0, fechado) — IMPLANTACAO_SERVIDOR.md §10:
#  --aop <ca.pem>  Authenticated Origin Pulls com certificado PRÓPRIO da zona: o nginx só aceita conexão TLS que apresente um
#                  certificado de cliente emitido por esta CA (o Cloudflare da NOSSA zona, aop-certificado.sh). Sem isso,
#                  qualquer cliente do Cloudflare apontaria um domínio dele para este IP e falaria com o app.
#  --aberto        abertura ao público (fase 3): tira a senha de porta do `location /`, o X-Robots-Tag e o /robots.txt fixo.
#                  Exige --aop (abrir sem AOP = recusa). O pagamento é conferido depois, pelo `pagamento.sh abertura`.
# Uso: bash nginx-fase.sh <site> [--aop <ca.pem>] [--aberto]   — troca o arquivo no lugar; falha ⇒ arquivo intacto, código 1.
set -euo pipefail
SITE="${1:?uso: nginx-fase.sh <site> [--aop <ca.pem>] [--aberto]}"; shift
AOP=""; ABERTO=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --aop) AOP="${2:?--aop precisa do arquivo da CA}"; shift 2 ;;
    --aberto) ABERTO=1; shift ;;
    *) echo "opção desconhecida: $1"; exit 2 ;;
  esac
done
[ -r "$SITE" ] || { echo "não consegui ler o site ($SITE)"; exit 1; }
[ -z "$ABERTO" ] || [ -n "$AOP" ] || { echo "abrir a loja exige o Authenticated Origin Pulls (--aop <ca.pem>): recusado"; exit 1; }
if [ -n "$AOP" ]; then
  [ -r "$AOP" ] && openssl x509 -in "$AOP" -noout >/dev/null 2>&1 || { echo "CA do AOP ilegível ou inválida ($AOP): recusado"; exit 1; }
  [[ "$AOP" =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "caminho da CA do AOP com caracteres estranhos: recusado"; exit 1; }
  # revisão do #155 (B-2): tem de ser uma CA (ex.: o origin.pem copiado por engano derrubaria o site)
  openssl x509 -in "$AOP" -noout -ext basicConstraints 2>/dev/null | grep -q 'CA:TRUE' \
    || { echo "o arquivo do AOP ($AOP) não é uma CA (basicConstraints CA:TRUE): recusado"; exit 1; }
fi
tmp="$(mktemp "$SITE.XXXXXX")"; trap 'rm -f "$tmp"' EXIT
AOP="$AOP" ABERTO="$ABERTO" awk '
  # AOP: logo depois do ssl_protocols do server do domínio (o único com ssl_certificate)
  /^[[:space:]]*ssl_protocols / { print; if (ENVIRON["AOP"] != "") { print "  ssl_client_certificate " ENVIRON["AOP"] ";"; print "  ssl_verify_client on;" } next }
  ENVIRON["ABERTO"] != "" && /^[[:space:]]*# FASE 0/ { next }
  ENVIRON["ABERTO"] != "" && /^[[:space:]]*add_header X-Robots-Tag / { next }
  ENVIRON["ABERTO"] != "" && /^[[:space:]]*location = \/robots\.txt / { next }
  /^[[:space:]]*location \/ \{/ { dentro = 1 }
  dentro && ENVIRON["ABERTO"] != "" && /^[[:space:]]*auth_basic/ { next }
  dentro && /^[[:space:]]*\}/ { dentro = 0 }
  { print }' "$SITE" > "$tmp"
# conferência do resultado (falha FECHADA)
if [ -n "$AOP" ]; then
  [ "$(grep -c '^[[:space:]]*ssl_verify_client on;' "$tmp")" = 1 ] || { echo "o AOP não entrou uma vez só no site: nada mudou"; exit 1; }
fi
if [ -n "$ABERTO" ]; then
  ! grep -q 'X-Robots-Tag' "$tmp" || { echo "o X-Robots-Tag continuou no site: nada mudou"; exit 1; }
  ! awk '/^[[:space:]]*location \/ \{/{d=1} d&&/auth_basic/{f=1} d&&/^[[:space:]]*\}/{d=0} END{exit !f}' "$tmp" \
    || { echo "a senha de porta continuou no location /: nada mudou"; exit 1; }
fi
chmod --reference="$SITE" "$tmp" 2>/dev/null || chmod 644 "$tmp"
mv "$tmp" "$SITE"; trap - EXIT
MSG="fase 0 (fechado)"; [ -z "$ABERTO" ] || MSG="ABERTO (sem senha de porta, indexável)"
[ -z "$AOP" ] || MSG="$MSG, com Authenticated Origin Pulls"
echo "site ajustado: $MSG"
