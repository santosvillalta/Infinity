-- Rollback da migration 20261030090000_support_product_link ("Tire sua dúvida sobre este produto").
-- Ordem: (1) reverter o CÓDIGO (o botão some; o código anterior nunca grava `product_id` e o CHECK continua satisfeito, então
-- reverter só o código é seguro); (2) só então este script.
-- Efeito: as dúvidas de produto viram conversas comuns da conta (`origin = 'account'`) — são conversas ABERTAS PELO PRÓPRIO
-- CLIENTE, então continuar visíveis na conta dele é correto (diferente do rollback do "Falar com o cliente"). Perde-se só o
-- vínculo com o produto; a conversa, as mensagens e os anexos ficam inteiros. Antes, guarde o vínculo para consulta:
--   \copy (SELECT number, product_id FROM support_cases WHERE origin = 'product') TO 'duvidas-produto.csv' CSV HEADER
-- Rodar com `psql -v ON_ERROR_STOP=1 -f`. Ensaio: docs/evidence/produto-duvida-pr1/rollback.log.
BEGIN;
LOCK TABLE "support_cases" IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE "support_cases" DROP CONSTRAINT IF EXISTS "support_cases_product_chk";
UPDATE "support_cases" SET "origin" = 'account', "updated_at" = now() WHERE "origin" = 'product';
ALTER TABLE "support_cases" DROP CONSTRAINT "support_cases_origin_chk";
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_origin_chk" CHECK ("origin" IN ('account','order','return','staff'));
DROP INDEX IF EXISTS "support_cases_product_id_idx";
ALTER TABLE "support_cases" DROP CONSTRAINT IF EXISTS "support_cases_product_id_fkey";
ALTER TABLE "support_cases" DROP COLUMN IF EXISTS "product_id";
-- avisos à loja ainda não enviados: o código anterior não monta "owner_product_doubt" (cairiam em entity_missing a cada retry) — encerra
-- como falha com código conhecido, sem apagar o histórico de entregas (revisão do #141, opcional)
UPDATE "notification_deliveries" SET "status" = 'failed', "last_error" = 'entity_missing', "updated_at" = now()
  WHERE "template" = 'owner_product_doubt' AND "status" <> 'sent';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261030090000_support_product_link';
COMMIT;
