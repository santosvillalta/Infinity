-- Regras de domínio que o Prisma não expressa. Referências: docs/03-MODELO-DADOS.md, docs/00-RECONCILIACAO.md.

-- ============ R2: unicidade de preço por canal com offer_id nulo/não nulo ============
CREATE UNIQUE INDEX channel_prices_product_uq ON channel_prices (channel_id, product_id) WHERE offer_id IS NULL;
CREATE UNIQUE INDEX channel_prices_offer_uq   ON channel_prices (channel_id, offer_id)   WHERE offer_id IS NOT NULL;

-- offer_id, quando presente, deve pertencer a product_id (CHECK não aceita subquery → trigger)
CREATE OR REPLACE FUNCTION trg_channel_prices_offer_belongs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.offer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM product_offers o WHERE o.id = NEW.offer_id AND o.product_id = NEW.product_id) THEN
    RAISE EXCEPTION 'channel_prices: offer % não pertence ao produto %', NEW.offer_id, NEW.product_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER channel_prices_offer_belongs BEFORE INSERT OR UPDATE ON channel_prices
  FOR EACH ROW EXECUTE FUNCTION trg_channel_prices_offer_belongs();

-- ============ CHECKS ============
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_qty_nonzero CHECK (quantity <> 0);
ALTER TABLE stock_reservations  ADD CONSTRAINT stock_reservations_qty_positive CHECK (quantity > 0);
ALTER TABLE product_offers      ADD CONSTRAINT product_offers_pack_qty_positive CHECK (pack_qty >= 1 AND min_qty >= 1 AND qty_step >= 1);
ALTER TABLE bundle_items        ADD CONSTRAINT bundle_items_qty_positive CHECK (quantity >= 1);
ALTER TABLE bundle_items        ADD CONSTRAINT bundle_items_no_self CHECK (bundle_product_id <> component_product_id);
ALTER TABLE channel_prices      ADD CONSTRAINT channel_prices_nonnegative CHECK (regular_price_cents >= 0 AND (promo_price_cents IS NULL OR promo_price_cents >= 0));
ALTER TABLE product_costs       ADD CONSTRAINT product_costs_nonnegative CHECK (unit_cost_cents >= 0);
ALTER TABLE orders              ADD CONSTRAINT orders_total_consistent CHECK (total_cents = subtotal_cents - discount_cents + shipping_cents + tax_cents);
ALTER TABLE orders              ADD CONSTRAINT orders_nonnegative CHECK (subtotal_cents >= 0 AND discount_cents >= 0 AND shipping_cents >= 0 AND tax_cents >= 0);
ALTER TABLE order_items         ADD CONSTRAINT order_items_qty_positive CHECK (quantity >= 1 AND base_units >= 1);
ALTER TABLE channel_order_items ADD CONSTRAINT channel_order_items_qty_positive CHECK (quantity >= 1 AND base_units >= 1);
-- INTENCIONAL: nenhum CHECK em channel_order_items.shipping_cost_cents (frete do ML pode ser negativo).
ALTER TABLE products ADD CONSTRAINT products_dims_nonnegative CHECK (
  (weight_grams IS NULL OR weight_grams > 0) AND (height_mm IS NULL OR height_mm > 0) AND
  (width_mm IS NULL OR width_mm > 0) AND (length_mm IS NULL OR length_mm > 0));

-- ============ BUSCA ============
ALTER TABLE products ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('simple', coalesce(sku, '')), 'A') ||
  setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
  setweight(to_tsvector('simple', coalesce(short_description, '')), 'B') ||
  setweight(to_tsvector('simple', coalesce(seo_keywords, '')), 'C')) STORED;
CREATE INDEX products_search_vector_idx ON products USING gin (search_vector);
CREATE INDEX products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
CREATE INDEX products_sku_trgm_idx  ON products USING gin (sku gin_trgm_ops);

-- ============ CACHES DE ESTOQUE (derivados; nunca editados à mão) ============
CREATE OR REPLACE FUNCTION recompute_stock_cache(p_product_id uuid) RETURNS void LANGUAGE sql AS $$
  UPDATE products p SET
    stock_on_hand_cached  = COALESCE((SELECT SUM(quantity) FROM inventory_movements m WHERE m.product_id = p_product_id), 0),
    stock_reserved_cached = COALESCE((SELECT SUM(quantity) FROM stock_reservations r WHERE r.product_id = p_product_id AND r.status = 'active'), 0)
  WHERE p.id = p_product_id;
$$;
CREATE OR REPLACE FUNCTION trg_recompute_stock_cache() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM recompute_stock_cache(COALESCE(NEW.product_id, OLD.product_id));
  RETURN NULL;
END $$;
CREATE TRIGGER inventory_movements_cache AFTER INSERT OR UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION trg_recompute_stock_cache();
CREATE TRIGGER stock_reservations_cache AFTER INSERT OR UPDATE OR DELETE ON stock_reservations
  FOR EACH ROW EXECUTE FUNCTION trg_recompute_stock_cache();

