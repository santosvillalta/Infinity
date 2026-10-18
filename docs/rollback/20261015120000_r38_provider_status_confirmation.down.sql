-- ROLLBACK de 20261015120000_r38_provider_status_confirmation (R-38, 6ª revisão). Manual, junto com o rollback do CÓDIGO e
-- ANTES do rollback de 20261014 (sequência: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06; cada script recusa se o seguinte
-- ainda está aplicado). FAIL-CLOSED — a prova anterior aceitava transação de origem NOMINAL e perderia as confirmações reais:
-- recusa com qualquer confirmação gravada ou obrigação de efeitos pendente/retida. Requer drenagem. Backup antes.
-- Para descer até a 20261012 ou antes com o pacote financeiro aplicado (20261028190000), desfaça-o primeiro
-- (docs/rollback/20261028190000_finance_net_revenue.down.sql; só views): a 20261012 recusa enquanto ele estiver aplicado.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "provider_refund_observations", "payment_provider_confirmations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "payment_provider_confirmations") THEN
    RAISE EXCEPTION 'rollback recusado: há confirmações reais do gateway gravadas — a versão anterior não as representa (a prova voltaria a aceitar origem nominal)';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" WHERE "refund_effects_due_at" IS NOT NULL OR "refund_effects_hold" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há obrigação de efeitos de estorno/contestação pendente ou retida — a prova anterior aceitaria origem nominal';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION "payment_refund_effects_proven"(p_payment uuid) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (SELECT 1 FROM "payments" x WHERE x."id" = p_payment AND x."status" IN ('refunded','chargeback') AND (
    "payment_refunded_out"(x."id") >= x."amount_cents"
    OR EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = x."id" AND t."kind" IN ('webhook','poll') AND t."status_after" = x."status")))
$$;
DROP TABLE "payment_provider_confirmations";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261015120000_r38_provider_status_confirmation';
COMMIT;
