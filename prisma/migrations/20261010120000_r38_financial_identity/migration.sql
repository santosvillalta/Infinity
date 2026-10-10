-- R-38 (revisão do Codex sobre 3f41054) — IDENTIDADE financeira, conclusão recuperável e legado conservador.
-- Migration ADITIVA: nenhuma linha é apagada; o histórico (status antigo, códigos, datas, auditoria) é preservado e a
-- proveniência de toda reclassificação fica gravada (coluna `legacy_status` + linha em `audit_logs`).
--   1. `orders.settled_payment_id`: o pagamento que LIQUIDOU o pedido. Ações por pedido (estorno, cancelamento, polling,
--      efeitos de estorno) usam essa identidade — nunca "o pagamento aprovado mais recente" nem orderId + status.
--   2. `payment_refunds.effects_applied_at`: `succeeded` com efeitos pendentes é uma OBRIGAÇÃO durável (job/webhook
--      completam pagamento/pedido/estoque/cancelamento sem nova operação financeira).
--   3. Exceções de pagamento únicas por (pagamento, tipo, cobrança externa): duas cobranças adicionais distintas da mesma
--      tentativa = duas exceções acionáveis; o mesmo evento repetido continua sendo uma só.
--   4. Legado tratado de forma conservadora (nunca "todo failed vira unknown", nunca confirmação externa inventada):
--      · `failed` AMBÍGUO (ausência na busca, status HTTP, erro genérico anterior à 26C.3, recusa atribuída por valor) volta
--        a RESERVAR o teto como `unknown` + `review_reason`; se o teto já foi reutilizado (não cabe), continua `failed` com
--        `review_reason = legacy_ambiguous_failed_overcommitted` (revisão operacional prioritária, nada é forçado);
--      · `failed` COMPROVADO (requisição que nem saiu, recusa do PRÓPRIO estorno pelo id devolvido no POST, cancelamento do
--        operador num estorno manual) fica como está;
--      · associação antiga por valor/data e `succeeded` sem id do gateway: status mantido (já reservam o teto) + revisão.
-- Rollback manual e fail-closed: docs/rollback/20261010120000_r38_financial_identity.down.sql.

-- 1) pagamento que liquidou o pedido
ALTER TABLE "orders" ADD COLUMN "settled_payment_id" UUID;
ALTER TABLE "orders" ADD CONSTRAINT "orders_settled_payment_id_fkey" FOREIGN KEY ("settled_payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$ BEGIN
  -- reaplicação depois de um rollback: as identidades preservadas pelo script de rollback voltam exatamente como eram
  IF to_regclass('public.r38_rollback_preserved_settlement') IS NOT NULL THEN
    UPDATE "orders" o SET "settled_payment_id" = r."settled_payment_id" FROM "r38_rollback_preserved_settlement" r WHERE r."order_id" = o."id";
    DROP TABLE "r38_rollback_preserved_settlement";
  END IF;
END $$;

-- backfill: só quando a identidade é INEQUÍVOCA — exatamente UM pagamento do pedido foi aprovado aqui (status atual ou
-- transação aprovada), descontadas as cobranças adicionais (`order_already_paid`) e o pagamento em pedido cancelado.
-- Mais de um candidato = legado ambíguo: fica NULO e as ações por pedido exigem o pagamento explícito (nada é escolhido por data).
WITH cand AS (
  SELECT p."order_id", p."id" FROM "payments" p
   WHERE (p."status" IN ('approved','partially_refunded') OR EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = p."id" AND t."status_after" IN ('approved','partially_refunded')))
     AND NOT EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."payment_id" = p."id"
                      AND ((e."kind" = 'unmatched_provider_payment' AND e."detail"->>'reason' = 'order_already_paid') OR e."kind" = 'paid_on_cancelled_order'))
), one AS (SELECT "order_id", (array_agg("id"))[1] AS "pid" FROM cand GROUP BY "order_id" HAVING count(*) = 1)
UPDATE "orders" o SET "settled_payment_id" = one."pid" FROM one
 WHERE o."id" = one."order_id" AND o."settled_payment_id" IS NULL AND o."status" NOT IN ('awaiting_payment','cancelled');

CREATE INDEX "orders_settled_payment_idx" ON "orders" ("settled_payment_id") WHERE "settled_payment_id" IS NOT NULL;

-- 2) obrigação durável de efeitos + proveniência/revisão
ALTER TABLE "payment_refunds"
  ADD COLUMN "effects_applied_at" TIMESTAMPTZ,
  ADD COLUMN "review_reason" TEXT CHECK ("review_reason" IS NULL OR length("review_reason") <= 60),
  ADD COLUMN "legacy_status" TEXT CHECK ("legacy_status" IS NULL OR "legacy_status" IN ('processing','succeeded','failed','manual_pending','unknown'));

-- `succeeded` legado cujos efeitos estão COERENTES com o ledger: obrigação já cumprida. Os demais ficam pendentes e o job os
-- completa (sem nova operação financeira, sem reenviar e-mail).
UPDATE "payment_refunds" r SET "effects_applied_at" = COALESCE(r."completed_at", r."updated_at")
 WHERE r."status" = 'succeeded' AND EXISTS (
   SELECT 1 FROM "payments" p WHERE p."id" = r."payment_id" AND (
     p."status" = 'chargeback'
     OR (p."status" = 'refunded' AND (SELECT COALESCE(SUM(x."amount_cents"),0) FROM "payment_refunds" x WHERE x."payment_id" = p."id" AND x."status" = 'succeeded') >= p."amount_cents")
     OR (p."status" = 'partially_refunded' AND (SELECT COALESCE(SUM(x."amount_cents"),0) FROM "payment_refunds" x WHERE x."payment_id" = p."id" AND x."status" = 'succeeded') < p."amount_cents")));
