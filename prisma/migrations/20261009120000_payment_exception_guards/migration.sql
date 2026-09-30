-- R-37 (revisão do PR #4) — GUARDAS DAS EXCEÇÕES DE PAGAMENTO no banco. Migration ADITIVA (substitui só o corpo de uma função
-- criada em 20261008 e acrescenta 2 triggers; nenhum dado alterado). Motivo: "Registrar decisão" (texto auditado) encerrava
-- `paid_without_stock` e liberava preparação/envio SEM baixa do item faltante; exceção financeira podia sumir por
-- reconhecimento administrativo. Regras, também no serviço (1ª barreira):
--   1. expedição de pedido com `paid_without_stock` só depois de resolvida POR ALOCAÇÃO (`stock_allocated`) ou ESTORNO TOTAL
--      (`refunded`) — qualquer outra forma de encerramento não libera;
--   2. exceção só pode ser encerrada com resolução VERIFICÁVEL (`stock_allocated` | `refunded`); `manual` não é mais aceita;
--   3. pedido cancelado que recebeu pagamento (`paid_on_cancelled_order`) não sai de `cancelled` (nem reabre, nem expede).
-- Rollback: docs/rollback/20261009120000_payment_exception_guards.down.sql (antes do de 20261008).

CREATE OR REPLACE FUNCTION "orders_block_fulfillment_without_stock"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."order_id" = NEW."id" AND e."kind" = 'paid_without_stock'
               AND (e."status" = 'open' OR e."resolution" IS DISTINCT FROM 'stock_allocated' AND e."resolution" IS DISTINCT FROM 'refunded')) THEN
    RAISE EXCEPTION 'pedido % com pagamento recebido sem estoque alocado: expedição bloqueada até alocar o estoque ou estornar o pagamento', NEW."number"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE FUNCTION "payment_exceptions_verifiable_resolution"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" = 'resolved' AND OLD."status" = 'open' AND NEW."resolution" NOT IN ('stock_allocated', 'refunded') THEN
    RAISE EXCEPTION 'exceção de pagamento % só encerra com resolução verificável (estoque alocado ou valor devolvido)', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_payment_exceptions_verifiable_resolution" BEFORE UPDATE OF "status", "resolution" ON "payment_exceptions"
  FOR EACH ROW EXECUTE FUNCTION "payment_exceptions_verifiable_resolution"();

CREATE FUNCTION "orders_keep_cancelled_with_payment"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."order_id" = NEW."id" AND e."kind" = 'paid_on_cancelled_order') THEN
    RAISE EXCEPTION 'pedido % cancelado recebeu pagamento: não pode ser reaberto nem expedido (estorne o pagamento)', NEW."number"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_orders_keep_cancelled_with_payment" BEFORE UPDATE OF "status" ON "orders"
  FOR EACH ROW WHEN (OLD."status" = 'cancelled' AND NEW."status" IS DISTINCT FROM OLD."status")
  EXECUTE FUNCTION "orders_keep_cancelled_with_payment"();
