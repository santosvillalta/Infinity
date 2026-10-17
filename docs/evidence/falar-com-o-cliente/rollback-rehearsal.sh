#!/usr/bin/env bash
# Ensaio do rollback da 20261028170000 ("Falar com o cliente"; revisão do PR #62, M-2) num banco DESCARTÁVEL do container de
# teste local. Uso (na raiz do repo): bash <este> [arquivo .down.sql]   — sem argumento, o script do repositório.
set -u
C=infinity-arqlocal-pg; DB=infinity_staffconv_rollback_test
URL="postgresql://infinity:infinity@localhost:5442/$DB"
DOWN="${1:-docs/rollback/20261028170000_support_staff_conversation.down.sql}"
q() { docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -tA -c "$1"; }
state() {
  echo "  CHECK de origin aceita staff: $(q "SELECT pg_get_constraintdef(oid) LIKE '%staff%' FROM pg_constraint WHERE conname='support_cases_origin_chk'")"
  echo "  índices da conversa da loja: $(q "SELECT count(*) FROM pg_indexes WHERE indexname LIKE 'support_cases_staff_%'")"
  echo "  registro da migration: $(q "SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261028170000_support_staff_conversation'")"
  echo "  conversas por origem: $(q "SELECT coalesce(string_agg(origin || '=' || n, ', ' ORDER BY origin), '(nenhuma)') FROM (SELECT origin, count(*) n FROM support_cases GROUP BY origin) x")"
  # o que o código ANTERIOR mostraria na "Minha conta" do cliente visitante do orçamento (ele lista só por customer_id)
  echo "  na conta do visitante pela regra ANTIGA (só customer_id): $(q "SELECT count(*) FROM support_cases sc JOIN customers c ON c.id = sc.customer_id WHERE c.email = 'visitante.ensaio@exemplo.com'")"
}
echo "== 1. banco descartável $DB e migrations deste branch ($(git rev-parse --short HEAD)); script: $DOWN"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null 2>&1
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "Applying migration .20261028170000|All migrations" | sed 's/^/  /'
echo "== 2. dado: orçamento de um VISITANTE com uma conversa iniciada pela loja (origin = staff)"
q "INSERT INTO customers (email, name, is_guest, updated_at) VALUES ('visitante.ensaio@exemplo.com', 'Visitante Ensaio', true, now())" >/dev/null
q "INSERT INTO quotes (email, name, phone, updated_at) VALUES ('visitante.ensaio@exemplo.com', 'Visitante Ensaio', '11999990000', now())" >/dev/null
q "INSERT INTO support_cases (customer_id, origin, quote_id, category, subject, status)
   SELECT c.id, 'staff', qt.id, 'other', 'Orçamento #1', 'waiting_customer' FROM customers c, quotes qt" >/dev/null
state
echo "== 3. rollback COM conversa da loja"
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < "$DOWN" 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 4. o destino das conversas da loja é decidido FORA do rollback (aqui, no ensaio, a linha de teste é apagada) → rollback de novo"
q "DELETE FROM support_cases WHERE origin = 'staff'" >/dev/null
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < "$DOWN" 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 5. reaplicar (migrate deploy) → CHECK e índices de volta"
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "Applying migration .20261028170000|All migrations|No pending" | sed 's/^/  /'
state
echo "== 6. banco descartável apagado"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE $DB" && echo "  ok"
