-- R-38 — 6ª revisão do PR #8 (sobre 75e1dc1). Migration ADITIVA: 20261010–20261014 NÃO são editadas.
-- Problema: a prova da 20261014 aceitava uma TRANSAÇÃO de webhook/consulta com o status terminal — mas a transação só é gravada
-- quando o status MUDA (uma confirmação real de `refunded` sobre pagamento já `refunded` sem prova não deixava rastro) e a
-- ORIGEM é nominal (qualquer chamada interna com `source: "webhook"` a produzia, sem consulta ao gateway).
-- Correção:
--   1. `payment_provider_confirmations`: CONFIRMAÇÃO EFETIVAMENTE RECEBIDA do gateway (consulta real: webhook → GET, polling,
--      verificação de exceção, conciliação da criação), gravada sob lock (pedido → pagamento) só quando a resposta é da MESMA
--      cobrança (id externo revalidado), com o MESMO valor e o status terminal que o pagamento assumiu — mesmo SEM mudança de
--      status. Idempotente por (pagamento, cobrança, status): replay não duplica.
--   2. `payment_refund_effects_proven` passa a aceitar: saída confirmada por identidade ≥ pago, OU confirmação registrada para
--      o status/cobrança/valor atuais. Transação com origem nominal deixa de ser prova (status local, origem e payload nunca são).
-- Dado HISTÓRICO: nenhuma confirmação é inventada a partir de transações antigas (origem nominal). Obrigação pendente que só
-- tinha essa "prova" fica RETIDA (`unproven_refund`) até uma consulta real (verificação/polling/webhook) ou saída confirmada.
-- Rollback manual e fail-closed: docs/rollback/20261015120000_r38_provider_status_confirmation.down.sql (antes do da 14).

CREATE TABLE "payment_provider_confirmations" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "payment_id"   UUID NOT NULL REFERENCES "payments"("id") ON DELETE RESTRICT,
  "external_id"  TEXT NOT NULL CHECK (length("external_id") <= 64),
  "status"       TEXT NOT NULL CHECK ("status" IN ('refunded','chargeback')),
  "amount_cents" INTEGER NOT NULL CHECK ("amount_cents" > 0),
  "via"          TEXT NOT NULL CHECK ("via" IN ('webhook_query','poll_query','exception_verify','creation_reconcile')),
  "confirmed_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "payment_provider_confirmations_uq" UNIQUE ("payment_id", "external_id", "status")
);

CREATE OR REPLACE FUNCTION "payment_refund_effects_proven"(p_payment uuid) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (SELECT 1 FROM "payments" x WHERE x."id" = p_payment AND x."status" IN ('refunded','chargeback') AND (
    "payment_refunded_out"(x."id") >= x."amount_cents"
    OR EXISTS (SELECT 1 FROM "payment_provider_confirmations" c WHERE c."payment_id" = x."id" AND c."status" = x."status"::text
                 AND c."external_id" = x."external_id" AND c."amount_cents" = x."amount_cents")))
$$;