CREATE INDEX "payment_refunds_effects_pending_idx" ON "payment_refunds" ("completed_at") WHERE "status" = 'succeeded' AND "effects_applied_at" IS NULL;

-- 3) exceções: uma por (pagamento, tipo, cobrança externa)
ALTER TABLE "payment_exceptions" DROP CONSTRAINT "payment_exceptions_payment_kind_uq";
CREATE UNIQUE INDEX "payment_exceptions_payment_kind_charge_uq" ON "payment_exceptions" ("payment_id", "kind", (COALESCE("detail"->>'externalId', '')));

-- 4) legado conservador
DO $$
DECLARE r RECORD; v_paid INT; v_active INT; v_id_from_post BOOLEAN; v_proven BOOLEAN;
BEGIN
  -- 4a) failed AMBÍGUO → unknown (reserva) quando cabe no teto; senão failed + revisão prioritária. Ordem cronológica.
  FOR r IN SELECT * FROM "payment_refunds" WHERE "status" = 'failed' AND "mode" = 'gateway' ORDER BY "created_at", "id" LOOP
    -- o id do estorno veio da resposta ao NOSSO POST (auditado por `refund.<estado>` com o mesmo id)?
    v_id_from_post := r."provider_refund_id" IS NOT NULL AND EXISTS (SELECT 1 FROM "audit_logs" a
      WHERE a."action" IN ('refund.succeeded','refund.processing','refund.failed','refund.unknown')
        AND a."after"->>'refundId' = r."id"::text AND a."after"->>'providerRefundId' = r."provider_refund_id");
    v_proven := r."failure_code" LIKE 'not\_sent\_%' OR r."failure_code" = 'invalid_payment_id'
             OR (r."failure_code" IN ('provider_rejected','provider_cancelled') AND v_id_from_post);
    CONTINUE WHEN v_proven;
    SELECT "amount_cents" INTO v_paid FROM "payments" WHERE "id" = r."payment_id" FOR UPDATE;
    SELECT COALESCE(SUM("amount_cents"),0) INTO v_active FROM "payment_refunds"
     WHERE "payment_id" = r."payment_id" AND "status" IN ('processing','succeeded','manual_pending','unknown');
    IF v_active + r."amount_cents" <= v_paid THEN
      UPDATE "payment_refunds" SET "status" = 'unknown', "legacy_status" = 'failed', "review_reason" = 'legacy_ambiguous_failed',
        "last_reconcile_code" = 'legacy_reclassified', "next_reconcile_at" = now(), "updated_at" = now() WHERE "id" = r."id";
      INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "before", "after")
      VALUES ('system', 'refund.legacy_reclassified', 'order', r."order_id"::text,
        jsonb_build_object('status', 'failed', 'failureCode', r."failure_code", 'lastReconcileCode', r."last_reconcile_code", 'providerRefundId', r."provider_refund_id"),
        jsonb_build_object('refundId', r."id", 'paymentId', r."payment_id", 'amountCents', r."amount_cents", 'status', 'unknown', 'reviewReason', 'legacy_ambiguous_failed', 'migration', '20261010120000_r38_financial_identity'));
    ELSE
      UPDATE "payment_refunds" SET "review_reason" = 'legacy_ambiguous_failed_overcommitted', "legacy_status" = 'failed', "updated_at" = now() WHERE "id" = r."id";
      INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "before", "after")
      VALUES ('system', 'refund.legacy_review_required', 'order', r."order_id"::text,
        jsonb_build_object('status', 'failed', 'failureCode', r."failure_code", 'lastReconcileCode', r."last_reconcile_code"),
        jsonb_build_object('refundId', r."id", 'paymentId', r."payment_id", 'amountCents', r."amount_cents", 'paidCents', v_paid, 'activeCents', v_active,
          'reviewReason', 'legacy_ambiguous_failed_overcommitted', 'migration', '20261010120000_r38_financial_identity'));
    END IF;
  END LOOP;

  -- 4b) id do gateway atribuído pela conciliação ANTIGA (casamento por valor/data) em linha ainda reservada/concluída: mantém o
  --     status (o valor já conta no teto) e marca para revisão — o id pode ser de outro estorno (painel, mesmo valor)
  FOR r IN SELECT * FROM "payment_refunds" WHERE "mode" = 'gateway' AND "provider_refund_id" IS NOT NULL AND "review_reason" IS NULL
             AND "status" IN ('succeeded','processing') AND "last_reconcile_code" LIKE 'found\_%' LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM "audit_logs" a WHERE a."action" IN ('refund.succeeded','refund.processing','refund.failed','refund.unknown')
      AND a."after"->>'refundId' = r."id"::text AND a."after"->>'providerRefundId' = r."provider_refund_id");
    UPDATE "payment_refunds" SET "review_reason" = 'legacy_value_association', "updated_at" = now() WHERE "id" = r."id";
    INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "after")
    VALUES ('system', 'refund.legacy_review_required', 'order', r."order_id"::text,
      jsonb_build_object('refundId', r."id", 'status', r."status", 'providerRefundId', r."provider_refund_id", 'reviewReason', 'legacy_value_association', 'migration', '20261010120000_r38_financial_identity'));
  END LOOP;

  -- 4c) `succeeded` pelo contrato antigo ("retornou = concluiu") sem id do estorno no gateway: mantém (conta no teto) + revisão
  UPDATE "payment_refunds" SET "review_reason" = 'legacy_succeeded_without_provider_id'
   WHERE "mode" = 'gateway' AND "status" = 'succeeded' AND "provider_refund_id" IS NULL AND "review_reason" IS NULL;
END $$;
CREATE INDEX "payment_refunds_review_idx" ON "payment_refunds" ("review_reason") WHERE "review_reason" IS NOT NULL;
