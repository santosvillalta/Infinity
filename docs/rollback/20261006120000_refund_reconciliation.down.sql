-- ROLLBACK de 20261006120000_refund_reconciliation (26C.3). NÃO é aplicado automaticamente; é um procedimento manual,
-- junto com o rollback do CÓDIGO (versão anterior não conhece `unknown` nem as colunas novas).
-- Pré-condição (verificada abaixo): nenhum estorno em `unknown` — concilie antes ("Verificar situação no Mercado Pago").
-- Efeito: histórico financeiro preservado (id, valor, status, datas, auditoria); perdem-se só os METADADOS de conciliação
-- (provider_refund_id, tentativas, última/próxima verificação, último código). Faça backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261010120000_r38_financial_identity' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261010120000_r38_financial_identity';
  END IF;
  IF EXISTS (SELECT 1 FROM payment_refunds WHERE status = 'unknown') THEN
    RAISE EXCEPTION 'rollback recusado: há estornos com resultado desconhecido (unknown) — concilie antes';
  END IF;
END $$;

DROP INDEX IF EXISTS "payment_refunds_reconcile_idx";
DROP INDEX IF EXISTS "payment_refunds_provider_refund_uq";
ALTER TABLE "payment_refunds"
  DROP COLUMN IF EXISTS "last_reconcile_code",
  DROP COLUMN IF EXISTS "next_reconcile_at",
  DROP COLUMN IF EXISTS "last_reconciled_at",
  DROP COLUMN IF EXISTS "reconcile_attempts",
  DROP COLUMN IF EXISTS "provider_refund_id";
ALTER TABLE "payment_refunds" DROP CONSTRAINT IF EXISTS "payment_refunds_status_check";
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_status_check"
  CHECK ("status" IN ('processing','succeeded','failed','manual_pending'));

CREATE OR REPLACE FUNCTION trg_refunds_within_paid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_paid int; v_sum int;
BEGIN
  SELECT amount_cents INTO v_paid FROM payments WHERE id = NEW.payment_id;
  SELECT COALESCE(SUM(amount_cents),0) INTO v_sum FROM payment_refunds
   WHERE payment_id = NEW.payment_id AND status IN ('processing','succeeded','manual_pending') AND id <> NEW.id;
  IF NEW.status IN ('processing','succeeded','manual_pending') AND v_sum + NEW.amount_cents > v_paid THEN
    RAISE EXCEPTION 'Estorno ultrapassaria o valor pago (pago %, já estornado %, novo %)', v_paid, v_sum, NEW.amount_cents USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- libera o `prisma migrate deploy` para reaplicar a migration depois
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261006120000_refund_reconciliation';
COMMIT;
