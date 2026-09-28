-- Etapa 8 — regras adicionais de estoque (docs/03 §5, briefing da etapa)

-- Idempotência de reserva: no máximo UMA reserva ativa por (pedido, produto).
CREATE UNIQUE INDEX stock_reservations_order_product_active_uq
  ON stock_reservations (order_id, product_id) WHERE status = 'active' AND order_id IS NOT NULL;

-- Consumo idempotente: no máximo UM movimento de venda por reserva.
CREATE UNIQUE INDEX inventory_movements_sale_per_reservation_uq
  ON inventory_movements (reference_id) WHERE type = 'sale' AND reference_type = 'stock_reservation';

-- Estoque físico nunca fica negativo (overselling): movimento que levaria on_hand < 0 é rejeitado.
-- (Backorder é uma promessa comercial — não é estoque negativo; será tratado em pedidos.)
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
CREATE TRIGGER inventory_movements_no_negative BEFORE INSERT ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION trg_movement_no_negative();

-- Histórico é imutável: UPDATE/DELETE em inventory_movements são proibidos (correções = novos movimentos).
CREATE OR REPLACE FUNCTION trg_movements_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements é histórico imutável — registre um movimento de correção' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER inventory_movements_immutable BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION trg_movements_immutable();
