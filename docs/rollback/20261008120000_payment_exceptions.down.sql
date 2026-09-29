-- ROLLBACK de 20261008120000_payment_exceptions (R-37). Manual, junto com o rollback do CÓDIGO, e ANTES do rollback de
-- 20261007120000_payment_creation_reconciliation.
-- FAIL-CLOSED: qualquer linha em payment_exceptions (aberta OU resolvida) é histórico de dinheiro recebido fora do fluxo
-- normal que o schema anterior não representa → o script ABORTA sem alterar nada. Faça backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "payment_exceptions") THEN
    RAISE EXCEPTION 'rollback recusado: há exceções de pagamento registradas (histórico financeiro) — o schema anterior não as representa';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "trg_orders_block_fulfillment_without_stock" ON "orders";
DROP FUNCTION IF EXISTS "orders_block_fulfillment_without_stock"();
DROP TABLE IF EXISTS "payment_exceptions";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261008120000_payment_exceptions';
COMMIT;
