-- ROLLBACK de 20261101130000_backorder_sale_exact_reservation (M-1 da revisão do #188, docs/04-pagamentos/ARQ18_ACOMPANHA_188.md).
-- Volta o corpo de `trg_movement_no_negative` ao texto de 20261101120000_backorder_sale_negative (sem conferir status nem quantidade da
-- reserva). Nenhum dado muda. Pode rodar com o código desta versão ou da anterior no ar (o código não depende desta função).
-- DEPOIS: apague a linha da migration para o Prisma não a considerar aplicada (último comando).
-- ATENÇÃO, ordem do rollback do #188 inteiro (B-2 da revisão): reverter o DEPLOY primeiro, depois este arquivo, depois o
-- 20261101120000_backorder_sale_negative.down.sql — o código do #188 lê a coluna `stock_reservations.allow_backorder`.

CREATE OR REPLACE FUNCTION trg_movement_no_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_on_hand int; v_backorder boolean;
BEGIN
  IF NEW.quantity < 0 THEN
    SELECT COALESCE(SUM(quantity),0) INTO v_on_hand FROM inventory_movements WHERE product_id = NEW.product_id;
    IF v_on_hand + NEW.quantity < 0 THEN
      IF NEW.type = 'sale' AND NEW.reference_type = 'stock_reservation' AND NEW.reference_id IS NOT NULL THEN
        SELECT r.allow_backorder OR p.allow_backorder INTO v_backorder
          FROM stock_reservations r JOIN products p ON p.id = r.product_id
         WHERE r.id = NEW.reference_id AND r.product_id = NEW.product_id;
        IF COALESCE(v_backorder, false) THEN RETURN NEW; END IF;
      END IF;
      RAISE EXCEPTION 'Estoque físico ficaria negativo para o produto % (atual %, movimento %)', NEW.product_id, v_on_hand, NEW.quantity
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DELETE FROM _prisma_migrations WHERE migration_name = '20261101130000_backorder_sale_exact_reservation';
