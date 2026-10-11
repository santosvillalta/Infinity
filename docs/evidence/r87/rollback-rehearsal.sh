#!/usr/bin/env bash
# Ensaio do rollback da 20261028130000 (R-87) num banco DESCARTÁVEL do container de teste local. Uso: bash <este> (na raiz do repo)
set -u
C=infinity-arqlocal-pg; DB=infinity_r87_rollback_test
URL="postgresql://infinity:infinity@localhost:5442/$DB"
q() { docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -tA -c "$1"; }
state() {
  echo "  coluna orders.placed_without_account: $(q "SELECT coalesce((SELECT column_default FROM information_schema.columns WHERE table_name='orders' AND column_name='placed_without_account'),'(não existe)')")"
  echo "  CHECK do motivo aceita exchange: $(q "SELECT pg_get_constraintdef(oid) LIKE '%exchange%' FROM pg_constraint WHERE conname='after_sales_requests_reason_check'")"
  echo "  registro da migration: $(q "SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261028130000_orders_placed_without_account'")"
  echo "  solicitações com exchange: $(q "SELECT count(*) FROM after_sales_requests WHERE reason='exchange'")"
}
echo "== 1. banco descartável $DB e migrations deste branch ($(git rev-parse --short HEAD))"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "applied|Applying migration .20261028|All migrations" | sed 's/^/  /'
echo "== 2. dado: um pedido com uma solicitação de TROCA (motivo exchange)"
q "INSERT INTO sales_channels (code, name) VALUES ('site','Site') RETURNING 'canal ok'" >/dev/null
q "INSERT INTO customers (email, name, updated_at) VALUES ('ensaio@exemplo.com','Ensaio', now())" >/dev/null
q "INSERT INTO orders (channel_id, customer_id, subtotal_cents, total_cents, customer_snapshot, shipping_address, updated_at)
   SELECT c.id, cu.id, 1000, 1000, '{}'::jsonb, '{}'::jsonb, now() FROM sales_channels c, customers cu" >/dev/null
q "INSERT INTO after_sales_requests (order_id, customer_id, type, reason) SELECT o.id, o.customer_id, 'return', 'exchange' FROM orders o" >/dev/null
state
echo "== 3. rollback COM troca → deve RECUSAR e não mudar nada"
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < docs/rollback/20261028130000_orders_placed_without_account.down.sql 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 4. a troca é tratada fora do rollback (aqui, no ensaio, a linha de teste é apagada) → rollback de novo"
q "DELETE FROM after_sales_requests WHERE reason='exchange'" >/dev/null
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < docs/rollback/20261028130000_orders_placed_without_account.down.sql 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 5. reaplicar (migrate deploy) → coluna volta com padrão MARCADO; pedido antigo sem prova de sessão fica marcado"
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "applied|Applying migration .20261028|All migrations" | sed 's/^/  /'
state
echo "  pedido antigo marcado: $(q "SELECT placed_without_account FROM orders")"
echo "== 6. banco descartável apagado"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE $DB" && echo "  ok"
