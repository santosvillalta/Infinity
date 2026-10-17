-- Pacote financeiro (docs/03-funcionalidades/PACOTE_FINANCEIRO.md; R-130, R-131 e a causa do R-133). SÓ VIEWS: nenhum dado
-- é lido para escrita, gravado ou apagado. Rollback: docs/rollback/20261028190000_finance_net_revenue.down.sql (reverter o
-- CÓDIGO antes: o código novo lê as colunas novas).
--
-- Faturamento da LOJA PRÓPRIA por linha = itens − desconto do pedido + frete cobrado − estorno CONFIRMADO, com os valores do
-- pedido rateados entre as linhas pelo valor de cada linha em arredondamento ACUMULADO (parte da linha i =
-- ⌊A·Σi/W⌋ − ⌊A·Σi−1/W⌋, na ordem do id): a soma das linhas é EXATAMENTE o valor do pedido. Os pesos são `bigint` ANTES da
-- divisão (revisão do PR #77, A1: `sum(bigint)` vira `numeric` e o `::integer` arredondava cada diferença — 3 linhas + frete de
-- R$ 25,00 somavam R$ 24,99); a divisão inteira de valores não negativos é o piso. Pedido com todas as linhas a R$ 0: peso igual.
-- Mercado Livre: igual a antes (a planilha de 07/09/2026 continua batendo).
--   - estorno: `payment_refunded_out` do pagamento que LIQUIDOU o pedido (R-38: saída confirmada). Legado sem identidade: o
--     candidato único (mesma regra de `order_refund_fulfillment_block`); ambíguo → nada é abatido e `refund_settled` = false.
--     Qualquer estorno POSSÍVEL e não confirmado (a exposição do R-38 maior que a saída confirmada: em andamento, desconhecido,
--     manual pendente, observado "em processamento" ou "não reconhecido") → não abate e `refund_settled` = false (revisão do PR
--     #77, A3; nunca "estornado por suposição"). O abatimento nunca passa do total do pedido.
--   - taxa do meio de pagamento: pagamentos `approved` E `partially_refunded` (antes o estorno parcial fazia a taxa sumir).
--   - `shipping_cost_known`: há expedição com custo informado (a mesma regra de `getSiteShippingCharged`, PR #63). O custo
--     ausente continua somando 0 na coluna; o serviço usa a marca para dizer "estimado".
-- As partições das janelas incluem `placed_at` e o canal (constantes no pedido) para que o filtro de período e de canal de quem
-- lê a view continue indo direto ao índice de `orders`.
-- Mesmas colunas, na mesma ordem e com os mesmos tipos de antes; as novas ficam no fim (em `v_sale_lines_profit`, `profit_cents`
-- fica depois delas — nenhum leitor lê por posição).

DROP VIEW v_weekly_kpis;
DROP VIEW v_orders_summary;
DROP VIEW v_sale_lines_profit;
DROP VIEW v_sale_lines;

CREATE VIEW v_sale_lines AS
SELECT a.channel_code, a.order_ref, a.ordered_at, week_start(a.ordered_at) AS week_start,
       a.product_id, a.quantity, a.base_units,
       (a.items_revenue_cents - a.discount_cents + a.shipping_charged_cents - a.refunded_cents)::integer AS revenue_cents,
       a.cost_cents, 0 AS channel_fee_cents, a.gateway_fee_cents, a.shipping_cost_cents, a.tax_cents,
       a.items_revenue_cents, a.discount_cents, a.shipping_charged_cents, a.refunded_cents,
       a.shipping_cost_known, a.refund_settled
  FROM (
    SELECT w.channel_code, w.order_ref, w.ordered_at, w.product_id, w.quantity, w.base_units, w.items_revenue_cents, w.cost_cents,
           ((w.gateway_fee_total * w.cum_w) / w.tot_w - (w.gateway_fee_total * w.prev_w) / w.tot_w)::bigint AS gateway_fee_cents,
           ((w.shipping_cost_total * w.cum_w) / w.tot_w - (w.shipping_cost_total * w.prev_w) / w.tot_w)::bigint AS shipping_cost_cents,
           ((w.tax_total * w.cum_w) / w.tot_w - (w.tax_total * w.prev_w) / w.tot_w)::integer AS tax_cents,
           ((w.discount_total * w.cum_w) / w.tot_w - (w.discount_total * w.prev_w) / w.tot_w)::integer AS discount_cents,
           ((w.shipping_total * w.cum_w) / w.tot_w - (w.shipping_total * w.prev_w) / w.tot_w)::integer AS shipping_charged_cents,
           ((w.refunded_total * w.cum_w) / w.tot_w - (w.refunded_total * w.prev_w) / w.tot_w)::integer AS refunded_cents,
           w.shipping_cost_known, w.refund_settled
      FROM (
        SELECT c.code::text AS channel_code, o.id AS order_ref, o.placed_at AS ordered_at,
               oi.product_id, oi.quantity, oi.base_units, oi.total_cents AS items_revenue_cents,
               CASE WHEN oi.unit_cost_snapshot_cents IS NULL THEN NULL ELSE oi.unit_cost_snapshot_cents * oi.base_units END AS cost_cents,
               o.discount_cents::bigint AS discount_total, o.shipping_cents::bigint AS shipping_total, o.tax_cents::bigint AS tax_total,
               f.gateway_fee_total, f.shipping_cost_total, f.shipping_cost_known, f.refunded_total, f.refund_settled,
               (CASE WHEN SUM(oi.total_cents) OVER w_all > 0 THEN SUM(oi.total_cents::bigint) OVER w_run ELSE ROW_NUMBER() OVER w_run END)::bigint AS cum_w,
               (CASE WHEN SUM(oi.total_cents) OVER w_all > 0 THEN SUM(oi.total_cents::bigint) OVER w_run - oi.total_cents ELSE ROW_NUMBER() OVER w_run - 1 END)::bigint AS prev_w,
               (CASE WHEN SUM(oi.total_cents) OVER w_all > 0 THEN SUM(oi.total_cents::bigint) OVER w_all ELSE COUNT(*) OVER w_all END)::bigint AS tot_w
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          JOIN sales_channels c ON c.id = o.channel_id
          CROSS JOIN LATERAL (
            SELECT COALESCE((SELECT SUM(p.gateway_fee_cents) FROM payments p WHERE p.order_id = o.id AND p.status IN ('approved','partially_refunded')), 0)::bigint AS gateway_fee_total,
                   COALESCE((SELECT SUM(s.cost_cents) FROM shipments s WHERE s.order_id = o.id), 0)::bigint AS shipping_cost_total,
                   EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.cost_cents IS NOT NULL) AS shipping_cost_known,
                   (CASE WHEN sp.pay_id IS NULL THEN 0 ELSE LEAST(payment_refunded_out(sp.pay_id), o.total_cents) END)::bigint AS refunded_total,
                   (NOT sp.ambiguous
                    AND (sp.pay_id IS NULL OR payment_refund_exposure(sp.pay_id) <= payment_refunded_out(sp.pay_id))) AS refund_settled
              FROM (
                SELECT CASE WHEN o.settled_payment_id IS NOT NULL THEN o.settled_payment_id
                            WHEN count(*) = 1 THEN (array_agg(p.id))[1] END AS pay_id,
                       (o.settled_payment_id IS NULL AND count(*) > 1) AS ambiguous
                  FROM payments p
                 WHERE o.settled_payment_id IS NULL AND p.order_id = o.id
                   AND p.status IN ('approved','partially_refunded','refunded','chargeback')
                   AND NOT EXISTS (SELECT 1 FROM payment_exceptions e WHERE e.payment_id = p.id
                                    AND ((e.kind = 'unmatched_provider_payment' AND e.detail->>'reason' = 'order_already_paid') OR e.kind = 'paid_on_cancelled_order'))
              ) sp
          ) f
         WHERE o.status IN ('paid','preparing','shipped','delivered')
        WINDOW w_all AS (PARTITION BY o.id, o.placed_at, c.code),
               w_run AS (PARTITION BY o.id, o.placed_at, c.code ORDER BY oi.id ROWS UNBOUNDED PRECEDING)
      ) w
  ) a
UNION ALL
SELECT c.code::text, co.id, co.ordered_at, week_start(co.ordered_at),
       coi.product_id, coi.quantity, coi.base_units,
       coi.unit_price_cents * coi.quantity,
       CASE WHEN coi.unit_cost_snapshot_cents IS NULL THEN NULL ELSE coi.unit_cost_snapshot_cents * coi.base_units END,
       coi.marketplace_fee_cents, 0, coi.shipping_cost_cents, coi.tax_cents,
       coi.unit_price_cents * coi.quantity, 0, 0, 0,
       TRUE, TRUE
FROM channel_order_items coi JOIN channel_orders co ON co.id = coi.channel_order_id JOIN sales_channels c ON c.id = co.channel_id;

-- lucro = receita − custo − tarifa canal − taxa gateway − frete − imposto ; margem NULL se custo NULL (sem mudança)
CREATE VIEW v_sale_lines_profit AS
SELECT *, revenue_cents - cost_cents - channel_fee_cents - gateway_fee_cents - shipping_cost_cents - tax_cents AS profit_cents
FROM v_sale_lines;

CREATE VIEW v_orders_summary AS
SELECT channel_code, order_ref, MIN(ordered_at) AS ordered_at, MIN(week_start) AS week_start,
       SUM(revenue_cents) AS revenue_cents, COUNT(*) AS line_count, SUM(quantity) AS item_count
FROM v_sale_lines GROUP BY channel_code, order_ref;

-- Reproduz a aba KPI, com pedidos ≠ itens e ticket por pedido distinto (sem mudança)
CREATE VIEW v_weekly_kpis AS
SELECT l.channel_code, l.week_start,
       COUNT(DISTINCT l.order_ref)                       AS orders_count,
       COUNT(*)                                          AS line_count,
       SUM(l.quantity)                                   AS items_count,
       SUM(l.revenue_cents)                              AS revenue_cents,
       SUM(l.cost_cents)                                 AS cost_cents,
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
