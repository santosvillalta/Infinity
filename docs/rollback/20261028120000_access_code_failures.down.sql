-- R-88: desfaz 20261028120000_access_code_failures. Rodar SÓ depois de reverter o código que lê e grava a tabela.
-- Perde apenas a contagem de tentativas erradas de código (o teto volta a ser só por código e por IP). Nenhum outro dado muda.
DROP TABLE IF EXISTS "access_code_failures";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028120000_access_code_failures';
