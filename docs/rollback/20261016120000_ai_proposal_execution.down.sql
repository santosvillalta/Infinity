-- ROLLBACK de 20261016120000_ai_proposal_execution — Infinity AI, EXECUÇÃO confirmada (AI-05..AI-07). Manual, junto
-- com o rollback do CÓDIGO.
-- PREFERIDO: rollback FUNCIONAL, sem tocar no schema — interruptor `ai.actions.enabled = false` (na hora, todas as
-- instâncias) e AI_ACTIONS_ENABLED=false no deploy seguinte. Desligar não desfaz nada já executado; o job de
-- reconciliação continua encerrando execuções interrompidas.
-- Este script reverte o SCHEMA e só é permitido quando NENHUMA execução aconteceu: evidência de execução (propostas
-- executadas/falhas/em revisão) e efeitos criados pelo assistente NÃO são apagados nem convertidos (decisão do dono:
-- evidência sem expurgo). Com evidência, mantenha o schema e use o rollback funcional.
-- Sequência: 1) desligue a execução; 2) espere não haver proposta `executing` (lease de 2 min + job); 3) backup; 4) rode
-- este script; 5) só então, se quiser, os rollbacks do Bloco 1 (eles recusam enquanto esta migration estiver aplicada).
-- FAIL-CLOSED: trava a tabela antes de conferir (espera gravações em curso e impede novas) e recusa sem alteração parcial.
BEGIN;
LOCK TABLE "ai_proposals" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "settings" WHERE "key" = 'ai.actions.enabled' AND "value" <> 'false'::jsonb) THEN
    RAISE EXCEPTION 'rollback recusado: desligue a execução (ai.actions.enabled = false) antes';
  END IF;
  IF EXISTS (SELECT 1 FROM "ai_proposals" WHERE "status" IN ('executing', 'succeeded', 'failed', 'needs_review') OR "close_reason" IN ('changed', 'executed', 'failed')
             OR "tool" NOT IN ('rascunho_produto', 'entrada_estoque', 'promocao')) THEN
    RAISE EXCEPTION 'rollback recusado: há evidência de execução (ou proposta de ação nova) — ela não é apagada; mantenha o schema e use o rollback funcional';
  END IF;
  IF EXISTS (SELECT 1 FROM "products" WHERE "source_proposal_id" IS NOT NULL) OR EXISTS (SELECT 1 FROM "promotions" WHERE "source_proposal_id" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "inventory_movements" WHERE "reference_type" = 'ai_proposal') THEN
    RAISE EXCEPTION 'rollback recusado: há efeito comercial criado pelo assistente (a marca idempotente é evidência)';
  END IF;
END $$;
DROP INDEX IF EXISTS "inventory_movements_ai_proposal_ref_key";
DROP INDEX IF EXISTS "promotions_source_proposal_id_key";
ALTER TABLE "promotions" DROP COLUMN IF EXISTS "source_proposal_id";
DROP INDEX IF EXISTS "products_source_proposal_id_key";
ALTER TABLE "products" DROP COLUMN IF EXISTS "source_proposal_id";
DROP INDEX IF EXISTS "ai_proposals_executing_lease_idx";
DROP INDEX IF EXISTS "ai_proposals_needs_review_idx";
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_execution_chk";
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_status_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_status_chk" CHECK ("status" IN ('awaiting_confirmation', 'expired', 'cancelled'));
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_tool_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_tool_chk" CHECK ("tool" IN ('rascunho_produto', 'entrada_estoque', 'promocao'));
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_closed_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_closed_chk" CHECK (("status" = 'awaiting_confirmation') = ("closed_at" IS NULL));
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_close_reason_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_close_reason_chk" CHECK ("close_reason" IS NULL OR "close_reason" IN ('expired', 'user', 'superseded', 'revoked'));
ALTER TABLE "ai_proposals" DROP COLUMN IF EXISTS "epoch", DROP COLUMN IF EXISTS "lease_until", DROP COLUMN IF EXISTS "confirmed_by", DROP COLUMN IF EXISTS "confirmed_at",
  DROP COLUMN IF EXISTS "executed_at", DROP COLUMN IF EXISTS "result", DROP COLUMN IF EXISTS "error_code";
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" IN ('ai.execute.products', 'ai.execute.inventory', 'ai.execute.promotions',
  'ai.execute.prices', 'ai.execute.orders', 'ai.execute.quotes', 'ai.propose.prices', 'ai.propose.orders', 'ai.propose.quotes'));
DELETE FROM "permissions" WHERE "code" IN ('ai.execute.products', 'ai.execute.inventory', 'ai.execute.promotions', 'ai.execute.prices', 'ai.execute.orders', 'ai.execute.quotes',
  'ai.propose.prices', 'ai.propose.orders', 'ai.propose.quotes');
DELETE FROM "settings" WHERE "key" IN ('ai.actions.enabled', 'ai.actions.paused');
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261016120000_ai_proposal_execution';
COMMIT;
