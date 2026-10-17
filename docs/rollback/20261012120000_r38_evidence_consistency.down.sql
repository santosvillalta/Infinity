-- ROLLBACK de 20261012120000_r38_evidence_consistency (R-38, 3ª revisão). Manual, junto com o rollback do CÓDIGO e ANTES do
-- rollback de 20261011 (sequência: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06; cada script recusa se o seguinte ainda está aplicado).
-- Com o pacote financeiro aplicado (20261028190000), o rollback dele vem ANTES deste: as views do Financeiro leem a evidência daqui.
-- FAIL-CLOSED: o código anterior não conhece a evidência externa persistente nem o valor informado pelo gateway — teto,
-- estado do pagamento e barreira voltariam a ignorar estornos do painel e divergências de valor. Se houver qualquer evidência
-- gravada, divergência ou id rebaixado por esta migration, o script ABORTA sem alterar nada. Requer drenagem. Backup antes.
BEGIN;
-- DRENAGEM: aplicação, webhooks e jobs PARADOS. Conservador: uma role sem pg_read_all_stats enxerga a sessão de OUTRA role
-- com backend_type NULO — conta também (nunca ignora uma conexão da aplicação).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "provider_refund_observations" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261013120000_r38_refund_effects_obligation' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261013120000_r38_refund_effects_obligation';
  END IF;
  -- pacote financeiro (docs/03-funcionalidades/PACOTE_FINANCEIRO.md §12): as views da 20261028190000 leem as funções e a tabela
  -- que este script derruba — o rollback delas (só views, nenhum dado) vem antes; nunca CASCADE (apagaria as views em silêncio)
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261028190000_finance_net_revenue' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261028190000_finance_net_revenue (docs/rollback/20261028190000_finance_net_revenue.down.sql) — as views do Financeiro leem a evidência desta migration';
  END IF;
  IF EXISTS (SELECT 1 FROM "provider_refund_observations") THEN
    RAISE EXCEPTION 'rollback recusado: há estornos do gateway gravados como evidência — o código anterior os ignoraria no teto, no estado do pagamento e na expedição';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "provider_amount_cents" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há valor informado pelo gateway (divergência ou confirmação) — o código anterior o perderia';
  END IF;
  IF EXISTS (SELECT 1 FROM "audit_logs" WHERE "action" = 'refund.legacy_identity_demoted' AND "after"->>'migration' = '20261012120000_r38_evidence_consistency') THEN
    RAISE EXCEPTION 'rollback recusado: esta migration rebaixou ids sem proveniência comprovada — o código anterior não distingue a origem';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION trg_refunds_within_paid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_paid int; v_sum int;
BEGIN
  SELECT amount_cents INTO v_paid FROM payments WHERE id = NEW.payment_id;
  SELECT COALESCE(SUM(amount_cents),0) INTO v_sum FROM payment_refunds
   WHERE payment_id = NEW.payment_id AND status IN ('processing','succeeded','manual_pending','unknown') AND id <> NEW.id;
  IF NEW.status IN ('processing','succeeded','manual_pending','unknown') AND v_sum + NEW.amount_cents > v_paid THEN
    RAISE EXCEPTION 'Estorno ultrapassaria o valor pago (pago %, já estornado %, novo %)', v_paid, v_sum, NEW.amount_cents USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION "order_refund_fulfillment_block"(p_order uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE v_pay uuid; v_status text; v_paid int; v_exposed int;
BEGIN
  SELECT "settled_payment_id" INTO v_pay FROM "orders" WHERE "id" = p_order;
  IF v_pay IS NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN (array_agg(p."id"))[1] END INTO v_pay FROM "payments" p WHERE p."order_id" = p_order
      AND (p."status" IN ('approved','partially_refunded','refunded','chargeback'))
      AND NOT EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."payment_id" = p."id" AND ((e."kind" = 'unmatched_provider_payment' AND e."detail"->>'reason' = 'order_already_paid') OR e."kind" = 'paid_on_cancelled_order'));
    IF v_pay IS NULL THEN
      IF EXISTS (SELECT 1 FROM "payments" p WHERE p."order_id" = p_order AND p."status" IN ('approved','partially_refunded','refunded','chargeback')) THEN RETURN 'ambiguous_payment'; END IF;
      RETURN NULL;
    END IF;
  END IF;
  SELECT "status"::text, "amount_cents" INTO v_status, v_paid FROM "payments" WHERE "id" = v_pay;
  IF v_status IN ('refunded','chargeback') THEN RETURN 'payment_refunded'; END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "payment_id" = v_pay AND "status" = 'succeeded' AND "effects_applied_at" IS NULL) THEN RETURN 'refund_effects_pending'; END IF;
  SELECT COALESCE(SUM("amount_cents"),0) INTO v_exposed FROM "payment_refunds" WHERE "payment_id" = v_pay AND "status" IN ('processing','succeeded','manual_pending','unknown');
  IF v_exposed >= v_paid THEN RETURN 'possibly_fully_refunded'; END IF;
  RETURN NULL;
END $$;
DROP FUNCTION IF EXISTS "payment_refunded_out"(uuid);
DROP FUNCTION IF EXISTS "payment_refund_exposure"(uuid);
ALTER TABLE "payment_refunds" DROP CONSTRAINT IF EXISTS "payment_refunds_provider_id_proven";
DROP FUNCTION IF EXISTS "r38_demote_unproven_provider_ids"();
ALTER TABLE "payment_refunds" DROP COLUMN "provider_refund_id_source", DROP COLUMN "provider_amount_cents";
DROP TABLE "provider_refund_observations";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261012120000_r38_evidence_consistency';
COMMIT;
