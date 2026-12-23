-- ROLLBACK da migration 20261222140000_guides (Guias para o Google — docs/03-funcionalidades/GUIAS.md).
-- Reverter só o código já basta (as tabelas ficam sem uso). Para tirar as tabelas: 1) cópia do banco; 2) EXPORTE `guides` (este arquivo APAGA os
-- textos que o dono escreveu); 3) pare app, worker e backup; 4) rode este arquivo; 5) `infinity-atualizar <commit antigo>` (ele RECUSA voltar o
-- código enquanto esta migration constar no banco). Nenhum produto, pedido ou dado de cliente muda.
-- Ensaiado ida, volta e ida num banco _test: tests/db/guides.test.ts.
BEGIN;
DROP TABLE "guide_old_slugs";
DROP TABLE "guides";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222140000_guides';
COMMIT;
