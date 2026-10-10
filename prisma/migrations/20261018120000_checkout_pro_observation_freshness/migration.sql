-- Checkout Pro — revisão independente do PR #9 (sobre 60fe798). Migration ADITIVA: ATUALIDADE das observações de cobrança,
-- disputa persistente e bloqueio de estorno NOVO durante disputa. Nada existente é apagado.
--   * cada observação carrega quando a CONSULTA começou (`queried_at`) e o `date_last_updated` do provedor; uma consulta mais
--     antiga nunca substitui uma mais nova (o serviço ignora; o trigger recusa);
--   * `version` incrementa a cada gravação: quem aplica o status confere, sob o lock do pedido, que a observação ainda é a que
--     registrou — retenção mais nova vence o trabalhador antigo (sem lock durante a chamada externa);
--   * disputa só é encerrada por evidência VÁLIDA E ATUAL: mediação (`in_mediation`) resolvida com status conhecido
--     (`approved`/`refunded`) e `date_last_updated` posterior ao da última evidência de disputa. Contestação (`charged_back`)
--     não encerra automaticamente (K4). Status desconhecido nunca encerra;
--   * cobrança LIGADA a pagamento que passou a RETIDA não volta a "ligada" sozinha (revisão humana);
--   * `payment_refunds`: nenhum estorno NOVO para pagamento com disputa registrada (2ª barreira; a 1ª é `requestRefund`).
-- Rollback (fail-closed): docs/rollback/20261018120000_checkout_pro_observation_freshness.down.sql (antes do de 20261017).

ALTER TABLE "checkout_charge_observations"
  ADD COLUMN "queried_at"                  TIMESTAMPTZ,
  ADD COLUMN "provider_updated_at"         TIMESTAMPTZ,
  ADD COLUMN "version"                     INTEGER NOT NULL DEFAULT 1 CHECK ("version" >= 1),
  ADD COLUMN "dispute_kind"                TEXT CHECK ("dispute_kind" IS NULL OR "dispute_kind" IN ('in_mediation','charged_back')),
  ADD COLUMN "dispute_opened_at"           TIMESTAMPTZ,
  ADD COLUMN "dispute_provider_updated_at" TIMESTAMPTZ;
-- linhas anteriores (só bancos de teste/homologação): disputa aberta ganha o tipo pelo status observado
UPDATE "checkout_charge_observations" SET "dispute_kind" = CASE WHEN "provider_status" = 'charged_back' THEN 'charged_back' ELSE 'in_mediation' END,
  "dispute_opened_at" = COALESCE("dispute_opened_at", "last_observed_at") WHERE "dispute_open";
ALTER TABLE "checkout_charge_observations" ADD CONSTRAINT "checkout_charge_obs_dispute_ck" CHECK (NOT "dispute_open" OR "dispute_kind" IS NOT NULL);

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

-- 2ª barreira: nenhum estorno NOVO (gateway ou manual) para pagamento com disputa registrada. Única inserção em payment_refunds
-- é a decisão de `requestRefund` (sob lock do pedido); conciliação e replay atualizam linhas existentes e não passam aqui.
CREATE FUNCTION "payment_refunds_block_disputed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "checkout_charge_observations" o WHERE o."payment_id" = NEW."payment_id" AND o."dispute_open") THEN
    RAISE EXCEPTION 'refund_blocked_provider_dispute' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "payment_refunds_block_disputed" BEFORE INSERT ON "payment_refunds" FOR EACH ROW EXECUTE FUNCTION "payment_refunds_block_disputed"();
