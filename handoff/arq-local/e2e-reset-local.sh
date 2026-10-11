#!/usr/bin/env bash
# Igual a scripts/e2e/reset.sh, mas o DROP SCHEMA vai pelo psql do container local (o Windows não tem psql). Banco: infinity_store_test (só `_test`).
set -euo pipefail
cd "C:/Users/evo/Downloads/infinity/infinity-store-etapa-23D-final/infinity-store/.claude/worktrees/dreamy-cohen-e8452d"
export DATABASE_URL="postgresql://infinity:infinity@localhost:5442/infinity_store_test"
case "$DATABASE_URL" in *_test) ;; *) echo "recusado: banco sem _test"; exit 2;; esac
export APP_ENV=e2e LOGISTICS_PROVIDER_MODE=fixture PAYMENT_GATEWAY_MODE=fixture EMAIL_TRANSPORT=outbox ADDRESS_LOOKUP_PROVIDER=fixture
docker exec infinity-arqlocal-pg psql -U infinity -d infinity_store_test -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
pnpm -s db:migrate > /dev/null
SEED_ADMIN_PASSWORD=dev-only-change-me pnpm -s db:seed > /dev/null
fixture() { echo "E2E fixture: $*"; pnpm -s tsx --tsconfig tsconfig.json "scripts/e2e/$1.ts" "${@:2}" > /dev/null; }
fixture prepare-db; fixture seed-attention; fixture prepare-preview; fixture prepare-accounts; fixture prepare-search
fixture prepare-after-sales; fixture prepare-stage25; fixture prepare-stage26; fixture prepare-stage26 --26a
echo "E2E: banco pronto"
