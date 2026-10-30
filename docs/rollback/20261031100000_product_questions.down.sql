-- ROLLBACK da migration 20261031100000_product_questions (perguntas públicas — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §12).
-- ORDEM: 0) primeiro DESLIGUE a chave "Mostrar perguntas na loja" (setting storefront.product_questions = false): some da loja sem apagar nada;
--        1) volte o CÓDIGO (git revert do merge + deploy) — o código novo sem esta tabela quebra a página do produto e o painel;
--        2) guarde as perguntas: pg_dump -t product_questions (backup do dia, R-04);
--        3) rode este arquivo com `psql -v ON_ERROR_STOP=1 -f`. Ele APAGA as perguntas e respostas. As conversas particulares que
--           nasceram de "Responder em particular" continuam no Atendimento (são support_cases; o vínculo daqui some).
-- Avisos por e-mail ainda não enviados destas perguntas são encerrados como falha conhecida (o código anterior não os monta).
-- Ensaiado num banco _test descartável: docs/evidence/produto-perguntas-pr2/rollback.log.
BEGIN;
UPDATE "notification_deliveries" SET "status" = 'failed', "last_error" = 'entity_missing', "updated_at" = now()
  WHERE "template" IN ('owner_product_question', 'product_question_answered', 'product_question_rejected') AND "status" <> 'sent';
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'product_feedback.moderate');
DELETE FROM "permissions" WHERE "code" = 'product_feedback.moderate';
DELETE FROM "settings" WHERE "key" = 'storefront.product_questions';
DROP TABLE IF EXISTS "product_questions";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261031100000_product_questions';
COMMIT;
