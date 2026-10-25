#!/bin/sh
# Roda DENTRO do contêiner nginx: cada caso = método + caminho cru (--path-as-is), com Host do site.
U=https://127.0.0.1
caso() { # metodo caminho [extra curl...]
  m="$1"; p="$2"; shift 2
  if [ "$m" = HEAD ]; then r="$(curl -sk --path-as-is -o /dev/null -w '%{http_code}' -I -H 'Host: exemplo.test' --resolve exemplo.test:443:127.0.0.1 "$@" "https://exemplo.test$p")"; printf '%-52s %-4s %s\n' "$p" "$m" "$r"; return; fi
  out="$(curl -sk --path-as-is -X "$m" -w ' [%{http_code}]' --resolve exemplo.test:443:127.0.0.1 "$@" "https://exemplo.test$p" | tr -d '\n' | cut -c1-90)"
  printf '%-52s %-4s %s\n' "$p" "$m" "$out"
}
J='-H Content-Type:application/json -d {"action":"payment.updated","data":{"id":"123"}}'
caso POST '/api/webhooks/mercadopago?data.id=123&type=payment' $J
caso POST '/api/webhooks/mercadopago?data.id=123&type=payment' $J -u 'infinity:qualquer'
caso POST '/api/webhooks/mercadopago' $J
caso GET  '/api/webhooks/mercadopago?data.id=123&type=payment'
caso HEAD '/api/webhooks/mercadopago'
caso PUT  '/api/webhooks/mercadopago' $J
caso POST '/api/webhooks/mercadopago/' $J
caso POST '/api/webhooks/mercadopago/../../admin' $J
caso POST '/api/webhooks/mercadopago%2f..%2f..%2fadmin' $J
caso POST '/api/webhooks/mercadopago%0a' $J
caso POST '/api/webhooks/mercadopago;x=1' $J
caso POST '/api/webhooks/mercadopagox' $J
caso POST '/API/webhooks/mercadopago' $J
caso POST '//api/webhooks/mercadopago' $J
caso POST '/api/webhooks/./mercadopago' $J
caso POST '/api/webhooks/outro' $J
caso POST '/api/admin' $J
caso GET  '/admin'
caso GET  '/'
caso GET  '/api/health'
caso GET  '/email/infinity-mark.png'
# corpo acima de 64 KB (o app ainda tem o próprio teto de 16 KB)
head -c 70000 /dev/zero | tr '\0' 'a' > /tmp/grande.json
caso POST '/api/webhooks/mercadopago?data.id=1&type=payment' -H 'Content-Type: application/json' --data-binary @/tmp/grande.json
# limite de requisições: 60 POSTs seguidos (burst 20, 20 r/s) — conta os 503
n503=0; i=0; while [ $i -lt 60 ]; do c="$(curl -sk -o /dev/null -w '%{http_code}' -X POST --resolve exemplo.test:443:127.0.0.1 -H 'Content-Type: application/json' -d '{}' https://exemplo.test/api/webhooks/mercadopago)"; [ "$c" = 503 ] && n503=$((n503+1)); i=$((i+1)); done
echo "60 POSTs seguidos no webhook: $n503 recusados pelo limite (503)"
