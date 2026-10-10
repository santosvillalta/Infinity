-- R-38 — 2ª revisão independente do PR #8 (sobre 2d47634). Migration CORRETIVA e aditiva: a 20261010 NÃO é editada (pode já
-- estar aplicada em bancos de desenvolvimento/CI e o Prisma confere o checksum de migration aplicada); tudo que ela fez de
-- forma insuficiente é corrigido AQUI, sem apagar histórico:
--   1. IDENTIDADE CONFIÁVEL × EVIDÊNCIA HISTÓRICA: id do gateway atribuído pela conciliação antiga (por valor/data) deixa de
--      ser identidade. O valor original vai para `legacy_provider_refund_id` (preservado, auditado) e `provider_refund_id`
--      fica só com o que veio da resposta ao NOSSO POST (ou de uma conciliação POR ESSE id). Sem identidade, a linha nunca é
--      confirmada nem liberada pela associação antiga, e o estorno externo volta a contar no teto (sem deduplicar exposição).
--   2. OBRIGAÇÃO DE EFEITOS: a 20261010 marcou como cumprida a obrigação de `succeeded` olhando só o PAGAMENTO. A função
--      `r38_reopen_incomplete_refund_effects()` reabre (efeitos = NULL) toda obrigação cujo pedido/estoque/cancelamento ainda
--      não convergiu; o job `reconcile-refunds` completa sem nova operação financeira e sem reenviar aviso. Reutilizável no
--      procedimento de reparo (docs/HANDOFF_26C.md §R-38 "Procedimento de reparo").
--   3. BARREIRA DE CUMPRIMENTO no banco: pedido cujo pagamento LIQUIDANTE está (ou pode estar) estornado por inteiro, ou tem
--      estorno concluído com efeitos pendentes, não vai para preparação/envio e não tem expedição postada — também para
--      escritores diretos (SQL). Cobrança adicional não liquidante nunca bloqueia nem afeta o pedido legítimo.
-- Rollback manual e fail-closed: docs/rollback/20261011120000_r38_review_guards.down.sql (antes do da 20261010).

-- 1) proveniência dos ids históricos
ALTER TABLE "payment_refunds" ADD COLUMN "legacy_provider_refund_id" TEXT CHECK ("legacy_provider_refund_id" IS NULL OR length("legacy_provider_refund_id") <= 64);

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT * FROM "payment_refunds" WHERE "provider_refund_id" IS NOT NULL AND "mode" = 'gateway'
             AND ("review_reason" = 'legacy_value_association' OR ("legacy_status" = 'failed' AND "review_reason" LIKE 'legacy\_ambiguous\_failed%')) LOOP
    -- id que veio da resposta ao NOSSO POST continua identidade (auditado por `refund.<estado>` com o mesmo id)
    CONTINUE WHEN EXISTS (SELECT 1 FROM "audit_logs" a WHERE a."action" IN ('refund.succeeded','refund.processing','refund.failed','refund.unknown')
      AND a."after"->>'refundId' = r."id"::text AND a."after"->>'providerRefundId' = r."provider_refund_id");
    UPDATE "payment_refunds" SET "legacy_provider_refund_id" = r."provider_refund_id", "provider_refund_id" = NULL, "updated_at" = now() WHERE "id" = r."id";
    INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "before", "after")
    VALUES ('system', 'refund.legacy_identity_demoted', 'order', r."order_id"::text,
      jsonb_build_object('providerRefundId', r."provider_refund_id", 'status', r."status", 'reviewReason', r."review_reason"),
      jsonb_build_object('refundId', r."id", 'providerRefundId', NULL, 'legacyProviderRefundId', r."provider_refund_id",
        'reason', 'id atribuído por valor/data na conciliação antiga não é identidade comprovada', 'migration', '20261011120000_r38_review_guards'));
  END LOOP;
END $$;

