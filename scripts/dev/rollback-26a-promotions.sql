-- Rollback da migration 20261004120000_promotions_central (Etapa 26A.4). Remove SÓ o que ela criou.
-- Perde: origem do preço/promoção registrada nos itens vendidos depois dela, rascunhos (viram promoções inativas),
-- calendário manual. Nenhum preço, pedido ou promoção existente é apagado.
BEGIN;
DROP TABLE IF EXISTS "commercial_events";
DROP INDEX IF EXISTS "promotions_active_period_idx";
ALTER TABLE "promotions"
  DROP CONSTRAINT IF EXISTS "promotions_created_by_id_fkey",
  DROP CONSTRAINT IF EXISTS "promotions_version_chk",
  DROP CONSTRAINT IF EXISTS "promotions_description_chk",
  DROP CONSTRAINT IF EXISTS "promotions_origin_chk",
  DROP CONSTRAINT IF EXISTS "promotions_active_published_chk",
  DROP CONSTRAINT IF EXISTS "promotions_scope_category_chk",
  DROP CONSTRAINT IF EXISTS "promotions_period_chk",
  DROP CONSTRAINT IF EXISTS "promotions_value_chk",
  DROP COLUMN IF EXISTS "version",
  DROP COLUMN IF EXISTS "created_by_id",
  DROP COLUMN IF EXISTS "suggestion_type",
  DROP COLUMN IF EXISTS "origin",
  DROP COLUMN IF EXISTS "description",
  DROP COLUMN IF EXISTS "published_at";
DROP INDEX IF EXISTS "order_items_promotion_id_idx";
ALTER TABLE "order_items"
  DROP CONSTRAINT IF EXISTS "order_items_promotion_id_fkey",
  DROP CONSTRAINT IF EXISTS "order_items_regular_price_chk",
  DROP CONSTRAINT IF EXISTS "order_items_promotion_source_chk",
  DROP CONSTRAINT IF EXISTS "order_items_price_source_chk",
  DROP COLUMN IF EXISTS "regular_unit_price_cents",
  DROP COLUMN IF EXISTS "promotion_id",
  DROP COLUMN IF EXISTS "price_source";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261004120000_promotions_central';
COMMIT;
