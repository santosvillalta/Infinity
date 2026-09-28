#!/usr/bin/env bash
# Recria o banco de E2E do zero: schema limpo → migrations → seed → dados de teste.
# SEGURANÇA: o único banco tocado é o de DATABASE_URL, e só se o nome terminar em `_test` (scripts/e2e/db-guard.sh).
# A checagem acontece ANTES de qualquer comando destrutivo. Não existe banco alternativo nem fallback.
# (Socket local em vez de TCP: use uma URL sem host, ex. postgresql:///infinity_store_test, com PGHOST definido.)
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/e2e/db-guard.sh
require_test_database

psql "$E2E_PSQL_URL" -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
DATABASE_URL="$E2E_PSQL_URL" bash scripts/dev/apply-migrations.sh > /dev/null
SEED_ADMIN_PASSWORD=dev-only-change-me pnpm -s db:seed > /dev/null
pnpm -s tsx scripts/e2e/prepare-db.ts
pnpm -s tsx scripts/e2e/seed-attention.ts   # dados do Centro de Atenção (23D.3); guarda contra produção no próprio script
