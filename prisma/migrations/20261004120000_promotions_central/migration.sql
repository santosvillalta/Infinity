-- Etapa 26A.4 — Central de promoções. ADITIVA: só colunas novas (nulas ou com default), CHECKs, 1 tabela e índices.
-- Nada é apagado; nenhum preço muda. Rollback: scripts/dev/rollback-26a-promotions.sql
--  1) order_items: de onde veio o preço de cada item (e qual promoção). Histórico fica NULL = "não registrado" (nada inventado).
--  2) promotions: rascunho/publicação/origem/autor/versão. Rascunho = is_active=false e published_at NULL → o preço NÃO muda
--     (o resolvedor já ignora promoção inativa). Promoções existentes = publicadas na criação.
--  3) commercial_events: calendário comercial MANUAL (datas do sistema são calculadas no código, config/promotions.ts).

ALTER TABLE "order_items"
  ADD COLUMN "price_source" TEXT,
  ADD COLUMN "promotion_id" UUID,
  ADD COLUMN "regular_unit_price_cents" INTEGER;
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_price_source_chk" CHECK ("price_source" IS NULL OR "price_source" IN ('promotion','tier','wholesale','promo_price','regular','quote')),
  ADD CONSTRAINT "order_items_promotion_source_chk" CHECK ("promotion_id" IS NULL OR "price_source" = 'promotion'),
  ADD CONSTRAINT "order_items_regular_price_chk" CHECK ("regular_unit_price_cents" IS NULL OR "regular_unit_price_cents" >= 0),
  -- histórico de venda não some: promoção com venda registrada não pode ser apagada
  ADD CONSTRAINT "order_items_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "order_items_promotion_id_idx" ON "order_items"("promotion_id") WHERE "promotion_id" IS NOT NULL;

ALTER TABLE "promotions"
  ADD COLUMN "published_at" TIMESTAMPTZ,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "suggestion_type" TEXT,
  ADD COLUMN "created_by_id" UUID,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
UPDATE "promotions" SET "published_at" = "created_at" WHERE "published_at" IS NULL;
ALTER TABLE "promotions"
  ADD CONSTRAINT "promotions_value_chk" CHECK ("value" > 0 AND ("type" <> 'percent' OR "value" <= 90)),
  ADD CONSTRAINT "promotions_period_chk" CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at"),
  ADD CONSTRAINT "promotions_scope_category_chk" CHECK ("scope" <> 'category' OR "category_id" IS NOT NULL),
  -- promoção ativa precisa estar publicada (rascunho nunca vale para o cliente)
  ADD CONSTRAINT "promotions_active_published_chk" CHECK (NOT "is_active" OR "published_at" IS NOT NULL),
  ADD CONSTRAINT "promotions_origin_chk" CHECK ("origin" IN ('manual','suggestion')),
  ADD CONSTRAINT "promotions_description_chk" CHECK ("description" IS NULL OR char_length("description") <= 500),
  ADD CONSTRAINT "promotions_version_chk" CHECK ("version" >= 1),
  ADD CONSTRAINT "promotions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "promotions_active_period_idx" ON "promotions"("is_active", "starts_at", "ends_at");

CREATE TABLE "commercial_events" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'internal',
  "starts_on" DATE NOT NULL,
  "ends_on" DATE NOT NULL,
  "prep_days" INTEGER NOT NULL DEFAULT 14,
  "notes" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commercial_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_events_kind_chk" CHECK ("kind" IN ('seasonal','marketplace','internal','sector')),
  CONSTRAINT "commercial_events_period_chk" CHECK ("ends_on" >= "starts_on" AND "ends_on" - "starts_on" <= 120),
  CONSTRAINT "commercial_events_prep_chk" CHECK ("prep_days" BETWEEN 0 AND 90),
  CONSTRAINT "commercial_events_name_chk" CHECK (char_length("name") BETWEEN 2 AND 80),
  CONSTRAINT "commercial_events_notes_chk" CHECK ("notes" IS NULL OR char_length("notes") <= 500)
);
ALTER TABLE "commercial_events" ADD CONSTRAINT "commercial_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "commercial_events_starts_on_idx" ON "commercial_events"("starts_on");
