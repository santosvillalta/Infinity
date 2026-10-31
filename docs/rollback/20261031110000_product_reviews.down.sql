-- ROLLBACK da migration 20261031110000_product_reviews (avaliações — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §12).
-- ORDEM: 0) primeiro DESLIGUE a chave "Mostrar avaliações na loja" (setting storefront.product_reviews = false): somem da loja e do Google
--           (dados estruturados) sem apagar nada;
--        1) volte o CÓDIGO (git revert do merge + deploy) — o código novo sem esta tabela quebra a página do produto e o painel;
--        2) guarde as avaliações: pg_dump -t product_reviews (backup do dia, R-04);
--        3) rode este arquivo com `psql -v ON_ERROR_STOP=1 -f`. Ele APAGA as avaliações e respostas (saem da média e do Google juntas).
-- Avisos por e-mail ainda não enviados (convite para avaliar, texto oculto) são encerrados como falha conhecida.
-- Ensaiado num banco _test descartável: docs/evidence/produto-avaliacoes-pr3/rollback.log.
BEGIN;
UPDATE "notification_deliveries" SET "status" = 'failed', "last_error" = 'entity_missing', "updated_at" = now()
  WHERE "template" IN ('review_invite', 'review_text_hidden') AND "status" <> 'sent';
DELETE FROM "settings" WHERE "key" = 'storefront.product_reviews';
DROP TABLE IF EXISTS "product_reviews";
DROP FUNCTION IF EXISTS "product_reviews_rating_guard"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261031110000_product_reviews';
COMMIT;
