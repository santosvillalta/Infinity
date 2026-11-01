-- ROLLBACK de 20261101120000_backorder_sale_negative (R-175 + R-178, docs/04-pagamentos/ARQ13F_ENCOMENDA_PAGAMENTO.md).
-- Volta os dois triggers ao texto das migrations 20260917180001_domain_rules e 20260917180002_inventory_rules e tira a marca da reserva.
-- Linhas já gravadas com saldo negativo continuam válidas (o trigger só olha INSERT); o produto negativo passa a aceitar só entradas
-- até voltar a zero, e um novo pagamento de encomenda sem estoque volta a falhar como antes da correção.
-- ANTES: volte o código (reverter o DEPLOY, B-2 da revisão do #188) — o código novo lê a coluna `allow_backorder` da reserva. Se a
-- 20261101130000_backorder_sale_exact_reservation estiver aplicada, rode o down.sql dela antes deste.
-- DEPOIS: apague a linha da migration para o Prisma não a considerar aplicada (último comando).

DROP TRIGGER IF EXISTS stock_reservations_a_stamp_backorder ON stock_reservations;
DROP FUNCTION IF EXISTS trg_reservation_stamp_backorder();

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

CREATE OR REPLACE FUNCTION trg_movement_no_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_on_hand int;
BEGIN
  IF NEW.quantity < 0 THEN
    SELECT COALESCE(SUM(quantity),0) INTO v_on_hand FROM inventory_movements WHERE product_id = NEW.product_id;
    IF v_on_hand + NEW.quantity < 0 THEN
      RAISE EXCEPTION 'Estoque físico ficaria negativo para o produto % (atual %, movimento %)', NEW.product_id, v_on_hand, NEW.quantity
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE stock_reservations DROP COLUMN IF EXISTS allow_backorder;

DELETE FROM _prisma_migrations WHERE migration_name = '20261101120000_backorder_sale_negative';
