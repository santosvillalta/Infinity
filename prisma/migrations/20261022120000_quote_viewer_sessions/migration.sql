-- SEC-01B — consulta de orçamentos SÓ pelo e-mail (sem número). ADITIVA; nada existente muda de significado.
-- 1) nova finalidade de código `quote_list`: preso ao E-MAIL (sem pedido nem orçamento — os CHECKs de order_id/quote_id
--    continuam valendo: para ela os dois são nulos).
-- 2) sessão de consulta por e-mail: token aleatório só no cookie httpOnly; aqui só o SHA-256. Revogável, com prazo.
-- 3) índice em quotes(email): a lista busca pelo e-mail atual do orçamento.
-- Rollback: scripts/dev/rollback-sec01b.sql (só depois que nenhuma imagem deste PR estiver atendendo).
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset','quote_access','quote_list'));

CREATE TABLE "quote_viewer_sessions" (
  "id"         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "email"      TEXT NOT NULL CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254),
  "token_hash" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "revoked_at" TIMESTAMPTZ,
  CHECK ("expires_at" > "created_at")
);
CREATE UNIQUE INDEX "quote_viewer_sessions_token_hash_key" ON "quote_viewer_sessions"("token_hash");
CREATE INDEX "quote_viewer_sessions_email_idx" ON "quote_viewer_sessions"("email");
CREATE INDEX "quotes_email_idx" ON "quotes"("email");
