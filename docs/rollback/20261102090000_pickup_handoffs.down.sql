-- ROLLBACK da migration 20261102090000_pickup_handoffs (retirada expressa — plano §7.4).
-- ORDEM: 1) desligue a chave `pickup.express.enabled` no painel; 2) resolva TODO pedido expresso pago e não retirado (entrega ou cancelamento com estorno):
--           a contagem abaixo precisa dar zero; 3) volte o CÓDIGO (git revert do merge + deploy); 4) rode este arquivo com `psql -v ON_ERROR_STOP=1 -f`.
--        Antes de rodar, exporte a tabela: `\copy pickup_handoffs TO 'pickup_handoffs.csv' CSV HEADER` (a linha dos já retirados também some; a prova segue na auditoria).
-- Efeito: apaga só a linha de retirada de cada pedido expresso (quem confirmou também fica na auditoria). Nada muda em pedido, pagamento ou estoque.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "pickup_handoffs" h JOIN "orders" o ON o.id = h.order_id WHERE h.status IN ('pending', 'ready') AND o.status IN ('paid', 'preparing')) THEN
    RAISE EXCEPTION 'Há retirada expressa paga e não entregue: resolva antes de voltar (plano §7.4).';
  END IF;
END $$;
DROP TABLE IF EXISTS "pickup_handoffs";
-- sem esta linha o `prisma migrate deploy` acharia a migration aplicada e NÃO recriaria a tabela quando o PR voltar (convenção dos outros rollbacks)
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261102090000_pickup_handoffs';
COMMIT;