-- Reserva ativa nunca pode exceder o disponível (segunda barreira; a primeira é o FOR UPDATE do serviço — R5)
CREATE OR REPLACE FUNCTION trg_reservation_within_available() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_on_hand int; v_reserved int; v_backorder boolean;
BEGIN
  IF NEW.status <> 'active' THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(quantity),0) INTO v_on_hand FROM inventory_movements WHERE product_id = NEW.product_id;
  SELECT COALESCE(SUM(quantity),0) INTO v_reserved FROM stock_reservations
    WHERE product_id = NEW.product_id AND status = 'active' AND id <> NEW.id;
  SELECT allow_backorder INTO v_backorder FROM products WHERE id = NEW.product_id;
  IF NOT v_backorder AND v_reserved + NEW.quantity > v_on_hand THEN
    RAISE EXCEPTION 'Estoque insuficiente para o produto %: disponível %, solicitado %',
      NEW.product_id, v_on_hand - v_reserved, NEW.quantity USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_reservations_within_available BEFORE INSERT OR UPDATE ON stock_reservations
  FOR EACH ROW EXECUTE FUNCTION trg_reservation_within_available();

-- ============ HISTÓRICO DE PREÇO AUTOMÁTICO ============
-- O serviço informa o autor/motivo via SET LOCAL app.actor_id / app.price_reason antes do UPDATE.
CREATE OR REPLACE FUNCTION trg_channel_prices_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := NULLIF(current_setting('app.actor_id', true), '')::uuid;
        v_reason "PriceChangeReason" := COALESCE(NULLIF(current_setting('app.price_reason', true), ''), 'manual')::"PriceChangeReason";
BEGIN
  IF TG_OP = 'INSERT' OR NEW.regular_price_cents IS DISTINCT FROM OLD.regular_price_cents THEN
    INSERT INTO price_history (id, product_id, offer_id, channel_id, field, old_cents, new_cents, changed_by, reason)
    VALUES (gen_random_uuid(), NEW.product_id, NEW.offer_id, NEW.channel_id, 'regular',
            CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.regular_price_cents END, NEW.regular_price_cents, v_actor, v_reason);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.promo_price_cents IS DISTINCT FROM OLD.promo_price_cents THEN
    INSERT INTO price_history (id, product_id, offer_id, channel_id, field, old_cents, new_cents, changed_by, reason)
    VALUES (gen_random_uuid(), NEW.product_id, NEW.offer_id, NEW.channel_id, 'promo', OLD.promo_price_cents, NEW.promo_price_cents, v_actor, v_reason);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.wholesale_price_cents IS DISTINCT FROM OLD.wholesale_price_cents THEN
    INSERT INTO price_history (id, product_id, offer_id, channel_id, field, old_cents, new_cents, changed_by, reason)
    VALUES (gen_random_uuid(), NEW.product_id, NEW.offer_id, NEW.channel_id, 'wholesale', OLD.wholesale_price_cents, NEW.wholesale_price_cents, v_actor, v_reason);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER channel_prices_history AFTER INSERT OR UPDATE ON channel_prices
  FOR EACH ROW EXECUTE FUNCTION trg_channel_prices_history();

-- SKU canônico é imutável
CREATE OR REPLACE FUNCTION trg_products_sku_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.sku IS DISTINCT FROM OLD.sku THEN
    RAISE EXCEPTION 'SKU canônico é imutável (%). Use product_aliases.', OLD.sku USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_sku_immutable BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION trg_products_sku_immutable();

-- ============ FUNÇÕES FINANCEIRAS ============
-- Custo vigente por unidade base na data (NULL se não houver) — regra 4
CREATE OR REPLACE FUNCTION product_cost_at(p_product_id uuid, p_at timestamptz) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT unit_cost_cents FROM product_costs
  WHERE product_id = p_product_id AND valid_from <= p_at AND (valid_to IS NULL OR valid_to > p_at)
  ORDER BY valid_from DESC LIMIT 1;
$$;

-- Semana começa na segunda, no fuso da loja (Postgres já usa ISO/segunda em date_trunc('week')) — regra 7
CREATE OR REPLACE FUNCTION week_start(p_at timestamptz) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT (date_trunc('week', (p_at AT TIME ZONE 'America/Sao_Paulo')))::date;
$$;

-- ============ VIEWS ============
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

CREATE VIEW v_products_without_cost AS
SELECT p.id, p.sku, p.name, p.kind, p.status
FROM products p
WHERE p.deleted_at IS NULL
  AND (p.kind = 'simple' AND product_cost_at(p.id, now()) IS NULL
       OR p.kind = 'bundle' AND (NOT EXISTS (SELECT 1 FROM bundle_items b WHERE b.bundle_product_id = p.id)
                                 OR EXISTS (SELECT 1 FROM bundle_items b WHERE b.bundle_product_id = p.id AND product_cost_at(b.component_product_id, now()) IS NULL)));

CREATE VIEW v_low_stock AS
SELECT p.id, p.sku, p.name, p.stock_on_hand_cached, p.stock_reserved_cached,
       p.stock_on_hand_cached - p.stock_reserved_cached AS available, p.stock_min
FROM products p WHERE p.deleted_at IS NULL AND p.kind = 'simple' AND p.stock_on_hand_cached - p.stock_reserved_cached <= p.stock_min;
