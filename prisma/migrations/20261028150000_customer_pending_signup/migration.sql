-- R-99 — cadastro + login não revelam se um e-mail tem conta ou compra. ADITIVA (duas colunas nulas).
-- A senha escolhida no ÚLTIMO cadastro feito com um e-mail que já tem linha (visitante, não confirmado ou confirmado), resumida
-- com Argon2id como a senha, válida por 60 min: o login com ela responde "Falta confirmar seu e-mail", igual ao e-mail novo.
-- Ver docs/05-seguranca/R-99_CADASTRO_LOGIN_SEM_ORACULO.md. Rollback: docs/rollback/20261028150000_customer_pending_signup.down.sql.
ALTER TABLE "customers" ADD COLUMN "pending_signup_hash" TEXT, ADD COLUMN "pending_signup_until" TIMESTAMPTZ;
