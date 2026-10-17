#!/usr/bin/env bash
# Ensaio do rollback da migration 20261028190000_finance_net_revenue (docs/03-funcionalidades/PACOTE_FINANCEIRO.md §5) num banco
# _test DESCARTÁVEL. Uso: PSQL="psql -h localhost -p 5442 -U infinity" (ou, sem psql no Windows, PSQL="docker exec -i <container> psql -U infinity") bash rollback-rehearsal.sh <banco_novo_test> <banco_de_referencia_main_test>
#  1. cria o banco e aplica todas as migrations (inclusive a do pacote);
#  2. roda o script de rollback;
#  3. confere: as quatro views voltaram EXATAMENTE à definição da main (comparadas com um banco que só tem as migrations da main),
#     a linha da migration saiu de _prisma_migrations e nenhuma tabela mudou (contagem de linhas igual antes e depois);
#  4. aplica de novo (migrate deploy) e confere as colunas novas — ida e volta.
set -euo pipefail
DB="$1"; REF="$2"
case "$DB" in *_test) ;; *) echo "recusado: o banco precisa terminar em _test"; exit 2;; esac
case "$REF" in *_test) ;; *) echo "recusado: a referência precisa terminar em _test"; exit 2;; esac
P() { $PSQL "$@"; }
P -d postgres -v ON_ERROR_STOP=1 -tAc "DROP DATABASE IF EXISTS $DB" >/dev/null
P -d postgres -v ON_ERROR_STOP=1 -tAc "CREATE DATABASE $DB" >/dev/null
DATABASE_URL="postgresql://infinity:infinity@localhost:5442/$DB" pnpm exec prisma migrate deploy >/dev/null
# dados de TESTE do seed (catálogo, papéis, administrador de desenvolvimento): o rollback não pode tocar em nenhuma linha
DATABASE_URL="postgresql://infinity:infinity@localhost:5442/$DB" SEED_ADMIN_PASSWORD=dev-only-change-me pnpm db:seed >/dev/null 2>&1
echo "   seed: $(P -d "$DB" -tAc "SELECT count(*) FROM products") produtos, $(P -d "$DB" -tAc "SELECT count(*) FROM product_costs") custos"
echo "1. migrations aplicadas: $(P -d "$DB" -tAc "SELECT count(*) FROM _prisma_migrations") (última: $(P -d "$DB" -tAc "SELECT migration_name FROM _prisma_migrations ORDER BY migration_name DESC LIMIT 1"))"
echo "   colunas de v_sale_lines: $(P -d "$DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='v_sale_lines'")"
TABLES_BEFORE="$(P -d "$DB" -tAc "SELECT string_agg(table_name||'='||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text, ',' ORDER BY table_name) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations'")"
P -d "$DB" -v ON_ERROR_STOP=1 -q < docs/rollback/20261028190000_finance_net_revenue.down.sql
echo "2. rollback rodado"
echo "   colunas de v_sale_lines: $(P -d "$DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='v_sale_lines'")"
echo "   linha da migration em _prisma_migrations: $(P -d "$DB" -tAc "SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261028190000_finance_net_revenue'")"
for v in v_sale_lines v_sale_lines_profit v_orders_summary v_weekly_kpis; do
  a="$(P -d "$DB" -tAc "SELECT md5(pg_get_viewdef('$v'::regclass, true))")"; b="$(P -d "$REF" -tAc "SELECT md5(pg_get_viewdef('$v'::regclass, true))")"
  [ "$a" = "$b" ] && echo "   $v: igual à main" || { echo "   $v: DIFERENTE da main"; exit 1; }
done
TABLES_AFTER="$(P -d "$DB" -tAc "SELECT string_agg(table_name||'='||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text, ',' ORDER BY table_name) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations'")"
[ "$TABLES_BEFORE" = "$TABLES_AFTER" ] && echo "3. nenhuma tabela mudou (contagem exata de linhas por tabela igual; fora a linha da própria migration em _prisma_migrations)" || { echo "3. TABELAS MUDARAM"; exit 1; }
DATABASE_URL="postgresql://infinity:infinity@localhost:5442/$DB" pnpm exec prisma migrate deploy >/dev/null
echo "4. aplicada de novo: colunas de v_sale_lines = $(P -d "$DB" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_name='v_sale_lines'"); linha da migration = $(P -d "$DB" -tAc "SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261028190000_finance_net_revenue'")"
P -d postgres -tAc "DROP DATABASE IF EXISTS $DB" >/dev/null
echo "OK: ida e volta sem tocar dados"
