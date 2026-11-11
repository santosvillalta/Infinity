-- R-216 (docs/03-funcionalidades/PESO_DO_PACOTE.md): peso e medidas do PACOTE inteiro por opção de venda. Aditiva: colunas nulas
-- (nulas = a regra de sempre, peso da unidade × pacote). Os quatro juntos ou nenhum, todos > 0. Rollback: docs/rollback/20261110200000_offer_package.down.sql
ALTER TABLE "product_offers"
  ADD COLUMN "package_weight_grams" INTEGER,
  ADD COLUMN "package_height_mm" INTEGER,
  ADD COLUMN "package_width_mm" INTEGER,
  ADD COLUMN "package_length_mm" INTEGER;

-- IS NOT NULL explícito: sem ele, "NULL > 0" dá NULL e um CHECK com resultado NULL PASSA (pacote parcial entraria) — achado do teste antes do merge
ALTER TABLE "product_offers" ADD CONSTRAINT "product_offers_package_all_or_none" CHECK (
  ("package_weight_grams" IS NULL AND "package_height_mm" IS NULL AND "package_width_mm" IS NULL AND "package_length_mm" IS NULL)
  OR ("package_weight_grams" IS NOT NULL AND "package_height_mm" IS NOT NULL AND "package_width_mm" IS NOT NULL AND "package_length_mm" IS NOT NULL
      AND "package_weight_grams" > 0 AND "package_height_mm" > 0 AND "package_width_mm" > 0 AND "package_length_mm" > 0)
);
