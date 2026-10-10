-- R-38 — 4ª revisão do PR #8 (sobre 1cea344). Migration ADITIVA: 20261010, 20261011 e 20261012 NÃO são editadas (podem estar
-- aplicadas; o Prisma confere checksum). Corrige para frente:
--   1. OBRIGAÇÃO DURÁVEL dos efeitos de um pagamento ESTORNADO/CONTESTADO (`payments.refund_effects_due_at`): gravada pelo
--      PRÓPRIO BANCO (trigger) na mesma transação que muda o pagamento para refunded/chargeback — por qualquer caminho
--      (estorno local, evidência externa, webhook, polling, escritor direto). Só é cumprida depois de pedido, estoque,
--      exceções e cancelamento convergirem (serviço, idempotente); uma queda entre o commit do pagamento e o pedido, ou entre o
--      pedido e o estoque, deixa a obrigação pendente para o job. Nenhum POST; nada é inventado.
--   2. PROGRESSO do job de convergência (`payments.refund_sync_attempted_at`): cada pagamento tentado vai para o fim da fila —
--      trabalho já feito não fica elegível e uma falha recuperável não monopoliza o lote (continua visível).
--   3. SAÍDA CONFIRMADA (`payment_refunded_out`) sem dupla contagem possível: estornos concluídos do ledger SEM id comprovado
--      (legado do gateway, manual) podem ser a MESMA operação que um estorno aprovado observado no gateway — nada os associa
--      por valor/data, então só conta o MAIOR dos dois grupos (limite inferior comprovado). Valor informado pelo gateway maior
--      que o solicitado (inconclusivo) eleva a RESERVA (exposição, inalterada), nunca o dinheiro confirmado (usa o menor).
-- Rollback manual e fail-closed: docs/rollback/20261013120000_r38_refund_effects_obligation.down.sql (antes do da 20261012).

-- 1) obrigação durável + 2) fila justa
ALTER TABLE "payments"
  ADD COLUMN "refund_effects_due_at" TIMESTAMPTZ,
  ADD COLUMN "refund_sync_attempted_at" TIMESTAMPTZ;
CREATE INDEX "payments_refund_effects_due_idx" ON "payments" ("refund_effects_due_at") WHERE "refund_effects_due_at" IS NOT NULL;

CREATE OR REPLACE FUNCTION trg_payments_refund_effects_due() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IN ('refunded','chargeback') AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status") THEN
    NEW."refund_effects_due_at" := COALESCE(NEW."refund_effects_due_at", now());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "trg_payments_refund_effects_due" BEFORE INSERT OR UPDATE OF "status" ON "payments"
  FOR EACH ROW EXECUTE FUNCTION trg_payments_refund_effects_due();

-- dado HISTÓRICO: pagamento estornado/contestado cujo pedido não está estornado nem cancelado pode ter perdido os efeitos
-- (queda antes desta migration). A obrigação é reaberta (o serviço revalida a identidade: cobrança adicional, evento fora de
-- ordem e pedido de outro pagamento continuam sem efeito); auditado.
WITH reopened AS (
  UPDATE "payments" p SET "refund_effects_due_at" = now()
   WHERE p."status" IN ('refunded','chargeback') AND p."refund_effects_due_at" IS NULL
     AND EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = p."order_id" AND o."status" NOT IN ('refunded','cancelled'))
  RETURNING p."id", p."order_id", p."status"
)
INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "after")
SELECT 'system', 'payment.refund_effects_reopened', 'payment', r."id"::text,
       jsonb_build_object('orderId', r."order_id", 'status', r."status", 'migration', '20261013120000_r38_refund_effects_obligation')
  FROM reopened r;

-- 3) saída confirmada = concluídos com id COMPROVADO (menor entre solicitado e informado)
--                     + MAIOR entre {concluídos sem id comprovado} e {aprovados observados sem id no ledger nem associação antiga}
CREATE OR REPLACE FUNCTION "payment_refunded_out"(p_payment uuid) RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT ((SELECT COALESCE(SUM(LEAST(r."amount_cents", COALESCE(r."provider_amount_cents", r."amount_cents"))), 0) FROM "payment_refunds" r
            WHERE r."payment_id" = p_payment AND r."status" = 'succeeded' AND r."provider_refund_id" IS NOT NULL)
        + GREATEST(
            (SELECT COALESCE(SUM(LEAST(r."amount_cents", COALESCE(r."provider_amount_cents", r."amount_cents"))), 0) FROM "payment_refunds" r
              WHERE r."payment_id" = p_payment AND r."status" = 'succeeded' AND r."provider_refund_id" IS NULL),
            (SELECT COALESCE(SUM(o."amount_cents"), 0) FROM "provider_refund_observations" o
              WHERE o."payment_id" = p_payment AND o."status" = 'approved'
                AND NOT EXISTS (SELECT 1 FROM "payment_refunds" r WHERE r."payment_id" = p_payment
                                 AND (r."provider_refund_id" = o."provider_refund_id" OR r."legacy_provider_refund_id" = o."provider_refund_id")))))::integer
$$;

-- dado HISTÓRICO: pagamento que o agregado ANTIGO marcou como estornado por inteiro e que, pela saída confirmada, não está.
-- Não regride automaticamente (efeitos podem ter sido aplicados e o gateway pode ter avisado o total): fica auditado e
-- visível na prontidão (`refundedUnconfirmed`) para revisão humana.
INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "after")
SELECT 'system', 'payment.refunded_out_unconfirmed', 'payment', p."id"::text,
       jsonb_build_object('orderId', p."order_id", 'paidCents', p."amount_cents", 'confirmedOutCents', "payment_refunded_out"(p."id"), 'migration', '20261013120000_r38_refund_effects_obligation')
  FROM "payments" p
 WHERE p."status" = 'refunded' AND "payment_refunded_out"(p."id") < p."amount_cents"
   AND EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = p."id" AND t."kind" = 'refund' AND t."status_after" = 'refunded')
   AND NOT EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = p."id" AND t."kind" IN ('webhook','poll') AND t."status_after" = 'refunded');
