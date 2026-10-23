-- M-1 do "Entrar com o Google" (auditoria de 23/10/2026; docs/05-seguranca/LOGIN_GOOGLE.md §10). ADITIVA: a finalidade `login`
-- (código do Google numa conta que já existe, fora do Gmail) passa a ter o teto de tentativas erradas do R-88. Sem esta linha, o
-- INSERT da tentativa errada falhava e desfazia a transação — inclusive o +1 de tentativas do código (força bruta sem limite).
-- `customer_access_codes` já aceita `login` desde 20260927120000. Nada existente muda de significado.
-- Rollback: docs/rollback/20261028210000_google_login_code.down.sql (só depois de reverter o código).
ALTER TABLE "access_code_failures" DROP CONSTRAINT IF EXISTS "access_code_failures_purpose_check";
ALTER TABLE "access_code_failures" ADD CONSTRAINT "access_code_failures_purpose_check"
  CHECK ("purpose" IN ('order_lookup', 'verify_email', 'password_reset', 'quote_access', 'quote_list', 'login'));
