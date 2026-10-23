-- LGPD, PR-L3 (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15): "Seus dados e privacidade" em Minha conta. ADITIVA.
-- 1) account_deletion_requests: a exclusão pedida pela conta, com carência de 7 dias (D-4). Sem dado pessoal: a conta, as datas, o
--    SHA-256 do token do link de cancelar e os motivos de recusa (números de pedido/conversa, como a auditoria do PR-L2). No máximo UMA
--    pendente por conta (índice único parcial: clique duplo e duas abas viram uma só).
-- 2) customer_email_changes: a troca de e-mail com código nos dois endereços. `new_email` só enquanto a troca está pendente (destino do
--    código) e, depois de concluída, `old_email` + `new_email` só nos 7 dias do "não fui eu" (o job os apaga depois; a anonimização apaga a linha).
-- 3) as listas fechadas de finalidade dos códigos e das tentativas erradas (R-88) ganham as quatro finalidades da conta (`data_export`
--    entrou na revisão do #103: a migration foi editada no lugar, nunca esteve na main) e `login` (do PR do
--    Google M-1, 20261028210000, que entra antes — repetir aqui não muda nada).
-- Rollback: docs/rollback/20261028210500_privacy_account.down.sql (recusa com exclusão pendente ou "não fui eu" válido, salvo confirmo_perda).
CREATE TABLE "account_deletion_requests" (
  "id"                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id"       UUID NOT NULL REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status"            TEXT NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'cancelled', 'done', 'blocked')),
  "requested_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "execute_after"     TIMESTAMPTZ NOT NULL,
  "cancel_token_hash" CHAR(64) NOT NULL,
  "finished_at"       TIMESTAMPTZ,
  "cancelled_via"     TEXT CHECK ("cancelled_via" IN ('conta', 'link')),
  "block_reasons"     TEXT[] NOT NULL DEFAULT '{}',
  "tombstone_id"      UUID,
  CHECK ("execute_after" > "requested_at"),
  CHECK (("status" = 'pending') = ("finished_at" IS NULL))
);
CREATE UNIQUE INDEX "account_deletion_requests_cancel_token_hash_key" ON "account_deletion_requests"("cancel_token_hash");
CREATE UNIQUE INDEX "account_deletion_requests_one_pending" ON "account_deletion_requests"("customer_id") WHERE "status" = 'pending';
CREATE INDEX "account_deletion_requests_status_execute_after_idx" ON "account_deletion_requests"("status", "execute_after");

CREATE TABLE "customer_email_changes" (
  "id"                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id"       UUID NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "status"            TEXT NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'done', 'reverted', 'contested', 'expired')),
  "new_email"         TEXT CHECK ("new_email" IS NULL OR ("new_email" = lower("new_email") AND length("new_email") BETWEEN 3 AND 254)),
  "old_email"         TEXT CHECK ("old_email" IS NULL OR ("old_email" = lower("old_email") AND length("old_email") BETWEEN 3 AND 254)),
  "created_at"        TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at"        TIMESTAMPTZ NOT NULL,
  "done_at"           TIMESTAMPTZ,
  "revert_token_hash" CHAR(64),
  "revert_until"      TIMESTAMPTZ,
  "reverted_at"       TIMESTAMPTZ
);
CREATE UNIQUE INDEX "customer_email_changes_revert_token_hash_key" ON "customer_email_changes"("revert_token_hash");
CREATE INDEX "customer_email_changes_customer_id_created_at_idx" ON "customer_email_changes"("customer_id", "created_at");

ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset','quote_access','quote_list','account_delete','email_change_current','email_change_new','data_export'));
ALTER TABLE "access_code_failures" DROP CONSTRAINT IF EXISTS "access_code_failures_purpose_check";
ALTER TABLE "access_code_failures" ADD CONSTRAINT "access_code_failures_purpose_check"
  CHECK ("purpose" IN ('order_lookup','verify_email','password_reset','quote_access','quote_list','login','account_delete','email_change_current','email_change_new','data_export'));
