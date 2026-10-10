-- R-38 — 3ª revisão do PR #8 (sobre b39a997). Migration ADITIVA: 20261010 e 20261011 NÃO são editadas (podem estar
-- aplicadas; o Prisma confere checksum). Corrige para frente:
--   1. EVIDÊNCIA EXTERNA PERSISTENTE (`provider_refund_observations`): todo estorno que o gateway lista para um pagamento fica
--      gravado por IDENTIDADE (id do gateway), com histórico de situação/valor. Teto, estado do pagamento e barreira de
--      cumprimento passam a usar a MESMA evidência (funções `payment_refund_exposure` e `payment_refunded_out`) — nada é
--      associado por valor/data e nenhum estorno local é inventado.
--   2. PROVENIÊNCIA DURÁVEL do id do estorno: `provider_refund_id_source` ('post_response' = devolvido na resposta ao NOSSO
--      POST, provado pela auditoria `refund.<estado>`). Invariante no banco: id de estorno no ledger ⇒ origem comprovada. Id
--      sem essa prova (conciliação antiga por valor/data, com QUALQUER código atual — o marcador `found_%` pode ter sido
--      sobrescrito por `query_*`/`not_listed_by_id`/`amount_mismatch`) é rebaixado a evidência (`legacy_provider_refund_id`).
--   3. VALOR DIVERGENTE no mesmo id: `provider_amount_cents` guarda o valor que o GATEWAY informou, separado do solicitado;
--      a exposição usa o maior; a divergência fica em revisão e bloqueia estorno novo no pagamento (serviço).
--   4. BARREIRA DE CUMPRIMENTO serializada com a reserva: a função trava o pagamento liquidante e é VOLÁTIL (relê o que foi
--      confirmado enquanto esperava); a reserva de estorno (INSERT/ativação no ledger) trava o mesmo pagamento no trigger.
-- Rollback manual e fail-closed: docs/rollback/20261012120000_r38_evidence_consistency.down.sql (antes do da 20261011).

-- 1) evidência externa
CREATE TABLE "provider_refund_observations" (
  "id"                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "payment_id"         UUID NOT NULL REFERENCES "payments"("id") ON DELETE RESTRICT,
  "provider_refund_id" TEXT NOT NULL CHECK (length("provider_refund_id") <= 64),
  "amount_cents"       INTEGER NOT NULL CHECK ("amount_cents" > 0),
  "status"             TEXT NOT NULL CHECK ("status" IN ('approved','in_process','rejected','cancelled','unrecognized')),
  "source"             TEXT NOT NULL CHECK (length("source") <= 30),
  "previous"           JSONB NOT NULL DEFAULT '[]'::jsonb,
  "first_seen_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "last_seen_at"       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "provider_refund_observations_uq" UNIQUE ("payment_id", "provider_refund_id")
);

-- 2) proveniência + valor informado pelo gateway
ALTER TABLE "payment_refunds"
  ADD COLUMN "provider_amount_cents" INTEGER CHECK ("provider_amount_cents" IS NULL OR "provider_amount_cents" > 0),
  ADD COLUMN "provider_refund_id_source" TEXT CHECK ("provider_refund_id_source" IS NULL OR "provider_refund_id_source" IN ('post_response'));

CREATE OR REPLACE FUNCTION "r38_demote_unproven_provider_ids"() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE r RECORD; n integer := 0;
BEGIN
  FOR r IN SELECT * FROM "payment_refunds" WHERE "provider_refund_id" IS NOT NULL AND "provider_refund_id_source" IS NULL LOOP
    IF EXISTS (SELECT 1 FROM "audit_logs" a WHERE a."action" IN ('refund.succeeded','refund.processing','refund.failed','refund.unknown')
         AND a."after"->>'refundId' = r."id"::text AND a."after"->>'providerRefundId' = r."provider_refund_id") THEN
      UPDATE "payment_refunds" SET "provider_refund_id_source" = 'post_response' WHERE "id" = r."id";
      CONTINUE;
    END IF;
    UPDATE "payment_refunds" SET "legacy_provider_refund_id" = COALESCE("legacy_provider_refund_id", r."provider_refund_id"), "provider_refund_id" = NULL,
      "review_reason" = COALESCE("review_reason", 'legacy_value_association'), "updated_at" = now() WHERE "id" = r."id";
    INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "before", "after")
    VALUES ('system', 'refund.legacy_identity_demoted', 'order', r."order_id"::text,
      jsonb_build_object('providerRefundId', r."provider_refund_id", 'status', r."status", 'lastReconcileCode', r."last_reconcile_code", 'reviewReason', r."review_reason",
        'legacyProviderRefundId', r."legacy_provider_refund_id"),
      jsonb_build_object('refundId', r."id", 'providerRefundId', NULL, 'legacyProviderRefundId', COALESCE(r."legacy_provider_refund_id", r."provider_refund_id"),
        'evidence', r."provider_refund_id", 'reason', 'id sem prova de ter vindo da resposta ao POST (proveniência durável)', 'migration', '20261012120000_r38_evidence_consistency'));
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
SELECT "r38_demote_unproven_provider_ids"();
-- (IS NOT NULL explícito: num CHECK, `NULL = 'x'` é desconhecido e passaria)
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_provider_id_proven" CHECK ("provider_refund_id" IS NULL OR ("provider_refund_id_source" IS NOT NULL AND "provider_refund_id_source" = 'post_response'));

