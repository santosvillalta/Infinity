-- Rollback da migration 20261028130000_orders_placed_without_account (R-87). Só depois que nenhuma imagem deste PR estiver
-- atendendo (a versão anterior não lê a coluna nem oferece o motivo `exchange`).
-- ATÔMICO e FAIL-CLOSED (revisão do PR #38, M-4): a tabela de pós-venda fica travada ANTES da checagem — nenhuma troca nova
-- entra no meio; com alguma solicitação com o motivo `exchange`, nada é revertido (o CHECK antigo não a representa; decidir o
-- destino dessas linhas antes — nunca reescrever o motivo do cliente em silêncio). Rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
LOCK TABLE "after_sales_requests" IN SHARE ROW EXCLUSIVE MODE;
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
COMMIT;
