-- ROLLBACK de 20261019120000_checkout_pro_dispute_close_validated (revisão do PR #9 sobre b800162). Manual, junto com o rollback
-- do CÓDIGO, e o PRIMEIRO da sequência (19 → 18 → 17 → 16 → 15 → … → 06; o de 20261018 recusa enquanto este estiver aplicado).
-- FAIL-CLOSED: recusa se existir observação com DISPUTA ABERTA (o código anterior encerraria a disputa com resposta divergente
-- ou retida e liberaria estorno novo). Restaura exatamente a função-guarda de 20261018. Requer drenagem. Backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "payments", "payment_refunds", "checkout_charge_observations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "checkout_charge_observations" WHERE "dispute_open") THEN
    RAISE EXCEPTION 'rollback recusado: há cobrança do Checkout Pro com disputa aberta — a versão anterior a encerraria sem cobrança validada';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION "checkout_charge_obs_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'checkout_charge_observation_delete_forbidden' USING ERRCODE = '23514'; END IF;
  -- identidade imutável; uma vez ligada a um pagamento, a ligação não muda nem some
  IF NEW."external_id" <> OLD."external_id" OR (OLD."payment_id" IS NOT NULL AND NEW."payment_id" IS DISTINCT FROM OLD."payment_id")
     OR (OLD."session_id" IS NOT NULL AND NEW."session_id" IS DISTINCT FROM OLD."session_id")
     OR (OLD."order_id" IS NOT NULL AND NEW."order_id" IS DISTINCT FROM OLD."order_id") THEN
    RAISE EXCEPTION 'checkout_charge_observation_identity_immutable' USING ERRCODE = '23514';
  END IF;
  -- atualidade: nunca uma consulta mais antiga sobre uma mais nova
  IF OLD."queried_at" IS NOT NULL AND (NEW."queried_at" IS NULL OR NEW."queried_at" < OLD."queried_at") THEN
    RAISE EXCEPTION 'checkout_charge_observation_stale' USING ERRCODE = '23514';
  END IF;
  IF OLD."provider_updated_at" IS NOT NULL AND NEW."provider_updated_at" IS NOT NULL AND NEW."provider_updated_at" < OLD."provider_updated_at" THEN
    RAISE EXCEPTION 'checkout_charge_observation_stale' USING ERRCODE = '23514';
  END IF;
  -- disputa: encerramento só com evidência válida e atual (mediação resolvida, status conhecido, data do provedor posterior)
  IF OLD."dispute_open" AND NOT NEW."dispute_open" AND NOT (
       OLD."dispute_kind" = 'in_mediation' AND NEW."provider_status" IN ('approved','refunded')
       AND NEW."provider_updated_at" IS NOT NULL AND OLD."dispute_provider_updated_at" IS NOT NULL
       AND NEW."provider_updated_at" > OLD."dispute_provider_updated_at") THEN
    RAISE EXCEPTION 'checkout_charge_dispute_close_unproven' USING ERRCODE = '23514';
  END IF;
  IF OLD."dispute_open" AND NEW."dispute_open" AND OLD."dispute_kind" = 'charged_back' AND NEW."dispute_kind" IS DISTINCT FROM 'charged_back' THEN
    RAISE EXCEPTION 'checkout_charge_dispute_downgrade' USING ERRCODE = '23514';
  END IF;
  -- retenção sobre pagamento ligado é persistente (revisão humana)
  IF OLD."payment_id" IS NOT NULL AND OLD."verdict" <> 'linked' AND NEW."verdict" = 'linked' THEN
    RAISE EXCEPTION 'checkout_charge_hold_sticky' USING ERRCODE = '23514';
  END IF;
  NEW."version" := OLD."version" + 1;
  RETURN NEW;
END $$;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261019120000_checkout_pro_dispute_close_validated';
COMMIT;
