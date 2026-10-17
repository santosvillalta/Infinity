-- Rollback da migration 20261028180000_admin_mfa (B1 — R-02, R-125). Normalmente NÃO é preciso: a migration é aditiva e o
-- código anterior ignora tabelas e colunas novas (basta reverter o código). Use só se for preciso tirar a estrutura do banco.
-- EFEITO: apaga TODOS os 2FA ativados, códigos de recuperação, aparelhos conhecidos e sessões do painel (todos entram de novo
-- e, se o código do B1 voltar, ativam o 2FA de novo). Reabre o R-02 e o R-125. docs/05-seguranca/R-02_2FA_PAINEL.md §8.
-- Atômico: rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
DROP TABLE IF EXISTS "admin_recovery_codes";
DROP TABLE IF EXISTS "admin_login_challenges";
DROP TABLE IF EXISTS "admin_sessions";
DROP TABLE IF EXISTS "admin_devices";
ALTER TABLE "users"
  DROP CONSTRAINT IF EXISTS "users_mfa_failed_count_chk",
  DROP CONSTRAINT IF EXISTS "users_totp_coherent_chk",
  DROP CONSTRAINT IF EXISTS "users_totp_pending_coherent_chk",
  DROP COLUMN IF EXISTS "totp_secret",
  DROP COLUMN IF EXISTS "totp_enabled_at",
  DROP COLUMN IF EXISTS "totp_last_step",
  DROP COLUMN IF EXISTS "totp_pending_secret",
  DROP COLUMN IF EXISTS "totp_pending_at",
  DROP COLUMN IF EXISTS "mfa_failed_count",
  DROP COLUMN IF EXISTS "mfa_locked_until";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028180000_admin_mfa';
COMMIT;
