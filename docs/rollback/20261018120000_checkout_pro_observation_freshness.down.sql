-- ROLLBACK de 20261018120000_checkout_pro_observation_freshness (revisão do PR #9). Manual, junto com o rollback do CÓDIGO,
-- executado logo DEPOIS do de 20261019 (sequência 19 → 18 → 17 → 16 → 15 → … → 06; recusa enquanto 20261019 estiver aplicada;
-- o de 20261017 recusa enquanto este estiver aplicado).
-- FAIL-CLOSED: recusa se existir QUALQUER observação de cobrança (o código anterior limparia disputa com status desconhecido,
-- aceitaria consulta antiga e permitiria estorno novo durante disputa) ou sessão que chegou — ou pode ter chegado — ao Mercado
-- Pago. Restaura exatamente a função de 20261017 e remove a barreira de estorno. Requer drenagem. Backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "checkout_sessions", "checkout_charge_observations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261019120000_checkout_pro_dispute_close_validated' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261019120000_checkout_pro_dispute_close_validated';
  END IF;
  IF EXISTS (SELECT 1 FROM "checkout_charge_observations") THEN
    RAISE EXCEPTION 'rollback recusado: há observações de cobrança do Checkout Pro — a versão anterior não preserva disputa nem atualidade';
  END IF;
  IF EXISTS (SELECT 1 FROM "checkout_sessions" WHERE "state" <> 'failed' OR "preference_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há sessões de Checkout Pro que chegaram (ou podem ter chegado) ao Mercado Pago';
  END IF;
END $$;
DROP TRIGGER "payment_refunds_block_disputed" ON "payment_refunds";
DROP FUNCTION "payment_refunds_block_disputed"();
CREATE OR REPLACE FUNCTION "checkout_charge_obs_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'checkout_charge_observation_delete_forbidden' USING ERRCODE = '23514'; END IF;
  -- identidade imutável; uma vez ligada a um pagamento, a ligação não muda nem some
  IF NEW."external_id" <> OLD."external_id" OR (OLD."payment_id" IS NOT NULL AND NEW."payment_id" IS DISTINCT FROM OLD."payment_id")
     OR (OLD."session_id" IS NOT NULL AND NEW."session_id" IS DISTINCT FROM OLD."session_id")
     OR (OLD."order_id" IS NOT NULL AND NEW."order_id" IS DISTINCT FROM OLD."order_id") THEN
    RAISE EXCEPTION 'checkout_charge_observation_identity_immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
ALTER TABLE "checkout_charge_observations" DROP CONSTRAINT "checkout_charge_obs_dispute_ck";
ALTER TABLE "checkout_charge_observations" DROP COLUMN "queried_at", DROP COLUMN "provider_updated_at", DROP COLUMN "version",
  DROP COLUMN "dispute_kind", DROP COLUMN "dispute_opened_at", DROP COLUMN "dispute_provider_updated_at";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261018120000_checkout_pro_observation_freshness';
COMMIT;
