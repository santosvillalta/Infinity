-- ROLLBACK de 20261013120000_r38_refund_effects_obligation (R-38, 4ª revisão). Manual, junto com o rollback do CÓDIGO e ANTES
-- do rollback de 20261012 (sequência: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06; cada script recusa se o seguinte ainda está
-- aplicado). FAIL-CLOSED — o código anterior:
--   · não conhece a obrigação durável dos efeitos de pagamento estornado/contestado: obrigação PENDENTE seria perdida
--     (pedido pago com pagamento estornado, estoque não devolvido) ⇒ recusa se houver alguma;
--   · somaria estorno concluído sem id comprovado + estorno observado no gateway que pode ser a MESMA operação (ou o valor
--     maior informado pelo gateway) como dinheiro confirmado ⇒ recusa se, para algum pagamento ainda não estornado por
--     inteiro, a saída antiga diferir da atual (o job antigo o marcaria como estornado e devolveria estoque).
-- Requer drenagem. Backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "provider_refund_observations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261014120000_r38_refund_effects_guard' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261014120000_r38_refund_effects_guard';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" WHERE "refund_effects_due_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há efeitos de estorno/contestação pendentes (pedido/estoque) — o código anterior não os concluiria';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" p WHERE p."status" IN ('approved','partially_refunded') AND "payment_refunded_out"(p."id") <>
       ((SELECT COALESCE(SUM(GREATEST(r."amount_cents", COALESCE(r."provider_amount_cents", 0))), 0) FROM "payment_refunds" r
          WHERE r."payment_id" = p."id" AND r."status" = 'succeeded')
      + (SELECT COALESCE(SUM(o."amount_cents"), 0) FROM "provider_refund_observations" o
          WHERE o."payment_id" = p."id" AND o."status" = 'approved'
            AND NOT EXISTS (SELECT 1 FROM "payment_refunds" r WHERE r."payment_id" = p."id"
                             AND (r."provider_refund_id" = o."provider_refund_id" OR r."legacy_provider_refund_id" = o."provider_refund_id"))))) THEN
    RAISE EXCEPTION 'rollback recusado: há pagamento cuja saída confirmada seria contada em dobro pela regra anterior (estorno sem id comprovado × estorno observado, ou valor informado maior)';
  END IF;
END $$;
-- saída confirmada da 20261012
CREATE OR REPLACE FUNCTION "payment_refunded_out"(p_payment uuid) RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT (SELECT COALESCE(SUM(GREATEST(r."amount_cents", COALESCE(r."provider_amount_cents", 0))), 0) FROM "payment_refunds" r
           WHERE r."payment_id" = p_payment AND r."status" = 'succeeded')::integer
       + (SELECT COALESCE(SUM(o."amount_cents"), 0) FROM "provider_refund_observations" o
           WHERE o."payment_id" = p_payment AND o."status" = 'approved'
             AND NOT EXISTS (SELECT 1 FROM "payment_refunds" r WHERE r."payment_id" = p_payment
                              AND (r."provider_refund_id" = o."provider_refund_id" OR r."legacy_provider_refund_id" = o."provider_refund_id")))::integer
$$;
DROP TRIGGER IF EXISTS "trg_payments_refund_effects_due" ON "payments";
DROP FUNCTION IF EXISTS trg_payments_refund_effects_due();
DROP INDEX IF EXISTS "payments_refund_effects_due_idx";
ALTER TABLE "payments" DROP COLUMN "refund_sync_attempted_at", DROP COLUMN "refund_effects_due_at";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261013120000_r38_refund_effects_obligation';
COMMIT;
