-- ROLLBACK da migration 20261220100000_partners (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §8).
-- ORDEM (corrigida em 20/12/2026; passo a passo no §8):
--        1) pause TODOS os parceiros no painel (Parceiros › Pausar, um por um). O desconto some na hora: muitas vezes isto basta;
--        2) só para voltar o código a um commit ANTERIOR a esta migration: backup, `infinity-compose stop app worker backup` (o app novo lê o que
--           este arquivo apaga) e ENTÃO rode este arquivo. O `infinity-atualizar` RECUSA o commit antigo enquanto a migration estiver no banco;
--        3) `infinity-atualizar <commit antigo>`, que sobe a loja de novo.
-- Este arquivo RECUSA (e não muda nada) se algum pedido tiver a marca de um parceiro: a origem de uma venda é histórico. Nesse caso, fique com o
-- código novo e os parceiros pausados e corrija para a frente; apagar a marca só com decisão escrita do dono, depois de exportar os pedidos.
-- O cupom de parceiro sai junto só se nenhum pedido o usou (coupon_redemptions); se foi usado, ele fica (pausado) como cupom comum.
-- Ensaiado num banco _test descartável: docs/evidence/arq51-link-parceiro/rollback.txt.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "orders" WHERE "partner_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há pedidos com marca de parceiro (orders.partner_id). Nada foi alterado.';
  END IF;
END $$;
CREATE TEMP TABLE "_partner_coupons" ON COMMIT DROP AS SELECT "coupon_id" AS id FROM "partners";
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_partner_mark";
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_partner_id_fkey";
DROP INDEX IF EXISTS "orders_partner_id_placed_at_idx";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "partner_discount";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "partner_name";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "partner_id";
DROP TABLE IF EXISTS "partners";
UPDATE "coupons" SET "is_active" = false WHERE "id" IN (SELECT id FROM "_partner_coupons");
DELETE FROM "coupons" WHERE "id" IN (SELECT id FROM "_partner_coupons")
  AND NOT EXISTS (SELECT 1 FROM "coupon_redemptions" r WHERE r."coupon_id" = "coupons"."id");
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220100000_partners';
COMMIT;
