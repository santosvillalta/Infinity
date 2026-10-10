-- ROLLBACK de 20261013120000_ai_proposals_revoked (motivo `revoked`). Manual, junto com o rollback do CÓDIGO.
-- FAIL-CLOSED: recusa se existir proposta encerrada como `revoked` (ela violaria o CHECK antigo; nada é convertido nem
-- apagado). Nesse caso, espere o expurgo de 30 dias ou faça o rollback do Bloco 1 inteiro
-- (20261012120000_ai_proposals.down.sql), que remove a tabela e os dois registros de migration.
BEGIN;
LOCK TABLE "ai_proposals" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  -- AI-05: a execução (20261016120000) redefine este CHECK — reverta-a primeiro (ela recusa se já houve execução)
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261016120000_ai_proposal_execution') THEN
    RAISE EXCEPTION 'rollback recusado: reverta primeiro 20261016120000_ai_proposal_execution';
  END IF;
  IF EXISTS (SELECT 1 FROM "ai_proposals" WHERE "close_reason" = 'revoked') THEN
    RAISE EXCEPTION 'rollback recusado: há proposta encerrada como revoked — espere o expurgo ou reverta o Bloco 1 inteiro';
  END IF;
END $$;
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_close_reason_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_close_reason_chk" CHECK ("close_reason" IS NULL OR "close_reason" IN ('expired', 'user', 'superseded'));
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261013120000_ai_proposals_revoked';
COMMIT;
