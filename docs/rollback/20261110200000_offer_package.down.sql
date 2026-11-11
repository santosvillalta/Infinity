-- ROLLBACK da migration 20261110200000_offer_package (R-216 — docs/03-funcionalidades/PESO_DO_PACOTE.md §5).
-- ORDEM: 1) volte o CÓDIGO (git revert do merge + deploy): o código novo lê as colunas;
--        2) rode este arquivo. O peso e as medidas de pacote preenchidos pelo dono SE PERDEM (o frete volta a usar unidade × pacote):
--           anote-os antes, se for voltar depois: SELECT id, label, package_weight_grams, package_height_mm, package_width_mm, package_length_mm FROM product_offers WHERE package_weight_grams IS NOT NULL;
-- Ensaiado num banco _test descartável: docs/evidence/peso-do-pacote/rollback.log.
BEGIN;
ALTER TABLE "product_offers" DROP CONSTRAINT IF EXISTS "product_offers_package_all_or_none";
ALTER TABLE "product_offers"
  DROP COLUMN IF EXISTS "package_weight_grams",
  DROP COLUMN IF EXISTS "package_height_mm",
  DROP COLUMN IF EXISTS "package_width_mm",
  DROP COLUMN IF EXISTS "package_length_mm";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261110200000_offer_package';
COMMIT;
