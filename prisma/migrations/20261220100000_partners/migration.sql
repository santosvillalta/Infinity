-- Link de parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md). ADITIVA: nada é apagado nem reescrito.
--  - `partners`: o cadastro do parceiro (apelido do link, nome, dias do clique, aviso por e-mail liga/desliga + endereço, e `display`:
--    posições/textos/cor da exibição, validados no servidor; `{}` = padrão do código). O %, o ativo/pausado e as datas de início/fim
--    moram no CUPOM do parceiro (`coupon_id`, único): uma fonte de verdade para o desconto (motor R11).
--  - `orders`: a marca de origem CONGELADA no pedido (parceiro, foto do nome, e se o desconto do pedido foi o do parceiro).
--  - Já deixa a RGBTech criada (decisão do dono, 19/12/2026: 10%, 7 dias), sem sobrescrever nada que exista.
-- Rollback: docs/rollback/20261220100000_partners.down.sql.

CREATE TABLE "partners" (
  "id" UUID NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "cookie_days" INTEGER NOT NULL,
  "notify_enabled" BOOLEAN NOT NULL DEFAULT true,
  "notify_email" TEXT,
  "display" JSONB NOT NULL DEFAULT '{}',
  "coupon_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "partners_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partners_slug_format" CHECK ("slug" ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  CONSTRAINT "partners_name_len" CHECK (char_length(btrim("name")) BETWEEN 2 AND 60),
  CONSTRAINT "partners_cookie_days" CHECK ("cookie_days" BETWEEN 1 AND 90),
  CONSTRAINT "partners_display_object" CHECK (jsonb_typeof("display") = 'object')
);
CREATE UNIQUE INDEX "partners_slug_key" ON "partners"("slug");
CREATE UNIQUE INDEX "partners_coupon_id_key" ON "partners"("coupon_id");
ALTER TABLE "partners" ADD CONSTRAINT "partners_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "partner_id" UUID;
ALTER TABLE "orders" ADD COLUMN "partner_name" TEXT;
ALTER TABLE "orders" ADD COLUMN "partner_discount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "orders" ADD CONSTRAINT "orders_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- coerência da marca: parceiro e nome andam juntos; "desconto do parceiro" só existe em pedido com parceiro
ALTER TABLE "orders" ADD CONSTRAINT "orders_partner_mark" CHECK (("partner_id" IS NULL) = ("partner_name" IS NULL) AND (NOT "partner_discount" OR "partner_id" IS NOT NULL));
CREATE INDEX "orders_partner_id_placed_at_idx" ON "orders"("partner_id", "placed_at");

-- RGBTech (decisão do dono): cupom do parceiro 10% (sem limites, sem datas) + o parceiro. Não sobrescreve se já existir.
INSERT INTO "coupons" ("id", "code", "type", "value", "min_subtotal_cents", "is_active")
  VALUES (gen_random_uuid(), 'PARCEIRO-RGBTECH', 'percent', 10, 0, true)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "partners" ("id", "slug", "name", "cookie_days", "notify_email", "coupon_id", "updated_at")
  SELECT gen_random_uuid(), 'rgbtech', 'RGBTech', 7, NULL, c."id", CURRENT_TIMESTAMP FROM "coupons" c
  WHERE c."code" = 'PARCEIRO-RGBTECH' AND c."type" = 'percent'
    AND NOT EXISTS (SELECT 1 FROM "partners" p WHERE p."coupon_id" = c."id")
  ON CONFLICT ("slug") DO NOTHING;
