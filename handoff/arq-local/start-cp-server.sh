#!/usr/bin/env bash
# Servidor de produção (build já feito) para o E2E da suíte checkout-pro (Checkout Pro LIGADO em homologação, gateway de TESTE).
cd "C:/Users/evo/Downloads/infinity/infinity-store-etapa-23D-final/infinity-store/.claude/worktrees/dreamy-cohen-e8452d" || exit 2
exec env NODE_ENV=production APP_ENV=e2e NEXT_TELEMETRY_DISABLED=1 \
  LOGISTICS_PROVIDER_MODE=fixture PAYMENT_GATEWAY_MODE=fixture EMAIL_TRANSPORT=outbox ADDRESS_LOOKUP_PROVIDER=fixture UPLOAD_DIR=./storage/uploads-e2e AI_PROVIDER=none \
  PAYMENT_DIRECT_CHARGE_ENABLED=false CHECKOUT_PRO_ENABLED=true MP_EXPECTED_ENVIRONMENT=homologation MP_EXPECTED_ACCOUNT_ID=100200300 \
  CHECKOUT_PRO_GATEWAY_MODE=fixture FIXTURE_CHECKOUT_PRO_DIR="C:/Users/evo/AppData/Local/Temp/claude/C--Users-evo-Downloads-infinity-infinity-store-etapa-23D-final-infinity-store--claude-worktrees-dreamy-cohen-e8452d/7d9d647a-0c8c-49b0-a044-fe66e6e3adda/scratchpad/cp-fixture" \
  DATABASE_URL="postgresql://infinity:infinity@localhost:5442/infinity_store_test" \
  AUTH_SECRET="$(openssl rand -base64 32)" APP_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  AUTH_URL="http://localhost:3241" NEXT_PUBLIC_SITE_URL="http://localhost:3241" AUTH_TRUST_HOST=true \
  node node_modules/next/dist/bin/next start -p 3241 -H 127.0.0.1
