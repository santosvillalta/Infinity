-- ROLLBACK da migration 20261228150000_cart_last_order (R-231 — um envio do carrinho vira um pedido).
-- Voltar SÓ o código publicando um commit antigo NÃO funciona: o `infinity-atualizar` recusa um commit que não conhece uma migration que
-- está no banco. Ordem:
--   1) cópia do banco;
--   2) parar app, worker e backup;  3) rodar este arquivo;  4) `infinity-atualizar <commit antigo>`.
-- Nada de pedido se perde: a coluna só aponta do carrinho para o último pedido feito dele.
-- Outra saída, sem tocar no banco: reverter o código num commit NOVO que MANTÉM a pasta da migration (a coluna fica; o código antigo a ignora).
-- Ensaiado ida, volta e ida num banco de teste: docs/evidence/r231/volta.log.
BEGIN;
ALTER TABLE "carts" DROP COLUMN IF EXISTS "last_order_id";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261228150000_cart_last_order';
COMMIT;
