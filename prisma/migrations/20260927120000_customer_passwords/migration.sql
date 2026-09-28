-- Etapa 24B.2 (complemento) — senha do cliente + confirmação de e-mail + recuperação de senha. ADITIVA.
-- `customers.password_hash` JÁ existe (init, nulo e sem uso até aqui): passa a guardar o Argon2id da senha do cliente.
-- Rollback: DROP das 3 colunas novas + CHECKs de volta ao estado da 20260926120000 (purpose IN ('login','order_lookup')).

-- quando a senha mudou pela última vez (troca logado ou redefinição)
ALTER TABLE "customers" ADD COLUMN "password_changed_at" TIMESTAMPTZ;

-- código de confirmação de e-mail fica PRESO ao navegador que provou a senha (cadastro/login):
-- aqui só o SHA-256 de um token aleatório guardado num cookie httpOnly. Impede que um código recebido por e-mail
-- ative uma conta cuja senha foi definida por outra pessoa.
ALTER TABLE "customer_access_codes" ADD COLUMN "binding_hash" CHAR(64);
-- senha (Argon2id) escolhida por quem segura aquele navegador; só é aplicada à conta quando o e-mail é confirmado.
-- Assim um segundo cadastro com o mesmo e-mail (não confirmado) nunca troca a senha de quem vai confirmar. Zerada ao consumir.
ALTER TABLE "customer_access_codes" ADD COLUMN "pending_password_hash" TEXT;

-- novas finalidades; 'login' fica aceito só para as linhas antigas (o login por código deixou de ser emitido)
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset'));
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_binding_check"
  CHECK (("purpose" = 'verify_email') = ("binding_hash" IS NOT NULL));
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_pending_password_check"
  CHECK ("pending_password_hash" IS NULL OR ("purpose" = 'verify_email' AND "pending_password_hash" LIKE '$argon2id$%'));
CREATE INDEX "customer_access_codes_binding_hash_idx" ON "customer_access_codes"("binding_hash") WHERE "binding_hash" IS NOT NULL;
