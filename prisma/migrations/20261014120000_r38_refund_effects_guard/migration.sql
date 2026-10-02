-- R-38 — 5ª revisão do PR #8 (sobre 4988802). Migration ADITIVA: 20261010–20261013 NÃO são editadas (podem estar aplicadas;
-- o Prisma confere checksum). Corrige para frente a obrigação durável dos efeitos de pagamento estornado/contestado:
--   1. QUARENTENA: efeito só com PROVA de que o dinheiro saiu por inteiro (`payment_refund_effects_proven`): saída confirmada
--      por identidade ≥ valor pago, OU o próprio gateway informou a situação terminal (transação de webhook/consulta com o mesmo
--      status). Estornado só pelo agregado ANTIGO (dupla contagem possível) fica com a obrigação PENDENTE e retida
--      (`refund_effects_hold = 'unproven_refund'`): nada de pedido estornado, cancelamento concluído ou estoque devolvido;
--      o pagamento não regride e o que já foi aplicado não é desfeito. A revisão (auditoria/prontidão) e a barreira continuam.
--   2. VERSÃO da obrigação (`refund_effects_version`): toda mudança para refunded/chargeback (inclusive refunded → chargeback)
--      e toda reabertura incrementam a versão; o serviço só dá a obrigação por cumprida/descartada com a MESMA versão e o MESMO
--      status que leu — um trabalhador antigo nunca confirma a obrigação atual sem cumprir os efeitos dela.
--   3. RETENÇÃO explícita (`refund_effects_hold`): pendência por prova insuficiente, identidade ambígua, status alterado ou
--      pedido em estado que não permite o efeito — visível na prontidão e distinta de conclusão/descarte legítimo.
--   4. RECUPERAÇÃO HISTÓRICA além do status do pedido (`order_refund_stock_pending`): pedido JÁ estornado cuja mercadoria não
--      saiu e cujo estoque não voltou (reserva ativa, ou consumida sem movimento de retorno) — queda antes desta migration entre
--      o pedido e o estoque. A obrigação é reaberta (auditada) e só o job a cumpre, uma vez; mercadoria expedida não volta.
-- Rollback manual e fail-closed: docs/rollback/20261014120000_r38_refund_effects_guard.down.sql (antes do da 20261013).

ALTER TABLE "payments"
  ADD COLUMN "refund_effects_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "refund_effects_hold" TEXT CHECK ("refund_effects_hold" IS NULL OR "refund_effects_hold" IN ('unproven_refund','ambiguous_identity','status_changed','order_blocked'));

-- 2) a mudança de status ABRE uma obrigação NOVA (instante, versão e retenção zerada) — antes o COALESCE mantinha a anterior
CREATE OR REPLACE FUNCTION trg_payments_refund_effects_due() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IN ('refunded','chargeback') AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status") THEN
    NEW."refund_effects_due_at" := now();
    NEW."refund_effects_version" := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE COALESCE(OLD."refund_effects_version", 0) + 1 END;
    NEW."refund_effects_hold" := NULL;
  END IF;
  RETURN NEW;
END $$;

-- 1) prova suficiente para aplicar os efeitos de um pagamento estornado/contestado
CREATE OR REPLACE FUNCTION "payment_refund_effects_proven"(p_payment uuid) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (SELECT 1 FROM "payments" x WHERE x."id" = p_payment AND x."status" IN ('refunded','chargeback') AND (
    "payment_refunded_out"(x."id") >= x."amount_cents"
    OR EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = x."id" AND t."kind" IN ('webhook','poll') AND t."status_after" = x."status")))
$$;

-- 4) estoque de pedido estornado ainda não devolvido (mercadoria que não saiu)
CREATE OR REPLACE FUNCTION "order_refund_stock_pending"(p_order uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = p_order AND o."status" = 'refunded'
      AND o."shipped_at" IS NULL AND o."delivered_at" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "shipments" s WHERE s."order_id" = o."id" AND (s."status" IN ('posted','in_transit','delivered','returned','lost') OR s."posted_at" IS NOT NULL))
      AND EXISTS (SELECT 1 FROM "stock_reservations" r WHERE r."order_id" = o."id" AND (r."status" = 'active'
            OR (r."status" = 'consumed' AND NOT EXISTS (SELECT 1 FROM "inventory_movements" m WHERE m."reference_type" = 'stock_reservation'
                  AND m."reference_id" = r."id" AND m."type" = 'cancellation')))))
$$;

-- dado HISTÓRICO (item 4): pagamento RESPONSÁVEL estornado/contestado, pedido já estornado e estoque não devolvido. Responsável =
-- o que liquidou o pedido; legado sem identidade só com UM candidato aprovado aqui (fora cobrança adicional/pedido cancelado).
WITH reopened AS (
  UPDATE "payments" p SET "refund_effects_due_at" = now(), "refund_effects_version" = p."refund_effects_version" + 1, "refund_effects_hold" = NULL
   WHERE p."status" IN ('refunded','chargeback')
     AND EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = p."order_id" AND "order_refund_stock_pending"(o."id")
       AND (o."settled_payment_id" = p."id" OR (o."settled_payment_id" IS NULL AND (
         SELECT count(*) FROM "payments" c WHERE c."order_id" = o."id"
           AND (c."status" IN ('approved','partially_refunded') OR EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = c."id" AND t."status_after" IN ('approved','partially_refunded')))
           AND NOT EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."payment_id" = c."id" AND ((e."kind" = 'unmatched_provider_payment' AND e."detail"->>'reason' = 'order_already_paid') OR e."kind" = 'paid_on_cancelled_order'))
         ) = 1 AND EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."payment_id" = p."id" AND t."status_after" IN ('approved','partially_refunded')))))
  RETURNING p."id", p."order_id", p."status"
)
INSERT INTO "audit_logs" ("actor_type", "action", "entity_type", "entity_id", "after")
SELECT 'system', 'payment.refund_effects_reopened', 'payment', r."id"::text,
       jsonb_build_object('orderId', r."order_id", 'status', r."status", 'reason', 'order_refunded_stock_pending', 'migration', '20261014120000_r38_refund_effects_guard')
  FROM reopened r;

-- obrigações já pendentes (reabertas pela 20261013) passam a ter versão — o serviço decide prova/retenção ao executá-las
UPDATE "payments" SET "refund_effects_version" = 1 WHERE "refund_effects_due_at" IS NOT NULL AND "refund_effects_version" = 0;
