-- ROLLBACK da migration 20261112100000_ml_oauth (Mercado Livre, Etapa 1, PR E1-a — docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §19.4).
-- ORDEM: 1) Desconecte o Mercado Livre no painel (apaga os tokens) e revogue o app no site do ML (§13.5);
--        2) volte o CÓDIGO (git revert do merge + deploy): o código novo lê estas tabelas e a coluna;
--        3) rode este arquivo. Perde-se só o que é efêmero (states de OAuth de minutos, balde de taxa) e o apelido/número da conta
--           conectada (que volta na próxima conexão). Nenhuma venda, anúncio, pedido ou dinheiro é tocado.
-- Recusa se a Etapa 2 já existir (marketplace_stock_effects): aí o rollback é outro.
-- Ensaiado num banco _test descartável: docs/evidence/ml-etapa1/rollback.log.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.marketplace_stock_effects') IS NOT NULL THEN
    RAISE EXCEPTION 'marketplace_stock_effects existe (Etapa 2): este rollback não vale — veja o documento';
  END IF;
END $$;
ALTER TABLE "integrations" DROP COLUMN IF EXISTS "account_info";
DROP TABLE IF EXISTS "ml_rate_bucket";
DROP TABLE IF EXISTS "ml_oauth_states";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261112100000_ml_oauth';
COMMIT;
