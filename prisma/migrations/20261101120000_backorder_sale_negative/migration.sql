-- R-175 + R-178 (docs/04-pagamentos/ARQ13F_ENCOMENDA_PAGAMENTO.md).
-- R-175: pagamento aprovado de pedido SOB ENCOMENDA era desfeito inteiro — a baixa da venda (`sale` de uma reserva) batia no trigger
-- `trg_movement_no_negative`, que recusava QUALQUER saldo físico negativo, e a transação do pagamento voltava.
-- R-178 (RG-7): a decisão "é encomenda?" vale pelo que estava valendo QUANDO A RESERVA NASCEU, não na hora da aprovação. Se o dono desligar
-- "vender sem estoque" depois de vender, as aprovações pendentes dessas vendas não podem voltar a falhar nem virar "pago sem estoque".
-- O serviço (`inventory.service.ts`) é a 1ª barreira e grava a auditoria `inventory.backorder.sold`; estes triggers são a 2ª.

-- 1) a marca na reserva: vendida sob encomenda?
ALTER TABLE stock_reservations ADD COLUMN allow_backorder boolean NOT NULL DEFAULT false;
-- reservas que já existem: a melhor aproximação é a configuração atual do produto
UPDATE stock_reservations r SET allow_backorder = p.allow_backorder FROM products p WHERE p.id = r.product_id AND p.allow_backorder;

-- 2) toda reserva nova recebe a marca do produto naquele momento (todas as portas: site, orçamento, realocação). Quem já mandou `true`
--    (realocação de uma reserva vendida sob encomenda) mantém. O nome começa com "stock_reservations_a_" para rodar ANTES do
--    `stock_reservations_within_available` (triggers BEFORE do mesmo evento rodam em ordem alfabética).
CREATE OR REPLACE FUNCTION trg_reservation_stamp_backorder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.allow_backorder := NEW.allow_backorder OR COALESCE((SELECT allow_backorder FROM products WHERE id = NEW.product_id), false);
  RETURN NEW;
END $$;
CREATE TRIGGER stock_reservations_a_stamp_backorder BEFORE INSERT ON stock_reservations
  FOR EACH ROW EXECUTE FUNCTION trg_reservation_stamp_backorder();

-- 3) a reserva acima do disponível é aceita se ELA foi vendida sob encomenda (antes: só olhava o produto agora)
CREATE OR REPLACE FUNCTION trg_reservation_within_available() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_on_hand int; v_reserved int; v_backorder boolean;
BEGIN
  IF NEW.status <> 'active' THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(quantity),0) INTO v_on_hand FROM inventory_movements WHERE product_id = NEW.product_id;
  SELECT COALESCE(SUM(quantity),0) INTO v_reserved FROM stock_reservations
    WHERE product_id = NEW.product_id AND status = 'active' AND id <> NEW.id;
  SELECT allow_backorder INTO v_backorder FROM products WHERE id = NEW.product_id;
  IF NOT (v_backorder OR NEW.allow_backorder) AND v_reserved + NEW.quantity > v_on_hand THEN
    RAISE EXCEPTION 'Estoque insuficiente para o produto %: disponível %, solicitado %',
      NEW.product_id, v_on_hand - v_reserved, NEW.quantity USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- 4) saldo físico negativo: SÓ na baixa de VENDA de uma reserva REAL do mesmo produto, vendida sob encomenda (a marca da reserva) ou de
--    produto que aceita encomenda agora. Todo o resto (saída manual, perda, ajuste, contagem, venda sem reserva) continua recusado.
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
