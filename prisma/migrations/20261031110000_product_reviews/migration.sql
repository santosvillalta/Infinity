-- AVALIAÇÕES com estrelas na página do produto (PR 3 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.3).
-- ADITIVA: tabela nova. Só avalia quem comprou COM A CONTA e recebeu (o serviço confere pela fonte única da entrega); uma avaliação
-- publicada por pessoa por produto; a nota NUNCA é mudada pela equipe (trigger: só a edição do próprio cliente, que marca edited_at).
-- Rollback: docs/rollback/20261031110000_product_reviews.down.sql.
CREATE TABLE "product_reviews" (
  "id" UUID NOT NULL,
  "number" BIGSERIAL NOT NULL,
  "product_id" UUID NOT NULL,
  "customer_id" UUID,
  "order_id" UUID,
  "delivered_at" TIMESTAMPTZ NOT NULL,
  "rating" SMALLINT NOT NULL,
  "body" TEXT,
  "display_name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'published',
  "text_hidden_reason" TEXT,
  "text_hidden_at" TIMESTAMPTZ,
  "text_hidden_by_id" UUID,
  "reply_body" TEXT,
  "reply_by_id" UUID,
  "reply_at" TIMESTAMPTZ,
  "edited_at" TIMESTAMPTZ,
  "create_key" UUID NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ NOT NULL,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "product_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_reviews_rating_chk" CHECK ("rating" BETWEEN 1 AND 5),
  CONSTRAINT "product_reviews_status_chk" CHECK ("status" IN ('published','removed')),
  CONSTRAINT "product_reviews_body_len" CHECK ("body" IS NULL OR char_length("body") BETWEEN 1 AND 1000),
  CONSTRAINT "product_reviews_reply_len" CHECK ("reply_body" IS NULL OR char_length("reply_body") BETWEEN 1 AND 1000),
  CONSTRAINT "product_reviews_name_len" CHECK (char_length("display_name") BETWEEN 1 AND 60),
  -- só o TEXTO pode ser ocultado, e só por um motivo da lista (nota baixa nunca é motivo — decisão C do dono, CDC)
  CONSTRAINT "product_reviews_hidden_chk" CHECK ("text_hidden_reason" IS NULL OR "text_hidden_reason" IN ('personal_data','offensive','spam','off_topic'))
);
CREATE UNIQUE INDEX "product_reviews_number_key" ON "product_reviews"("number");
CREATE UNIQUE INDEX "product_reviews_customer_id_create_key_key" ON "product_reviews"("customer_id", "create_key");
-- uma avaliação PUBLICADA por pessoa por produto (comprar 10 vezes não vale 10 votos); apagou, pode avaliar de novo
CREATE UNIQUE INDEX "product_reviews_one_per_customer_uq" ON "product_reviews"("customer_id", "product_id") WHERE "status" = 'published' AND "customer_id" IS NOT NULL;
CREATE INDEX "product_reviews_public_idx" ON "product_reviews"("product_id", "created_at" DESC) WHERE "status" = 'published';
CREATE INDEX "product_reviews_product_id_idx" ON "product_reviews"("product_id");
CREATE INDEX "product_reviews_customer_id_idx" ON "product_reviews"("customer_id");
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_text_hidden_by_id_fkey" FOREIGN KEY ("text_hidden_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_reply_by_id_fkey" FOREIGN KEY ("reply_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2ª barreira da decisão C: a NOTA só muda pela edição do PRÓPRIO cliente (o serviço marca edited_at junto). Qualquer outro UPDATE
-- que mexa na nota (equipe, script, SQL solto) é recusado.
CREATE FUNCTION "product_reviews_rating_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."rating" <> OLD."rating" AND NEW."edited_at" IS NOT DISTINCT FROM OLD."edited_at" THEN
    RAISE EXCEPTION 'product_reviews: a nota só muda pela edição do próprio cliente' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "trg_product_reviews_rating_guard" BEFORE UPDATE ON "product_reviews" FOR EACH ROW EXECUTE FUNCTION "product_reviews_rating_guard"();