-- 3) exposição e saída por IDENTIDADE (as mesmas para teto, estado e barreira)
--    exposição = linhas ativas do ledger (maior entre solicitado e informado) + estornos observados no gateway, fora os de
--    id já no ledger (só id COMPROVADO), exceto os comprovadamente não executados (recusado/cancelado)
CREATE OR REPLACE FUNCTION "payment_refund_exposure"(p_payment uuid) RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT (SELECT COALESCE(SUM(GREATEST(r."amount_cents", COALESCE(r."provider_amount_cents", 0))), 0) FROM "payment_refunds" r
           WHERE r."payment_id" = p_payment AND r."status" IN ('processing','succeeded','manual_pending','unknown'))::integer
       + (SELECT COALESCE(SUM(o."amount_cents"), 0) FROM "provider_refund_observations" o
           WHERE o."payment_id" = p_payment AND o."status" NOT IN ('rejected','cancelled')
             AND NOT EXISTS (SELECT 1 FROM "payment_refunds" r WHERE r."payment_id" = p_payment AND r."provider_refund_id" = o."provider_refund_id"))::integer
$$;
--    saída CONFIRMADA (estado do pagamento) = estornos concluídos do ledger + estornos APROVADOS observados sem linha no
--    ledger e sem associação antiga (id em evidência histórica não soma: poderia ser a mesma operação — estado conservador)
CREATE OR REPLACE FUNCTION "payment_refunded_out"(p_payment uuid) RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT (SELECT COALESCE(SUM(GREATEST(r."amount_cents", COALESCE(r."provider_amount_cents", 0))), 0) FROM "payment_refunds" r
           WHERE r."payment_id" = p_payment AND r."status" = 'succeeded')::integer
       + (SELECT COALESCE(SUM(o."amount_cents"), 0) FROM "provider_refund_observations" o
           WHERE o."payment_id" = p_payment AND o."status" = 'approved'
             AND NOT EXISTS (SELECT 1 FROM "payment_refunds" r WHERE r."payment_id" = p_payment
                              AND (r."provider_refund_id" = o."provider_refund_id" OR r."legacy_provider_refund_id" = o."provider_refund_id")))::integer
$$;

-- 4) barreira de cumprimento: mesma regra da 20261011 + evidência externa + serialização com a reserva
CREATE OR REPLACE FUNCTION "order_refund_fulfillment_block"(p_order uuid) RETURNS text LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_pay uuid; v_status text; v_paid int;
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
  -- serializa com a reserva de estorno (que trava o mesmo pagamento): quem chega depois espera e relê o que foi confirmado
  SELECT "status"::text, "amount_cents" INTO v_status, v_paid FROM "payments" WHERE "id" = v_pay FOR UPDATE;
  IF v_status IN ('refunded','chargeback') THEN RETURN 'payment_refunded'; END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "payment_id" = v_pay AND "status" = 'succeeded' AND "effects_applied_at" IS NULL) THEN RETURN 'refund_effects_pending'; END IF;
  IF "payment_refund_exposure"(v_pay) >= v_paid THEN RETURN 'possibly_fully_refunded'; END IF;
  RETURN NULL;
END $$;

-- 5) a reserva trava o pagamento (só ao CRIAR exposição: inserção ativa, ativação de linha inativa ou aumento de valor —
--    transições entre estados ativos não travam, para não inverter a ordem de lock da conciliação)
CREATE OR REPLACE FUNCTION trg_refunds_within_paid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_paid int; v_sum int;
BEGIN
  IF NEW.status IN ('processing','succeeded','manual_pending','unknown')
     AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('processing','succeeded','manual_pending','unknown') OR NEW.amount_cents > OLD.amount_cents) THEN
    SELECT amount_cents INTO v_paid FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  ELSE
    SELECT amount_cents INTO v_paid FROM payments WHERE id = NEW.payment_id;
  END IF;
  SELECT COALESCE(SUM(amount_cents),0) INTO v_sum FROM payment_refunds
   WHERE payment_id = NEW.payment_id AND status IN ('processing','succeeded','manual_pending','unknown') AND id <> NEW.id;
  IF NEW.status IN ('processing','succeeded','manual_pending','unknown') AND v_sum + NEW.amount_cents > v_paid THEN
    RAISE EXCEPTION 'Estorno ultrapassaria o valor pago (pago %, já estornado %, novo %)', v_paid, v_sum, NEW.amount_cents USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
