-- ROLLBACK de 20261017120000_checkout_pro_charges (Checkout Pro, 2ª entrega). Manual, junto com o rollback do CÓDIGO, e o
-- logo DEPOIS do de 20261018 (sequência: 18 → 17 → 16 → 15 → … → 06; recusa enquanto 20261018 estiver aplicada; o de 20261016
-- recusa enquanto este estiver aplicado).
-- FAIL-CLOSED: recusa se existir QUALQUER cobrança de sessão (pagamento ligado ou observação) ou sessão que chegou — ou pode ter
-- chegado — ao Mercado Pago (estado diferente de `failed`, ou com preferência): o código anterior não acompanha cobranças de
-- sessão (dinheiro possivelmente recebido ficaria sem dono). Restaura exatamente os objetos de 20261016 e o índice da R-37.
-- Requer drenagem. Backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "shipments", "checkout_sessions", "checkout_charge_observations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261018120000_checkout_pro_observation_freshness' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261018120000_checkout_pro_observation_freshness';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" WHERE "checkout_session_id" IS NOT NULL) OR EXISTS (SELECT 1 FROM "checkout_charge_observations") THEN
    RAISE EXCEPTION 'rollback recusado: há cobranças de sessão do Checkout Pro registradas — a versão anterior não as acompanha';
  END IF;
  IF EXISTS (SELECT 1 FROM "checkout_sessions" WHERE "state" <> 'failed' OR "preference_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há sessões de Checkout Pro que chegaram (ou podem ter chegado) ao Mercado Pago — a versão anterior não acompanharia as cobranças';
  END IF;
END $$;
-- 6) barreiras de expedição
DROP TRIGGER "trg_shipments_block_fulfillment_checkout_charge" ON "shipments";
DROP FUNCTION "shipments_block_fulfillment_checkout_charge"();
DROP TRIGGER "trg_orders_block_fulfillment_checkout_charge" ON "orders";
DROP FUNCTION "orders_block_fulfillment_checkout_charge"();
DROP FUNCTION "checkout_charge_fulfillment_block"(uuid);
-- 5) observações
DROP TABLE "checkout_charge_observations";
DROP FUNCTION "checkout_charge_obs_guard"();
-- 4) colunas da sessão e máquina de estados de 20261016
DROP INDEX "checkout_sessions_discovery_idx";
ALTER TABLE "checkout_sessions" DROP COLUMN "next_discovery_at", DROP COLUMN "last_discovered_at", DROP COLUMN "discovery_attempts",
  DROP COLUMN "last_discovery_code", DROP COLUMN "expire_requested_at", DROP COLUMN "expire_request_code";
CREATE OR REPLACE FUNCTION "checkout_session_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."order_id" <> OLD."order_id" OR NEW."gateway" <> OLD."gateway" OR NEW."amount_cents" <> OLD."amount_cents"
     OR NEW."methods" <> OLD."methods" OR NEW."idempotency_key" <> OLD."idempotency_key" OR NEW."external_reference" <> OLD."external_reference"
     OR NEW."expected_environment" <> OLD."expected_environment" OR NEW."expected_account_id" <> OLD."expected_account_id"
     OR NEW."term_ends_at" <> OLD."term_ends_at" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'checkout_session_identity_immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD."preference_id" IS NOT NULL AND NEW."preference_id" IS DISTINCT FROM OLD."preference_id" THEN
    RAISE EXCEPTION 'checkout_session_preference_immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW."state" <> OLD."state" AND NOT (
       (OLD."state" = 'creating'     AND NEW."state" IN ('open','unknown','failed','env_mismatch'))
    OR (OLD."state" = 'unknown'      AND NEW."state" IN ('open','env_mismatch'))
    OR (OLD."state" = 'open'         AND NEW."state" IN ('term_elapsed','closed_proven'))
    OR (OLD."state" = 'term_elapsed' AND NEW."state" = 'closed_proven')
    OR (OLD."state" = 'env_mismatch' AND NEW."state" = 'closed_proven')) THEN
    RAISE EXCEPTION 'checkout_session_invalid_transition % -> %', OLD."state", NEW."state" USING ERRCODE = '23514';
  END IF;
  NEW."updated_at" := now();
  RETURN NEW;
END $$;
-- 3) trava sessão × cobrança direta de 20261016
CREATE OR REPLACE FUNCTION "payment_blocked_by_checkout_session"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "orders" WHERE "id" = NEW."order_id" FOR UPDATE;
  IF EXISTS (SELECT 1 FROM "checkout_sessions" s WHERE s."order_id" = NEW."order_id"
       AND s."state" IN ('creating','open','term_elapsed','unknown','env_mismatch')) THEN
    RAISE EXCEPTION 'payment_blocked_by_checkout_session' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
-- 2) índice da R-37 com o predicado original
DROP INDEX "payments_one_live_attempt_uq";
CREATE UNIQUE INDEX "payments_one_live_attempt_uq" ON "payments" ("order_id")
  WHERE "creation_status" IN ('requesting','unknown')
     OR ("creation_status" = 'created' AND "status" IN ('pending','in_analysis','approved'));
-- 1) vínculo cobrança × sessão
DROP TRIGGER "payment_checkout_charge_guard" ON "payments";
DROP FUNCTION "payment_checkout_charge_guard"();
ALTER TABLE "payments" DROP CONSTRAINT "payments_checkout_charge_ck";
DROP INDEX "payments_checkout_session_id_idx";
ALTER TABLE "payments" DROP COLUMN "checkout_session_id";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261017120000_checkout_pro_charges';
COMMIT;
