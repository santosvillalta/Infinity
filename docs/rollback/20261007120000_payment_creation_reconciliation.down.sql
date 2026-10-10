-- ROLLBACK de 20261007120000_payment_creation_reconciliation (R-37). Manual, junto com o rollback do CÓDIGO.
-- FAIL-CLOSED: o código anterior só entende pagamentos "à moda antiga" (sem tentativa, sem referência exclusiva, apagados
-- na falha, recusa ⇒ pedido cancelado). Se QUALQUER pagamento depender da semântica nova, o script ABORTA sem alterar nada —
-- nenhum histórico financeiro é convertido, apagado ou reinterpretado. Na prática: reverter só é possível antes de a nova
-- versão criar/conciliar qualquer cobrança. Faça backup antes.
-- Ordem: primeiro docs/rollback/20261008120000_payment_exceptions.down.sql (se aplicada).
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
  IF to_regclass('public.payment_exceptions') IS NOT NULL THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261008120000_payment_exceptions';
  END IF;
  -- tentativas criadas/conciliadas pela state machine nova (chave/referência da tentativa, estado ≠ created, conciliação)
  IF EXISTS (SELECT 1 FROM "payments" WHERE "creation_status" <> 'created' OR "attempt_key" IS NOT NULL OR "external_reference" IS NOT NULL
               OR "failure_code" IS NOT NULL OR "reconcile_attempts" > 0 OR "last_reconciled_at" IS NOT NULL OR "last_reconcile_code" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há pagamentos criados, conciliados ou com resultado desconhecido pela state machine nova (R-37)';
  END IF;
  -- recusa/expiração no gateway agora encerra só a TENTATIVA; o código antigo cancelaria esses pedidos por conta própria
  IF EXISTS (SELECT 1 FROM "payments" p JOIN "orders" o ON o."id" = p."order_id" WHERE p."status" IN ('rejected','cancelled') AND o."status" = 'awaiting_payment') THEN
    RAISE EXCEPTION 'rollback recusado: há pedidos aguardando pagamento com tentativa recusada/expirada (semântica nova)';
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
