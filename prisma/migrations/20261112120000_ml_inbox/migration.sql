-- Mercado Livre, Etapa 1 — PR C "Avisos do Mercado Livre" (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.2, §5.3 e §21).
-- ADITIVA: 3 colunas com padrão na caixa de entrada que já existe (`webhook_inbox`, hoje só do Mercado Pago, que não as lê) + 1 índice.
-- `status` (received/ignored/processed/failed), `attempts` e `next_attempt_at` deixam o worker-ml processar em ticks, sem sleep.
-- Rollback: docs/rollback/20261112120000_ml_inbox.down.sql
ALTER TABLE "webhook_inbox"
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'received',
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "next_attempt_at" TIMESTAMPTZ;
ALTER TABLE "webhook_inbox" ADD CONSTRAINT "webhook_inbox_status_known" CHECK ("status" IN ('received', 'ignored', 'processed', 'failed'));
ALTER TABLE "webhook_inbox" ADD CONSTRAINT "webhook_inbox_attempts_nonneg" CHECK ("attempts" >= 0);
CREATE INDEX "webhook_inbox_provider_status_next_attempt_at_idx" ON "webhook_inbox"("provider", "status", "next_attempt_at");
