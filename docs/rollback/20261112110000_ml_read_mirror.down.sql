-- ROLLBACK da migration 20261112110000_ml_read_mirror (Mercado Livre, Etapa 1, PR E1-b — MERCADO_LIVRE_INTEGRACAO.md §20).
-- ORDEM: 1) pare o serviço worker-ml (se já existir no servidor) e volte o CÓDIGO (git revert do merge + deploy);
--        2) rode este arquivo. Perde-se só o ESPELHO lido do ML (variações, pedidos do ML, cursores) e 5 colunas de dado externo
--           do anúncio — tudo se lê de novo do ML. channel_orders (Financeiro), estoque, pedidos da loja e dinheiro NÃO são tocados.
-- Recusa se a Etapa 2 já existir (marketplace_stock_effects).
-- Ensaiado num banco _test descartável: docs/evidence/ml-etapa1/rollback-b.log.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.marketplace_stock_effects') IS NOT NULL THEN
    RAISE EXCEPTION 'marketplace_stock_effects existe (Etapa 2): este rollback não vale — veja o documento';
  END IF;
END $$;
DROP TABLE IF EXISTS "marketplace_sync_state";
DROP TABLE IF EXISTS "marketplace_order_items";
DROP TABLE IF EXISTS "marketplace_orders";
DROP TABLE IF EXISTS "marketplace_listing_variants";
ALTER TABLE "marketplace_listings"
  DROP COLUMN IF EXISTS "has_variations",
  DROP COLUMN IF EXISTS "family_id",
  DROP COLUMN IF EXISTS "user_product_id",
  DROP COLUMN IF EXISTS "listing_type",
  DROP COLUMN IF EXISTS "logistic_type";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261112110000_ml_read_mirror';
COMMIT;
