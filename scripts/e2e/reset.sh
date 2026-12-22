#!/usr/bin/env bash
# FIXTURE RUNNER DO E2E (26C.2 — único; usado pelo Playwright local e pelo CI). Recria o banco de E2E do ZERO:
#   guarda `_test` → schema limpo → migrations pelo MESMO caminho da produção (`prisma migrate deploy`) → seed →
#   TODAS as fixtures que os specs exigem (mapa em docs/08-historico/HANDOFF_26C.md §26C.2). Nenhum spec depende de preparo manual.
# SEGURANÇA: o único banco tocado é o de DATABASE_URL, e só se o nome terminar em `_test` (scripts/e2e/db-guard.sh).
# A checagem acontece ANTES de qualquer comando destrutivo. Não existe banco alternativo nem fallback.
# (Socket local em vez de TCP: use uma URL sem host, ex. postgresql:///infinity_store_test, com PGHOST definido.)
# Sem o schema-engine do Prisma (sandbox): E2E_MIGRATE_WITH_PSQL=1 aplica os mesmos arquivos via psql — nunca no CI.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/e2e/db-guard.sh
require_test_database

# fixtures só com adapters de TESTE (logística, pagamento, e-mail em arquivo, endereço fictício) — nunca integração real
export APP_ENV="${APP_ENV:-e2e}" LOGISTICS_PROVIDER_MODE=fixture PAYMENT_GATEWAY_MODE=fixture EMAIL_TRANSPORT=outbox ADDRESS_LOOKUP_PROVIDER=fixture

psql "$E2E_PSQL_URL" -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
if [ "${E2E_MIGRATE_WITH_PSQL:-0}" = "1" ]; then
  DATABASE_URL="$E2E_PSQL_URL" bash scripts/dev/apply-migrations.sh > /dev/null
else
  pnpm -s db:migrate > /dev/null                      # = prisma migrate deploy (registra em _prisma_migrations)
fi
# senha do admin = E2E_STAFF.admin (scripts/e2e/accounts.ts)
SEED_ADMIN_PASSWORD=dev-only-change-me pnpm -s db:seed > /dev/null

fixture() { echo "E2E fixture: $*"; pnpm -s tsx --tsconfig tsconfig.json "scripts/e2e/$1.ts" "${@:2}" > /dev/null; }
# ordem = dependência de dados (cada script recusa banco sem `_test`/produção)
fixture prepare-db            # produto publicado, frete de teste, admin + operador de estoque
fixture seed-attention        # Centro de Atenção (23D.3)
fixture prepare-preview       # carrinho/checkout com vários produtos (24B.1)
fixture prepare-accounts      # clientes Ana/Bruno/Carla/Diego (24B.2)
fixture prepare-search        # busca inteligente; eventos reancorados em "agora" (24B.2.5)
fixture prepare-after-sales   # pós-compra da Elisa, cenários A–J (24B.3)
fixture prepare-stage25       # logística/devolução do Fábio, cenários A–N (25)
fixture prepare-stage26       # atendimento A–K (26)
fixture prepare-stage26 --26a # conversa + prioridade (26A.2)
fixture prepare-customers     # clientes de exemplo da tela Clientes (R-223)
echo "E2E: banco pronto"