-- 2) obrigação de efeitos: reabre o que não convergiu (pagamento, pedido, estoque, cancelamento)
CREATE OR REPLACE FUNCTION "r38_reopen_incomplete_refund_effects"() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE r RECORD; n integer := 0; v_sum integer; v_left boolean; v_reason text;
BEGIN
  FOR r IN SELECT x.*, p."status"::text AS pay_status, p."amount_cents" AS paid, o."status"::text AS order_status, o."settled_payment_id",
                  o."shipped_at", o."delivered_at"
             FROM "payment_refunds" x JOIN "payments" p ON p."id" = x."payment_id" JOIN "orders" o ON o."id" = x."order_id"
            WHERE x."status" = 'succeeded' AND x."effects_applied_at" IS NOT NULL LOOP
    v_reason := NULL;
    SELECT COALESCE(SUM("amount_cents"),0) INTO v_sum FROM "payment_refunds" WHERE "payment_id" = r."payment_id" AND "status" = 'succeeded';
    -- pagamento incoerente com o ledger
    IF r.pay_status NOT IN ('refunded','chargeback') AND v_sum >= r.paid THEN v_reason := 'payment_status';
    ELSIF r.pay_status = 'approved' AND v_sum > 0 THEN v_reason := 'payment_status';
    END IF;
    -- pedido/estoque/cancelamento: só pelo pagamento LIQUIDANTE (legado sem identidade: a reparação decide pelo candidato único)
    IF v_reason IS NULL AND (r."settled_payment_id" = r."payment_id" OR r."settled_payment_id" IS NULL) AND (r.pay_status IN ('refunded','chargeback') OR v_sum >= r.paid) THEN
      v_left := r."shipped_at" IS NOT NULL OR r."delivered_at" IS NOT NULL OR r.order_status IN ('shipped','delivered')
        OR EXISTS (SELECT 1 FROM "shipments" s WHERE s."order_id" = r."order_id" AND (s."status" IN ('posted','in_transit','delivered','returned','lost') OR s."posted_at" IS NOT NULL));
      IF r.order_status IN ('paid','preparing','shipped','delivered') AND r."settled_payment_id" = r."payment_id" THEN v_reason := 'order_status';
      ELSIF NOT v_left AND EXISTS (SELECT 1 FROM "stock_reservations" sr WHERE sr."order_id" = r."order_id"
              AND (sr."status" = 'active' OR (sr."status" = 'consumed' AND NOT EXISTS (SELECT 1 FROM "inventory_movements" m
                   WHERE m."reference_type" = 'stock_reservation' AND m."reference_id" = sr."id" AND m."type" = 'cancellation')))) THEN v_reason := 'stock';
      ELSIF EXISTS (SELECT 1 FROM "after_sales_requests" a WHERE a."order_id" = r."order_id" AND a."type" = 'cancel' AND a."status" = 'approved'
              AND EXISTS (SELECT 1 FROM "payment_refunds" y WHERE y."after_sales_request_id" = a."id" AND y."status" = 'succeeded')) THEN v_reason := 'cancellation';
      END IF;
    END IF;
    CONTINUE WHEN v_reason IS NULL;
    UPDATE "payment_refunds" SET "effects_applied_at" = NULL WHERE "id" = r."id";
    INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "before", "after")
    VALUES ('system', 'refund.effects_reopened', 'order', r."order_id"::text, jsonb_build_object('effectsAppliedAt', r."effects_applied_at"),
      jsonb_build_object('refundId', r."id", 'paymentId', r."payment_id", 'reason', v_reason, 'paymentStatus', r.pay_status, 'orderStatus', r.order_status));
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
SELECT "r38_reopen_incomplete_refund_effects"();

-- 3) barreira de cumprimento (pagamento liquidante possivelmente estornado por inteiro ou com efeitos de estorno pendentes)
CREATE OR REPLACE FUNCTION "order_refund_fulfillment_block"(p_order uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE v_pay uuid; v_status text; v_paid int; v_exposed int;
BEGIN
  SELECT "settled_payment_id" INTO v_pay FROM "orders" WHERE "id" = p_order;
  IF v_pay IS NULL THEN
    -- legado sem identidade: só um candidato inequívoco (fora cobranças adicionais / pedido cancelado); ambíguo = bloqueia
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

CREATE FUNCTION "orders_block_fulfillment_refund"() RETURNS trigger AS $$
DECLARE v text;
BEGIN
  v := "order_refund_fulfillment_block"(NEW."id");
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'pedido %: expedição bloqueada — estorno do pagamento ainda não convergiu (%)', NEW."number", v USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_orders_block_fulfillment_refund" BEFORE UPDATE OF "status" ON "orders"
  -- pedido CANCELADO tem regra própria (trg_orders_keep_cancelled_with_payment: nunca reabre) — mensagem específica preservada
  FOR EACH ROW WHEN (NEW."status" IN ('preparing','shipped') AND NEW."status" IS DISTINCT FROM OLD."status" AND OLD."status" <> 'cancelled')
  EXECUTE FUNCTION "orders_block_fulfillment_refund"();

CREATE FUNCTION "shipments_block_fulfillment_refund"() RETURNS trigger AS $$
DECLARE v text; v_was_left boolean;
BEGIN
  IF NOT (NEW."status" IN ('posted','in_transit','delivered','returned','lost') OR NEW."posted_at" IS NOT NULL) THEN RETURN NEW; END IF;
  v_was_left := TG_OP = 'UPDATE' AND (OLD."status" IN ('posted','in_transit','delivered','returned','lost') OR OLD."posted_at" IS NOT NULL);
  IF v_was_left THEN RETURN NEW; END IF;                     -- a mercadoria já tinha saído: atualização de rastreio segue
  v := "order_refund_fulfillment_block"(NEW."order_id");
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'expedição bloqueada — estorno do pagamento do pedido ainda não convergiu (%)', v USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_shipments_block_fulfillment_refund" BEFORE INSERT OR UPDATE OF "status", "posted_at" ON "shipments"
  FOR EACH ROW EXECUTE FUNCTION "shipments_block_fulfillment_refund"();
