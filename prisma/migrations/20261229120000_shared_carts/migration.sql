-- R-232 (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md): carrinho montado pela loja e enviado por link.
-- Aditiva: três tabelas novas e a permissão `shared_carts.write` (só o Administrador). Nada existente muda.
-- Rollback: docs/rollback/20261229120000_shared_carts.down.sql.
CREATE TABLE "shared_carts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "disabled_at" TIMESTAMPTZ,

    CONSTRAINT "shared_carts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shared_cart_items" (
    "shared_cart_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "shared_cart_items_pkey" PRIMARY KEY ("shared_cart_id","offer_id"),
    CONSTRAINT "shared_cart_items_quantity_check" CHECK ("quantity" > 0)
);

-- imagem pronta do link, apagada quando ele vence ou é desligado; teto por imagem (300 KB) e de links ativos (config/shared-cart)
CREATE TABLE "shared_cart_cards" (
    "shared_cart_id" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "version" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_cart_cards_pkey" PRIMARY KEY ("shared_cart_id"),
    CONSTRAINT "shared_cart_cards_kind_check" CHECK ("kind" IN ('fotos', 'nomes', 'loja')),
    CONSTRAINT "shared_cart_cards_size_check" CHECK (octet_length("data") <= 300000)
);
ALTER TABLE "shared_cart_cards" ADD CONSTRAINT "shared_cart_cards_shared_cart_id_fkey"
  FOREIGN KEY ("shared_cart_id") REFERENCES "shared_carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "shared_carts_code_key" ON "shared_carts"("code");
CREATE INDEX "shared_carts_created_at_idx" ON "shared_carts"("created_at");

ALTER TABLE "shared_cart_items" ADD CONSTRAINT "shared_cart_items_shared_cart_id_fkey"
  FOREIGN KEY ("shared_cart_id") REFERENCES "shared_carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shared_cart_items" ADD CONSTRAINT "shared_cart_items_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shared_cart_items" ADD CONSTRAINT "shared_cart_items_offer_id_fkey"
  FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "code") VALUES (gen_random_uuid(), 'shared_carts.write') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'shared_carts.write'
  ON CONFLICT DO NOTHING;
