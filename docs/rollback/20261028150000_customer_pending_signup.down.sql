-- Rollback da migration 20261028150000_customer_pending_signup (R-99). Só depois que nenhuma imagem deste PR estiver
-- rodando — app E worker (o job diário escreve nestas colunas); a versão anterior não as lê. Apaga só a "senha do último
-- cadastro" (vale 60 min): nenhum outro dado. Conta nova ainda não confirmada continua confirmável pelo código (que leva a
-- senha); depois do prazo do código, pelo cadastro de novo ou por "Esqueci minha senha".
-- Atômico: rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
ALTER TABLE "customers" DROP COLUMN IF EXISTS "pending_signup_hash", DROP COLUMN IF EXISTS "pending_signup_until";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028150000_customer_pending_signup';
COMMIT;
