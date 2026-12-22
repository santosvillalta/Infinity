-- ROLLBACK da migration 20261222120000_product_videos (Arq 52 — docs/03-funcionalidades/VIDEO_NO_PRODUTO.md §8).
-- A migration é ADITIVA (só cria a tabela): nenhum dado antigo muda, então voltar é seguro.
-- ORDEM:
--   1) Para só esconder o vídeo da loja, NÃO precisa disto: remova os vídeos no painel (Produto › Fotos › Vídeos) ou volte o código.
--   2) Para voltar o código a um commit ANTERIOR a esta migration: backup, `infinity-compose stop app worker backup` (o app novo lê esta
--      tabela), rode este arquivo, depois `infinity-atualizar <commit antigo>`.
-- Os ARQUIVOS (`product-videos/...` no armazenamento privado) NÃO são apagados por este arquivo: ficam no disco, sem uso (apague à mão depois
-- de conferir, ou deixe para quando a migration voltar). Os vídeos do produto são do dono (arquivos dele): exporte antes se quiser guardá-los.
-- Ensaiado (ida, volta e ida) num banco _test descartável: docs/evidence/arq52-video-produto/rollback.txt.
BEGIN;
DROP TABLE IF EXISTS "product_videos";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222120000_product_videos';
COMMIT;
