-- ROLLBACK de 20261025120000_ai_proposals (+ 20261026120000_ai_proposals_revoked) — Infinity AI, Bloco 1, propostas
-- SEM execução. Manual, junto com o rollback do CÓDIGO. Sequência (docs/02-arquitetura/AI_BLOCK1_PROPOSALS.md §6):
--   1. desligue a preparação: interruptor `ai.proposals.enabled = false` (vale na hora para todas as instâncias) e,
--      no próximo deploy, AI_PROPOSALS_ENABLED=false;
--   2. espere as propostas abertas expirarem (validade de 15 min) — ou cancele-as;
--   3. faça backup e rode este script.
-- Desligar NÃO interrompe uma requisição que já começou a preparar: por isso o script TRAVA a tabela antes de conferir
-- (espera qualquer gravação em andamento terminar e impede novas até o fim) e o código reconfere o interruptor dentro da
-- transação de gravação. Uma proposta gravada por uma requisição atrasada é VISTA pela conferência e o rollback recusa.
-- Apaga as PROPOSTAS (prévias que nunca alteraram nada: não são dado comercial nem financeiro), as permissões de preparar
-- e o interruptor. PRESERVA o ledger de consumo (ai_usage_reservations), a auditoria (audit_logs) e o histórico do chat.
-- FAIL-CLOSED: recusa sem alterar nada se o interruptor estiver ligado, se houver proposta aguardando dentro da validade
-- ou qualquer estado fora dos três do Bloco 1 (sinal de que um bloco posterior está em uso — este rollback NÃO serve).
BEGIN;
DO $$ BEGIN
  -- AI-05: a execução (20261027120000) depende desta tabela — reverta-a primeiro (ela recusa se já houve execução)
  IF to_regclass('public._prisma_migrations') IS NOT NULL AND EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261027120000_ai_proposal_execution') THEN
    RAISE EXCEPTION 'rollback recusado: reverta primeiro 20261027120000_ai_proposal_execution (docs/rollback/20261027120000_ai_proposal_execution.down.sql)';
  END IF;
  IF to_regclass('public.ai_proposals') IS NOT NULL THEN
    LOCK TABLE "ai_proposals" IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM "settings" WHERE "key" = 'ai.proposals.enabled' AND "value" <> 'false'::jsonb) THEN
      RAISE EXCEPTION 'rollback recusado: desligue a preparação (ai.proposals.enabled = false) e espere as propostas abertas expirarem';
    END IF;
    IF EXISTS (SELECT 1 FROM "ai_proposals" WHERE "status" = 'awaiting_confirmation' AND "expires_at" > now()) THEN
      RAISE EXCEPTION 'rollback recusado: há proposta aguardando dentro da validade — desligue a preparação e espere expirar';
    END IF;
    IF EXISTS (SELECT 1 FROM "ai_proposals" WHERE "status" NOT IN ('awaiting_confirmation', 'expired', 'cancelled')) THEN
      RAISE EXCEPTION 'rollback recusado: há proposta em estado de execução — este rollback é só do Bloco 1';
    END IF;
  END IF;
END $$;
DROP TABLE IF EXISTS "ai_proposals";
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" IN ('ai.propose.products', 'ai.propose.inventory', 'ai.propose.promotions'));
DELETE FROM "permissions" WHERE "code" IN ('ai.propose.products', 'ai.propose.inventory', 'ai.propose.promotions');
DELETE FROM "settings" WHERE "key" = 'ai.proposals.enabled';
DELETE FROM "_prisma_migrations" WHERE "migration_name" IN ('20261025120000_ai_proposals', '20261026120000_ai_proposals_revoked');
COMMIT;
