-- B1 (R-02, R-125) — verificação em duas etapas do painel, sessão no servidor, aparelhos conhecidos e códigos de recuperação.
-- ADITIVA: nada apagado nem renomeado; com o código antigo, tabelas e colunas novas ficam sem uso.
-- Ver docs/05-seguranca/R-02_2FA_PAINEL.md. Rollback: docs/rollback/20261028180000_admin_mfa.down.sql.

ALTER TABLE "users"
  ADD COLUMN "totp_secret" BYTEA,
  ADD COLUMN "totp_enabled_at" TIMESTAMPTZ,
  ADD COLUMN "totp_last_step" BIGINT,
  ADD COLUMN "totp_pending_secret" BYTEA,
  ADD COLUMN "totp_pending_at" TIMESTAMPTZ,
  ADD COLUMN "mfa_failed_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "mfa_locked_until" TIMESTAMPTZ,
  ADD CONSTRAINT "users_mfa_failed_count_chk" CHECK ("mfa_failed_count" >= 0),
  -- 2FA ativo sempre com segredo (e segredo só com 2FA ativo)
  ADD CONSTRAINT "users_totp_coherent_chk" CHECK (("totp_enabled_at" IS NULL) = ("totp_secret" IS NULL)),
  ADD CONSTRAINT "users_totp_pending_coherent_chk" CHECK (("totp_pending_at" IS NULL) = ("totp_pending_secret" IS NULL));

CREATE TABLE "admin_devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,
    "last_seen_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "admin_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "admin_devices_user_id_token_hash_key" ON "admin_devices"("user_id", "token_hash");

CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "mfa" BOOLEAN NOT NULL DEFAULT false,
    "ticket_hash" TEXT,
    "ticket_expires_at" TIMESTAMPTZ,
    "activated_at" TIMESTAMPTZ,
    "last_seen_at" TIMESTAMPTZ NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "step_up_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "revoke_reason" TEXT,
    "ip" TEXT,
    "device_label" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "admin_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "admin_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    -- sessão ativada não guarda bilhete (o bilhete é de uso único); pendente tem bilhete com prazo
    CONSTRAINT "admin_sessions_ticket_chk" CHECK (("activated_at" IS NULL AND "ticket_hash" IS NOT NULL AND "ticket_expires_at" IS NOT NULL) OR ("activated_at" IS NOT NULL AND "ticket_hash" IS NULL) OR "revoked_at" IS NOT NULL),
    CONSTRAINT "admin_sessions_revoke_chk" CHECK (("revoked_at" IS NULL) = ("revoke_reason" IS NULL)),
    CONSTRAINT "admin_sessions_reason_chk" CHECK ("revoke_reason" IS NULL OR "revoke_reason" IN
      ('logout','idle','expired','password_changed','password_reset','deactivated','mfa_enrolled','mfa_reset','user_revoked','other_sessions','all_sessions','step_up_failed'))
);
CREATE UNIQUE INDEX "admin_sessions_ticket_hash_key" ON "admin_sessions"("ticket_hash");
CREATE INDEX "admin_sessions_user_id_revoked_at_idx" ON "admin_sessions"("user_id", "revoked_at");

CREATE TABLE "admin_login_challenges" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "admin_login_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_login_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "admin_login_challenges_attempts_chk" CHECK ("attempts" >= 0 AND "attempts" <= 5)
);
CREATE UNIQUE INDEX "admin_login_challenges_token_hash_key" ON "admin_login_challenges"("token_hash");
CREATE INDEX "admin_login_challenges_user_id_idx" ON "admin_login_challenges"("user_id");

CREATE TABLE "admin_recovery_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    CONSTRAINT "admin_recovery_codes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_recovery_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "admin_recovery_codes_user_id_idx" ON "admin_recovery_codes"("user_id");
