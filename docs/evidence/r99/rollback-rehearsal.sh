#!/usr/bin/env bash
# Ensaio do rollback da 20261028150000 (R-99) num banco DESCARTÁVEL do container de teste local. Uso: bash <este> (na raiz do repo)
set -u
C=infinity-arqlocal-pg; DB=infinity_r99_rollback_test
URL="postgresql://infinity:infinity@localhost:5442/$DB"
q() { docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -tA -c "$1"; }
state() {
  echo "  colunas customers.pending_signup_*: $(q "SELECT coalesce(string_agg(column_name, ', ' ORDER BY column_name), '(não existem)') FROM information_schema.columns WHERE table_name='customers' AND column_name LIKE 'pending_signup%'")"
  echo "  registro da migration: $(q "SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261028150000_customer_pending_signup'")"
  echo "  clientes (e-mail, tem senha): $(q "SELECT string_agg(email || ' ' || (password_hash IS NOT NULL)::text, '; ' ORDER BY email) FROM customers")"
}
echo "== 1. banco descartável $DB e migrations deste branch ($(git rev-parse --short HEAD))"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "applied|Applying migration .20261028|All migrations" | sed 's/^/  /'
echo "== 2. dado: conta confirmada com uma senha de cadastro alheio valendo"
q "INSERT INTO customers (email, name, is_guest, password_hash, email_verified_at, pending_signup_hash, pending_signup_until, updated_at)
   VALUES ('ensaio@exemplo.com', 'Ensaio', false, '\$argon2id\$conta', now(), '\$argon2id\$cadastro', now() + interval '60 minutes', now())" >/dev/null
state
echo "  marca valendo: $(q "SELECT pending_signup_hash IS NOT NULL FROM customers")"
echo "== 3. rollback (atômico) → colunas e registro somem; a conta e a senha dela ficam"
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < docs/rollback/20261028150000_customer_pending_signup.down.sql 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 4. rollback de novo (idempotente: IF EXISTS)"
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < docs/rollback/20261028150000_customer_pending_signup.down.sql 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 5. reaplicar (migrate deploy) → colunas voltam vazias (a marca era temporária)"
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "applied|Applying migration .20261028|All migrations" | sed 's/^/  /'
state
echo "  marca depois de reaplicar: $(q "SELECT coalesce(pending_signup_hash, '(vazia)') FROM customers")"
echo "== 6. banco descartável apagado"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE $DB" && echo "  ok"
