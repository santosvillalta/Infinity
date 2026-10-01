-- ROLLBACK de 20261009120000_payment_exception_guards (R-37, revisão do PR #4). Manual, junto com o rollback do CÓDIGO e
-- ANTES do rollback de 20261008120000_payment_exceptions.
-- FAIL-CLOSED: o código anterior encerrava exceções por decisão textual (`manual`) e o trigger antigo liberava expedição
-- nesse caso. Se houver exceção `paid_without_stock` ainda não resolvida por alocação/estorno, reverter reabriria esse
-- desvio → o script ABORTA sem alterar nada. Faça backup antes.
BEGIN;
-- DRENAGEM (R-38, 2ª revisão): o rollback só roda com a aplicação, os webhooks e os jobs PARADOS. Qualquer outra sessão
-- conectada a este banco = escritor possível com o código de uma das duas versões ⇒ recusa antes de alterar qualquer coisa.
DO $$ BEGIN
  -- (3ª revisão) conservador: uma role sem pg_read_all_stats enxerga a sessão de OUTRA role com backend_type NULO — conta também
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261010120000_r38_financial_identity' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261010120000_r38_financial_identity';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_exceptions" WHERE "kind" = 'paid_without_stock' AND ("status" = 'open' OR "resolution" NOT IN ('stock_allocated','refunded'))) THEN
    RAISE EXCEPTION 'rollback recusado: há pedido pago sem estoque alocado — o código anterior permitiria liberá-lo por decisão textual';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_exceptions" WHERE "status" = 'open') THEN
    RAISE EXCEPTION 'rollback recusado: há exceções de pagamento abertas — o código anterior permitiria encerrá-las sem verificação';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "trg_orders_keep_cancelled_with_payment" ON "orders";
DROP FUNCTION IF EXISTS "orders_keep_cancelled_with_payment"();
DROP TRIGGER IF EXISTS "trg_payment_exceptions_verifiable_resolution" ON "payment_exceptions";
DROP FUNCTION IF EXISTS "payment_exceptions_verifiable_resolution"();
CREATE OR REPLACE FUNCTION "orders_block_fulfillment_without_stock"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."order_id" = NEW."id" AND e."status" = 'open' AND e."kind" = 'paid_without_stock') THEN
    RAISE EXCEPTION 'pedido % com pagamento recebido sem estoque alocado: expedição bloqueada até a resolução', NEW."number"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261009120000_payment_exception_guards';
COMMIT;
