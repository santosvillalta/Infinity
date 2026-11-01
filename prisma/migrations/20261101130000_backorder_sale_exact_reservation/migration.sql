-- M-1 da revisão do #188 (docs/04-pagamentos/ARQ18_ACOMPANHA_188.md): a 2ª barreira do físico negativo passa a conferir que a reserva
-- citada pela venda está ATIVA e que a venda baixa EXATAMENTE a quantidade dela. É o que o serviço já faz (`saleFromReservation` grava o
-- movimento com a reserva ainda ativa e `quantity = -r.quantity`, e só depois marca `consumed`); o banco agora recusa o resto.
-- Só troca o corpo da função (CREATE OR REPLACE); o gatilho, a coluna e os dados não mudam.

CREATE OR REPLACE FUNCTION trg_movement_no_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_on_hand int; v_backorder boolean;
BEGIN
  IF NEW.quantity < 0 THEN
    SELECT COALESCE(SUM(quantity),0) INTO v_on_hand FROM inventory_movements WHERE product_id = NEW.product_id;
    IF v_on_hand + NEW.quantity < 0 THEN
      IF NEW.type = 'sale' AND NEW.reference_type = 'stock_reservation' AND NEW.reference_id IS NOT NULL THEN
        SELECT r.allow_backorder OR p.allow_backorder INTO v_backorder
          FROM stock_reservations r JOIN products p ON p.id = r.product_id
         WHERE r.id = NEW.reference_id AND r.product_id = NEW.product_id
           AND r.status = 'active' AND NEW.quantity = -r.quantity;
        IF COALESCE(v_backorder, false) THEN RETURN NEW; END IF;
      END IF;
      RAISE EXCEPTION 'Estoque físico ficaria negativo para o produto % (atual %, movimento %)', NEW.product_id, v_on_hand, NEW.quantity
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
