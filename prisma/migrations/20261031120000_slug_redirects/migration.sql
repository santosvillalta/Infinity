-- ENDEREÇOS ANTIGOS (slug) de produto e categoria (Revisor Geral RG-9 / R-184): trocar o endereço de um produto publicado quebrava todo link antigo (404).
-- ADITIVA: tabela nova; nada existente muda. O código grava o endereço antigo ao trocar o slug e a loja responde com redirecionamento PERMANENTE
-- para o endereço atual. Exatamente UM dos dois ids; a linha some junto com o produto/categoria. Um endereço antigo aponta para UMA entidade.
-- Rollback: docs/rollback/20261031120000_slug_redirects.down.sql.
CREATE TABLE "slug_redirects" (
  "id" UUID NOT NULL,
  "old_slug" TEXT NOT NULL,
  "product_id" UUID,
  "category_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "slug_redirects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "slug_redirects_one_target_chk" CHECK (num_nonnulls("product_id", "category_id") = 1),
  CONSTRAINT "slug_redirects_slug_chk" CHECK ("old_slug" ~ '^[a-z0-9-]+$' AND char_length("old_slug") <= 120)
);
CREATE UNIQUE INDEX "slug_redirects_product_old_slug_key" ON "slug_redirects"("old_slug") WHERE "product_id" IS NOT NULL;
CREATE UNIQUE INDEX "slug_redirects_category_old_slug_key" ON "slug_redirects"("old_slug") WHERE "category_id" IS NOT NULL;
CREATE INDEX "slug_redirects_product_id_idx" ON "slug_redirects"("product_id");
CREATE INDEX "slug_redirects_category_id_idx" ON "slug_redirects"("category_id");
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "slug_redirects" ADD CONSTRAINT "slug_redirects_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
