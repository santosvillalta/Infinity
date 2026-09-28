-- Etapa 26A — indicador GLOBAL do atendimento do cliente separado do "não lido" por conversa.
-- ADITIVA: uma coluna opcional; nenhum dado existente muda. NULL = nunca abriu a lista (indicador segue o comportamento antigo).
-- Rollback: scripts/dev/rollback-26a-support-inbox.sql
ALTER TABLE "customers" ADD COLUMN "support_inbox_seen_at" TIMESTAMPTZ;
