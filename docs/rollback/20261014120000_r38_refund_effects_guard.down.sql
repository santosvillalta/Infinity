-- ROLLBACK de 20261014120000_r38_refund_effects_guard (R-38, 5ª revisão). Manual, junto com o rollback do CÓDIGO e ANTES do
-- rollback de 20261013 (sequência: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06; cada script recusa se o seguinte ainda está
-- aplicado). FAIL-CLOSED — o código anterior aplicaria os efeitos pelo status antigo (sem prova) e confirmaria a obrigação
-- atual a partir de uma leitura antiga: recusa com QUALQUER obrigação de efeitos pendente (retida ou não). Requer drenagem.
-- Backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "provider_refund_observations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261015120000_r38_provider_status_confirmation' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261015120000_r38_provider_status_confirmation';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" WHERE "refund_effects_due_at" IS NOT NULL OR "refund_effects_hold" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há obrigação de efeitos de estorno/contestação pendente ou retida (prova insuficiente, identidade ambígua, status alterado) — o código anterior a aplicaria sem prova ou a confirmaria por leitura antiga';
  END IF;
END $$;
-- trigger da 20261013 (mantém o instante já gravado)
CREATE OR REPLACE FUNCTION trg_payments_refund_effects_due() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IN ('refunded','chargeback') AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status") THEN
    NEW."refund_effects_due_at" := COALESCE(NEW."refund_effects_due_at", now());
  END IF;
  RETURN NEW;
END $$;
DROP FUNCTION IF EXISTS "order_refund_stock_pending"(uuid);
DROP FUNCTION IF EXISTS "payment_refund_effects_proven"(uuid);
ALTER TABLE "payments" DROP COLUMN "refund_effects_hold", DROP COLUMN "refund_effects_version";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261014120000_r38_refund_effects_guard';
COMMIT;
