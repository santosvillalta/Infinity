-- ROLLBACK de 20261011120000_r38_review_guards (R-38, 2ª revisão). Manual, junto com o rollback do CÓDIGO e ANTES do rollback
-- de 20261010 (sequência: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06; cada script recusa se o seguinte ainda está aplicado).
-- FAIL-CLOSED: o código anterior trata `provider_refund_id` como identidade sem distinguir associação antiga por valor e não
-- conhece a barreira de cumprimento. Se houver id histórico rebaixado (só evidência), reverter o devolveria — ou o perderia —
-- ⇒ o script ABORTA sem alterar nada. Requer drenagem (aplicação, webhooks e jobs parados). Faça backup antes.
BEGIN;
-- DRENAGEM (R-38, 2ª revisão): o rollback só roda com a aplicação, os webhooks e os jobs PARADOS. Qualquer outra sessão
-- conectada a este banco = escritor possível com o código de uma das duas versões ⇒ recusa antes de alterar qualquer coisa.
DO $$ BEGIN
  -- (3ª revisão) conservador: uma role sem pg_read_all_stats enxerga a sessão de OUTRA role com backend_type NULO — conta também
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "shipments" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261012120000_r38_evidence_consistency' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261012120000_r38_evidence_consistency';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "legacy_provider_refund_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há ids históricos rebaixados a evidência (associação antiga por valor) — o código anterior os trataria como identidade';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "status" = 'succeeded' AND "effects_applied_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há estornos concluídos com efeitos pendentes — rode o job reconcile-refunds antes';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "trg_shipments_block_fulfillment_refund" ON "shipments";
DROP FUNCTION IF EXISTS "shipments_block_fulfillment_refund"();
DROP TRIGGER IF EXISTS "trg_orders_block_fulfillment_refund" ON "orders";
DROP FUNCTION IF EXISTS "orders_block_fulfillment_refund"();
DROP FUNCTION IF EXISTS "order_refund_fulfillment_block"(uuid);
DROP FUNCTION IF EXISTS "r38_reopen_incomplete_refund_effects"();
ALTER TABLE "payment_refunds" DROP COLUMN "legacy_provider_refund_id";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261011120000_r38_review_guards';
COMMIT;
