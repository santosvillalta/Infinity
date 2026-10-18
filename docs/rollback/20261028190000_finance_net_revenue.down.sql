-- Rollback da migration 20261028190000_finance_net_revenue (pacote financeiro; docs/03-funcionalidades/PACOTE_FINANCEIRO.md §5).
-- SÓ VIEWS: nenhum dado é apagado nem reescrito. ORDEM: reverter o CÓDIGO antes (o código novo lê colunas que estas views
-- antigas não têm; o código antigo funciona com as views novas). Depois deste script, o Financeiro volta à conta antiga: sem o
-- frete cobrado, sem abater desconto e estorno parcial, com a taxa sumindo no estorno parcial e o custo de frete ausente como
-- R$ 0 "exato". As fotos de custo de kit gravadas nesse meio-tempo ficam (estão certas; a view antiga as usa normalmente).
-- Rodar com `psql -v ON_ERROR_STOP=1 -f`. Ensaio: docs/evidence/pacote-financeiro/rollback.log.
-- As definições abaixo são as da 20260917180001_domain_rules, sem mudança.
BEGIN;
DROP VIEW v_weekly_kpis;
DROP VIEW v_orders_summary;
DROP VIEW v_sale_lines_profit;
DROP VIEW v_sale_lines;

-- Linha unificada de venda: site (orders) ∪ marketplace (channel_orders). Custos NULL quando ausentes.
CREATE VIEW v_sale_lines AS
SELECT c.code::text AS channel_code, o.id AS order_ref, o.placed_at AS ordered_at, week_start(o.placed_at) AS week_start,
       oi.product_id, oi.quantity, oi.base_units,
       oi.total_cents AS revenue_cents,
       CASE WHEN oi.unit_cost_snapshot_cents IS NULL THEN NULL ELSE oi.unit_cost_snapshot_cents * oi.base_units END AS cost_cents,
       0 AS channel_fee_cents,
       COALESCE((SELECT SUM(p.gateway_fee_cents) FROM payments p WHERE p.order_id = o.id AND p.status = 'approved'), 0)
         * oi.total_cents / NULLIF(o.subtotal_cents, 0) AS gateway_fee_cents,
       COALESCE((SELECT SUM(s.cost_cents) FROM shipments s WHERE s.order_id = o.id), 0)
         * oi.total_cents / NULLIF(o.subtotal_cents, 0) AS shipping_cost_cents,
       o.tax_cents * oi.total_cents / NULLIF(o.subtotal_cents, 0) AS tax_cents
FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN sales_channels c ON c.id = o.channel_id
WHERE o.status IN ('paid','preparing','shipped','delivered')
UNION ALL
SELECT c.code::text, co.id, co.ordered_at, week_start(co.ordered_at),
       coi.product_id, coi.quantity, coi.base_units,
       coi.unit_price_cents * coi.quantity,
       CASE WHEN coi.unit_cost_snapshot_cents IS NULL THEN NULL ELSE coi.unit_cost_snapshot_cents * coi.base_units END,
       coi.marketplace_fee_cents, 0, coi.shipping_cost_cents, coi.tax_cents
FROM channel_order_items coi JOIN channel_orders co ON co.id = coi.channel_order_id JOIN sales_channels c ON c.id = co.channel_id;

-- lucro = receita − custo − tarifa canal − taxa gateway − frete − imposto ; margem NULL se custo NULL
CREATE VIEW v_sale_lines_profit AS
SELECT *, revenue_cents - cost_cents - channel_fee_cents - gateway_fee_cents - shipping_cost_cents - tax_cents AS profit_cents
FROM v_sale_lines;

CREATE VIEW v_orders_summary AS
SELECT channel_code, order_ref, MIN(ordered_at) AS ordered_at, MIN(week_start) AS week_start,
       SUM(revenue_cents) AS revenue_cents, COUNT(*) AS line_count, SUM(quantity) AS item_count
FROM v_sale_lines GROUP BY channel_code, order_ref;

-- Reproduz a aba KPI, com pedidos ≠ itens e ticket por pedido distinto
CREATE VIEW v_weekly_kpis AS
SELECT l.channel_code, l.week_start,
       COUNT(DISTINCT l.order_ref)                       AS orders_count,
       COUNT(*)                                          AS line_count,
       SUM(l.quantity)                                   AS items_count,
       SUM(l.revenue_cents)                              AS revenue_cents,
       SUM(l.cost_cents)                                 AS cost_cents,          -- NULL se alguma linha sem custo? não: SUM ignora NULL → ver missing_cost_lines
       SUM(l.channel_fee_cents)                          AS channel_fee_cents,
       SUM(l.gateway_fee_cents)                          AS gateway_fee_cents,
       SUM(l.shipping_cost_cents)                        AS shipping_cost_cents,
       SUM(l.tax_cents)                                  AS tax_cents,
       COUNT(*) FILTER (WHERE l.cost_cents IS NULL)      AS missing_cost_lines,
       CASE WHEN COUNT(*) FILTER (WHERE l.cost_cents IS NULL) > 0 THEN NULL
            ELSE SUM(l.revenue_cents - l.cost_cents - l.channel_fee_cents - l.gateway_fee_cents - l.shipping_cost_cents - l.tax_cents) END AS profit_cents,
       CASE WHEN COUNT(*) FILTER (WHERE l.cost_cents IS NULL) > 0 OR SUM(l.revenue_cents) = 0 THEN NULL
            ELSE SUM(l.revenue_cents - l.cost_cents - l.channel_fee_cents - l.gateway_fee_cents - l.shipping_cost_cents - l.tax_cents)::numeric / SUM(l.revenue_cents) END AS margin_ratio,
       SUM(l.revenue_cents)::numeric / NULLIF(COUNT(DISTINCT l.order_ref), 0) AS avg_ticket_cents
FROM v_sale_lines l GROUP BY l.channel_code, l.week_start;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028190000_finance_net_revenue';
COMMIT;
