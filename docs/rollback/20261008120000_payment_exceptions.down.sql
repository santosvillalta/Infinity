-- ROLLBACK de 20261008120000_payment_exceptions (R-37). Manual, junto com o rollback do CÓDIGO, DEPOIS do rollback de
-- 20261009120000_payment_exception_guards e ANTES do rollback de 20261007120000_payment_creation_reconciliation.
-- FAIL-CLOSED: qualquer linha em payment_exceptions (aberta OU resolvida) é histórico de dinheiro recebido fora do fluxo
-- normal que o schema anterior não representa → o script ABORTA sem alterar nada. Faça backup antes.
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
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261009120000_payment_exception_guards' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261009120000_payment_exception_guards';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_exceptions") THEN
    RAISE EXCEPTION 'rollback recusado: há exceções de pagamento registradas (histórico financeiro) — o schema anterior não as representa';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "trg_orders_block_fulfillment_without_stock" ON "orders";
DROP FUNCTION IF EXISTS "orders_block_fulfillment_without_stock"();
DROP TABLE IF EXISTS "payment_exceptions";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261008120000_payment_exceptions';
COMMIT;
