-- Mercado Livre, Etapa 1 — PR E1-a "Conectar com o Mercado Livre" (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.1, §5.4,
-- §6.3 e §19). ADITIVA: duas tabelas novas e uma coluna nula. Rollback: docs/rollback/20261112100000_ml_oauth.down.sql
--
-- `state` + PKCE de USO ÚNICO do OAuth: guarda só o HASH do state (sha256) e o code_verifier CIFRADO; preso ao usuário E à sessão do
-- painel que começou; vence em minutos (channelsConfig.mercadoLivre.oauthStateTtlMinutes). Sem FK de propósito: a linha vive minutos e
-- é apagada pela limpeza do próprio fluxo; a conferência usa os dois ids juntos.
CREATE TABLE "ml_oauth_states" (
  "state_hash" TEXT NOT NULL,
  "code_verifier_encrypted" BYTEA NOT NULL,
  "user_id" UUID NOT NULL,
  "admin_session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "used_at" TIMESTAMPTZ,
  CONSTRAINT "ml_oauth_states_pkey" PRIMARY KEY ("state_hash"),
  CONSTRAINT "ml_oauth_states_hash_shape" CHECK ("state_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ml_oauth_states_expiry" CHECK ("expires_at" > "created_at")
);
CREATE INDEX "ml_oauth_states_expires_at_idx" ON "ml_oauth_states"("expires_at");

-- Balde de taxa COMPARTILHADO (M-4): o app e o worker-ml chamam o ML; uma linha por provedor, consumida numa instrução só
-- (UPDATE … RETURNING, commit antes do HTTP — B-R2). `tokens` fracionário: a recarga é proporcional ao tempo.
CREATE TABLE "ml_rate_bucket" (
  "provider" TEXT NOT NULL,
  "tokens" DOUBLE PRECISION NOT NULL,
  "refilled_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "ml_rate_bucket_pkey" PRIMARY KEY ("provider"),
  CONSTRAINT "ml_rate_bucket_tokens_nonneg" CHECK ("tokens" >= 0)
);

-- Conta conectada (id, apelido, site), SEM segredo: o painel mostra sem decifrar nem chamar o ML (§5.4).
ALTER TABLE "integrations" ADD COLUMN "account_info" JSONB;
