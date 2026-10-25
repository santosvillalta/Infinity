-- ROLLBACK da migration 20261029090000_portfolio (Trabalhos — docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §2.2).
-- ORDEM: 1) volte o CÓDIGO (git revert do merge + deploy) — o código novo sem estas tabelas quebra /manutencao e o início;
--        2) com trabalhos cadastrados: confirme o backup do dia (R-04) e copie a pasta portfolio/ do volume privado;
--        3) rode este arquivo. Ele APAGA o que o dono cadastrou. Os ARQUIVOS ficam no disco (este script não apaga arquivo).
-- Ensaiado num banco _test descartável: docs/evidence/trabalhos/rollback.log.
BEGIN;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'portfolio.write');
DELETE FROM "permissions" WHERE "code" = 'portfolio.write';
DROP TABLE IF EXISTS "portfolio_media";
DROP TABLE IF EXISTS "portfolio_cases";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261029090000_portfolio';
COMMIT;
