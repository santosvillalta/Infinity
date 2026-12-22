-- Vídeos na página do produto (Arq 52 — docs/03-funcionalidades/VIDEO_NO_PRODUTO.md). ADITIVA: só cria a tabela `product_videos`;
-- nada existente é lido, apagado nem reescrito (`product_images`, preço, feed, JSON-LD ficam como estão).
--  - arquivo e capa no armazenamento PRIVADO (`product-videos/<produto>/<uuid>.mp4|jpg|png|webp`, chave gerada no servidor), servidos por rota
--    que confere "produto publicado"; mesmo molde de `portfolio_media`;
--  - RESTRICT: a linha do produto nunca some com arquivos para trás (o produto só é ARQUIVADO no app, nunca apagado; um DELETE manual falha alto);
--  - tetos no banco como 2ª barreira: vídeo até 20 MB e 60 s, capa até 2 MB. O limite por produto (3) e o total (1 GB) ficam no serviço.
-- Rollback: docs/rollback/20261222120000_product_videos.down.sql.

CREATE TABLE "product_videos" (
  "id"           UUID        NOT NULL,
  "product_id"   UUID        NOT NULL,
  "storage_key"  TEXT        NOT NULL CHECK ("storage_key" ~ '^product-videos/[0-9a-f-]{36}/[0-9a-f-]{36}\.mp4$'),
  "poster_key"   TEXT        NOT NULL CHECK ("poster_key" ~ '^product-videos/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  "bytes"        INTEGER     NOT NULL CHECK ("bytes" BETWEEN 1 AND 20971520),
  "poster_bytes" INTEGER     NOT NULL CHECK ("poster_bytes" BETWEEN 1 AND 2097152),
  "width"        INTEGER     NOT NULL CHECK ("width" BETWEEN 1 AND 20000),
  "height"       INTEGER     NOT NULL CHECK ("height" BETWEEN 1 AND 20000),
  "duration_ms"  INTEGER     NOT NULL CHECK ("duration_ms" BETWEEN 1 AND 60000),
  "alt"          TEXT        NOT NULL CHECK (char_length(btrim("alt")) BETWEEN 1 AND 160),
  "sort_order"   INTEGER     NOT NULL DEFAULT 0,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "product_videos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_videos_storage_key_key" ON "product_videos"("storage_key");
CREATE UNIQUE INDEX "product_videos_poster_key_key" ON "product_videos"("poster_key");
CREATE INDEX "product_videos_product_id_sort_order_idx" ON "product_videos"("product_id", "sort_order");
ALTER TABLE "product_videos" ADD CONSTRAINT "product_videos_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
