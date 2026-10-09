-- ROLLBACK de 20261012120000_ai_proposals (Infinity AI — Bloco 1, propostas SEM execução). Manual, junto com o rollback
-- do CÓDIGO. Antes: desligue a preparação (AI_PROPOSALS_ENABLED=false ou ai.proposals.enabled=false), espere a validade
-- das propostas abertas (15 min) e faça backup.
-- Apaga as PROPOSTAS (prévias que nunca alteraram nada: não são dado comercial nem financeiro), as permissões de preparar
-- e o interruptor. PRESERVA o ledger de consumo (ai_usage_reservations), a auditoria (audit_logs) e o histórico do chat.
-- FAIL-CLOSED: recusa se houver proposta aguardando dentro da validade ou qualquer estado fora dos três do Bloco 1
-- (sinal de que um bloco posterior já está em uso — esse rollback NÃO serve para ele).
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.ai_proposals') IS NOT NULL THEN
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
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261012120000_ai_proposals';
COMMIT;
