-- ROLLBACK da migration 20261227120000_ml_import_cost_estimated (R-229 — importar vendas do Mercado Livre).
-- Voltar SÓ o código publicando um commit antigo NÃO funciona: o `infinity-atualizar` recusa um commit que não conhece uma migration que
-- está no banco. Ordem:
--   1) cópia do banco;
--   2) DESFAZER no painel as importações que usaram "o custo de hoje", ou guardar os números delas:
--      infinity-compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT DISTINCT o.external_order_id FROM channel_order_items i JOIN channel_orders o ON o.id = i.channel_order_id WHERE i.cost_estimated ORDER BY 1"' > vendas-com-custo-estimado.txt
--   3) parar app, worker e backup;  4) rodar este arquivo;  5) `infinity-atualizar <commit antigo>`.
-- ESTE ARQUIVO APAGA a marca "estimado": o custo gravado fica e passa a parecer custo de verdade (por isso o passo 2).
-- Outra saída, sem tocar no banco: reverter o código num commit NOVO que MANTÉM a pasta da migration (a coluna fica; o código antigo a ignora).
-- Ensaiado ida, volta e ida numa cópia de banco de teste: docs/evidence/R-229/volta.log.
BEGIN;
ALTER TABLE "channel_order_items" DROP COLUMN IF EXISTS "cost_estimated";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261227120000_ml_import_cost_estimated';
COMMIT;
