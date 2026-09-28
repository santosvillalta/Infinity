#!/usr/bin/env bash
# Smoke test pós-deploy (Etapa 22). NÃO cria pedido nem cobrança.
# Uso: BASE_URL=https://seu-dominio bash scripts/ops/smoke.sh [slug-de-um-produto-ativo]
set -uo pipefail
BASE_URL="${BASE_URL:?defina BASE_URL}"; BASE_URL="${BASE_URL%/}"
PRODUCT_SLUG="${1:-}"
fail=0
check() { # método rota status-esperado [texto-esperado]
  local code body
  body="$(curl -sS -o /tmp/smoke.$$ -w '%{http_code}' -X "$1" "$BASE_URL$2" 2>/dev/null)"; code="$body"
  if [ "$code" != "$3" ]; then echo "✖ $2 → $code (esperado $3)"; fail=1; return; fi
  if [ -n "${4:-}" ] && ! grep -q -- "$4" /tmp/smoke.$$; then echo "✖ $2 → sem \"$4\""; fail=1; return; fi
  echo "✔ $2 → $code"
}
check GET /api/health 200 '"db":"ok"'
check GET / 200
check GET /c 200
check GET /carrinho 200
check GET /checkout 200
check GET /orcamento 200
check GET /meus-pedidos 200
check GET /admin/login 200
check GET /admin 307
check GET /robots.txt 200 'User-Agent'
check GET /sitemap.xml 200 '<urlset'
[ -n "$PRODUCT_SLUG" ] && check GET "/p/$PRODUCT_SLUG" 200
# headers de segurança
hdr="$(curl -sSI "$BASE_URL/")"
for h in content-security-policy x-content-type-options x-frame-options referrer-policy; do
  echo "$hdr" | grep -qi "^$h:" && echo "✔ header $h" || { echo "✖ header $h ausente"; fail=1; }
done
case "$BASE_URL" in https://*) echo "$hdr" | grep -qi "^strict-transport-security:" && echo "✔ HSTS" || { echo "✖ HSTS ausente em HTTPS"; fail=1; } ;; esac
# nada interno no HTML público
curl -sS "$BASE_URL/" "$BASE_URL/c" | grep -qE "unitCost|marginRatio|profitCents|stockOnHand|marketplaceFee|gatewayFee|notesInternal|ACCESS_TOKEN|CLIENT_SECRET" && { echo "✖ campo interno no HTML público"; fail=1; } || echo "✔ sem campos internos no HTML público"
rm -f /tmp/smoke.$$
[ "$fail" = 0 ] && echo "SMOKE OK" || { echo "SMOKE FALHOU"; exit 1; }
