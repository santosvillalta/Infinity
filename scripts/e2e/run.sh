#!/usr/bin/env bash
# E2E completo (26C.2): cada suíte com banco RECRIADO e servidor NOVO (o webServer do Playwright roda reset.sh + next start).
#   main     → todos os specs exceto checkout-endereco
#   endereco → checkout-endereco (servidor próprio: limite de CEP por IP cai numa chave comum sem proxy — R-33)
#   checkout-pro → checkout-pro (servidor próprio com o Checkout Pro LIGADO e gateway de TESTE; nas outras ele fica desligado)
# Todas SEMPRE rodam (diagnóstico completo); o status final é a falha de qualquer uma. Argumentos extras vão ao Playwright.
set -uo pipefail
cd "$(dirname "$0")/../.."
status=0
for suite in main endereco checkout-pro; do
  echo "== E2E suíte: $suite"
  E2E_SUITE="$suite" pnpm -s exec playwright test "$@" || status=1
done
exit "$status"
