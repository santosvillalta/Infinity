-- R-88 (decisão do dono, 10/10/2026) — tentativas ERRADAS de código, para o teto de 10 por e-mail e finalidade em 24 h.
-- ADITIVA; nada existente muda. Guarda só o HMAC do e-mail (segredo do servidor), a finalidade e a hora: nenhum e-mail,
-- código, IP, pedido ou orçamento. Toda tentativa errada grava uma linha, exista ou não código para o e-mail (sem oráculo).
-- Limpeza: job diário apaga linhas com mais de 2 dias (a janela é de 24 h).
-- Rollback: docs/rollback/20261028120000_access_code_failures.down.sql (DROP TABLE), depois de reverter o código.
CREATE TABLE "access_code_failures" (
  "id" BIGSERIAL PRIMARY KEY,
  "subject_hash" CHAR(64) NOT NULL,
  "purpose" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "access_code_failures_purpose_check"
    CHECK ("purpose" IN ('order_lookup', 'verify_email', 'password_reset', 'quote_access', 'quote_list'))
);
CREATE INDEX "access_code_failures_subject_hash_purpose_created_at_idx" ON "access_code_failures" ("subject_hash", "purpose", "created_at");
CREATE INDEX "access_code_failures_created_at_idx" ON "access_code_failures" ("created_at");

