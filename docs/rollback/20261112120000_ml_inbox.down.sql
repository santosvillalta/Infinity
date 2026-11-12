-- ROLLBACK da migration 20261112120000_ml_inbox (Mercado Livre, Etapa 1, PR C — MERCADO_LIVRE_INTEGRACAO.md §21).
-- ORDEM: 1) desligue os avisos (config/channels.ts `notificationsEnabled: false`, já é o padrão) e pare o worker-ml;
--        2) volte o CÓDIGO (git revert do merge + deploy); 3) rode este arquivo.
-- Perde-se só a situação de processamento dos avisos do ML (o espelho se refaz pelo poll de 10 min). As linhas do Mercado Pago ficam
-- intactas (as colunas novas nunca foram lidas pelo código do Mercado Pago). Avisos do ML já gravados ficam como linhas comuns.
-- Ensaiado num banco _test descartável: docs/evidence/ml-etapa1/rollback-c.log.
BEGIN;
DROP INDEX IF EXISTS "webhook_inbox_provider_status_next_attempt_at_idx";
ALTER TABLE "webhook_inbox" DROP CONSTRAINT IF EXISTS "webhook_inbox_attempts_nonneg";
ALTER TABLE "webhook_inbox" DROP CONSTRAINT IF EXISTS "webhook_inbox_status_known";
ALTER TABLE "webhook_inbox"
  DROP COLUMN IF EXISTS "next_attempt_at",
  DROP COLUMN IF EXISTS "attempts",
  DROP COLUMN IF EXISTS "status";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261112120000_ml_inbox';
COMMIT;
