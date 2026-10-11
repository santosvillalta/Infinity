-- Rollback da migration 20261028130000_orders_placed_without_account (R-87). Só depois que nenhuma imagem deste PR estiver
-- atendendo (a versão anterior não lê a coluna nem oferece o motivo `exchange`).
-- FAIL-CLOSED: com alguma solicitação de pós-venda com o motivo `exchange`, NÃO reverte (o CHECK antigo não a representa;
-- decidir o destino dessas linhas antes — nunca reescrever o motivo do cliente em silêncio).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "after_sales_requests" WHERE "reason" = 'exchange') THEN
    RAISE EXCEPTION 'rollback recusado: há solicitações com o motivo exchange (troca) — trate-as antes';
  END IF;
END $$;
ALTER TABLE "after_sales_requests" DROP CONSTRAINT IF EXISTS "after_sales_requests_reason_check";
ALTER TABLE "after_sales_requests" ADD CONSTRAINT "after_sales_requests_reason_check"
  CHECK ("reason" IN ('changed_mind','wrong_product','damaged','incompatible','delay','payment_issue','other'));
ALTER TABLE "orders" DROP COLUMN IF EXISTS "placed_without_account";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028130000_orders_placed_without_account';
