-- Checkout Pro — revisão do PR #9 sobre b800162. Migration ADITIVA (só substitui a função-guarda; nenhuma coluna, nenhum dado):
-- o encerramento AUTOMÁTICO de disputa passa a exigir, além da evidência atual (20261018), cobrança VALIDADA — observação
-- anterior e nova com veredito `linked`. Resposta divergente (valor, conta, ambiente, identidade, meio, moeda, conflito) ou
-- retenção persistente mantêm `dispute_open`, logo o bloqueio de expedição e de estorno novo (`payment_refunds_block_disputed`).
-- Rollback (fail-closed): docs/rollback/20261019120000_checkout_pro_dispute_close_validated.down.sql (antes do de 20261018).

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
  -- (20261019) e só sobre cobrança VALIDADA: a observação anterior e a nova precisam estar `linked` — resposta divergente
  -- (`held_*`) ou retenção persistente nunca encerram a disputa (nem liberam estorno novo)
  IF OLD."dispute_open" AND NOT NEW."dispute_open" AND NOT (
       OLD."verdict" = 'linked' AND NEW."verdict" = 'linked'
       AND OLD."dispute_kind" = 'in_mediation' AND NEW."provider_status" IN ('approved','refunded')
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
