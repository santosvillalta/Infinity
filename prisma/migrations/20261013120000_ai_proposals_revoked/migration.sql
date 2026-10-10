-- Infinity AI — Bloco 1 (revisão do PR #19): motivo de encerramento `revoked`. Aditiva.
-- Uma proposta gravada enquanto a autorização do usuário mudava (permissão revogada, usuário desativado) é encerrada
-- como CANCELADA com motivo `revoked` — nunca fica utilizável sob a autorização antiga. Os estados continuam os três
-- do Bloco 1 (nenhum estado de execução). Idempotente.
-- Rollback: docs/rollback/20261013120000_ai_proposals_revoked.down.sql (ou o rollback do Bloco 1 inteiro, que remove
-- a tabela: docs/rollback/20261012120000_ai_proposals.down.sql).

ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_close_reason_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_close_reason_chk"
  CHECK ("close_reason" IS NULL OR "close_reason" IN ('expired', 'user', 'superseded', 'revoked'));
