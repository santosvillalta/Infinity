-- ROLLBACK da migration 20261220100000_partners (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §8).
-- ORDEM: 0) OBRIGATÓRIO: pause TODOS os parceiros no painel (Parceiros › Pausar, um por um). O desconto some na hora — muitas vezes isto
--           basta. Sem este passo, o código antigo aceita o cupom interno (PARCEIRO-…) digitado como cupom comum (LINK_PARCEIRO.md §8);
--        1) volte o CÓDIGO (git revert do merge + deploy). O código antigo não lê as colunas novas e continua funcionando com elas
--           no banco (default false/NULL): este arquivo só é necessário para tirar a estrutura do banco;
--        2) rode este arquivo. Ele RECUSA (e não muda nada) se algum pedido tiver a marca de um parceiro: a origem de uma venda é
--           histórico — decida com o dono antes (exportar os pedidos marcados e só então limpar à mão).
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
