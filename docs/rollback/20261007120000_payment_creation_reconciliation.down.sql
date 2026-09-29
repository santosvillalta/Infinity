-- ROLLBACK de 20261007120000_payment_creation_reconciliation (R-37). Manual, junto com o rollback do CÓDIGO.
-- Pré-condição (verificada abaixo): nenhuma tentativa de cobrança em `requesting`/`unknown` — concilie antes
-- ("Verificar situação no Mercado Pago" no pedido). Efeito: pagamentos e transações preservados; perdem-se só os metadados
-- da tentativa (estado de criação, chave, referência, conciliação). Tentativas `failed` continuam como linhas `pending` sem
-- id no gateway (o código anterior as teria apagado) — revise-as antes de reverter. Faça backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM payments WHERE creation_status IN ('requesting','unknown')) THEN
    RAISE EXCEPTION 'rollback recusado: há cobranças com resultado desconhecido — concilie antes';
  END IF;
END $$;
DROP INDEX IF EXISTS "payments_creation_reconcile_idx";
DROP INDEX IF EXISTS "payments_one_live_attempt_uq";
ALTER TABLE "payments"
  DROP COLUMN IF EXISTS "last_reconcile_code", DROP COLUMN IF EXISTS "next_reconcile_at", DROP COLUMN IF EXISTS "last_reconciled_at",
  DROP COLUMN IF EXISTS "reconcile_attempts", DROP COLUMN IF EXISTS "failure_code", DROP COLUMN IF EXISTS "external_reference",
  DROP COLUMN IF EXISTS "attempt_key", DROP COLUMN IF EXISTS "creation_status";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261007120000_payment_creation_reconciliation';
COMMIT;
