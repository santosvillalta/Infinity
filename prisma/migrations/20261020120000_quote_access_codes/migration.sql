-- SEC-01 — consulta pública de ORÇAMENTO com código no e-mail (o mesmo mecanismo da consulta de pedido sem conta). ADITIVA.
-- Antes, número sequencial + e-mail bastavam para ver, aceitar e recusar um orçamento. Agora o código de uso único
-- (customer_access_codes) fica preso ao orçamento, como o de pedido fica preso ao pedido.
-- Nada existente muda de significado: linhas antigas continuam válidas em todos os CHECKs (quote_id nulo, purpose antigo).
-- Rollback: scripts/dev/rollback-sec01.sql (apaga só os códigos 'quote_access', remove a coluna e volta o CHECK de purpose).

ALTER TABLE "customer_access_codes" ADD COLUMN "quote_id" UUID REFERENCES "quotes"("id") ON DELETE CASCADE;

ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset','quote_access'));
-- código de orçamento sempre preso a UM orçamento (e nunca a um pedido); outras finalidades nunca têm orçamento
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_quote_check"
  CHECK (("purpose" = 'quote_access') = ("quote_id" IS NOT NULL));
CREATE INDEX "customer_access_codes_quote_id_idx" ON "customer_access_codes"("quote_id");
