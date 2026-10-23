-- Rollback da migration 20261028210000_google_login_code (M-1 do "Entrar com o Google"; LOGIN_GOOGLE.md §10). Normalmente NÃO é
-- preciso: com a chave do Google desligada (o padrão) nenhuma linha `login` nasce, e o código anterior não grava essa finalidade.
-- Use só DEPOIS de reverter o código. EFEITO: apaga as tentativas erradas de `login` (só HMAC do e-mail; a janela é de 24 h) e volta
-- a lista de finalidades de antes. Atômico: rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
DELETE FROM "access_code_failures" WHERE "purpose" = 'login';
ALTER TABLE "access_code_failures" DROP CONSTRAINT IF EXISTS "access_code_failures_purpose_check";
ALTER TABLE "access_code_failures" ADD CONSTRAINT "access_code_failures_purpose_check"
  CHECK ("purpose" IN ('order_lookup', 'verify_email', 'password_reset', 'quote_access', 'quote_list'));
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028210000_google_login_code';
COMMIT;
