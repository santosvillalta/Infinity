-- ROLLBACK da migration 20261222140000_guides (Guias para o Google — docs/03-funcionalidades/GUIAS.md).
-- Voltar SÓ o código NÃO basta: o `infinity-atualizar` recusa um commit que não conhece uma migration que está no banco.
-- ESTE ARQUIVO APAGA os textos dos guias. Ordem:
--   1) cópia do banco;
--   2) exportar os guias:
--      infinity-compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only --column-inserts -t guides -t guide_old_slugs' > guias-antes-da-volta.sql
--   3) parar app, worker e backup;  4) rodar este arquivo;  5) `infinity-atualizar <commit antigo>`.
-- RESTAURAR depois de instalar de novo: a migration recria os 3 guias com os MESMOS identificadores, então o texto exportado volta
-- ATUALIZANDO essas linhas (UPDATE), não inserindo; só os guias que o dono criou (identificador novo) entram por INSERT.
-- Os textos gerais (`settings`, chave `guides.texts`) não são apagados. Nenhum produto, pedido ou dado de cliente muda.
-- Ensaiado ida, volta e ida num banco _test: tests/db/guides.test.ts.
BEGIN;
DROP TABLE "guide_old_slugs";
DROP TABLE "guides";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222140000_guides';
COMMIT;
