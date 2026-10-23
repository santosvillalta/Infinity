-- LGPD, PR-L2 — anonimizar o titular (docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14.6 e §14.7).
-- Só cria tabelas, um CHECK e troca a função de um trigger: nenhum dado existente muda. Rollback (ensaiado):
-- docs/rollback/20261028200000_privacy_anonymize.down.sql.

-- ---------------------------------------------------------------- lápide (sem dado pessoal em claro)
CREATE TABLE "privacy_tombstones" (
  "id"            UUID        PRIMARY KEY,
  "customer_id"   UUID        UNIQUE,
  "anon_email"    TEXT        NOT NULL CHECK ("anon_email" ~ '^removido-[0-9a-f]{24}@anonimizado\.invalid$'),
  "subject_ref"   CHAR(16)    CHECK ("subject_ref" IS NULL OR "subject_ref" ~ '^[0-9a-f]{16}$'),
  "quote_ids"     UUID[]      NOT NULL DEFAULT '{}',
  "order_ids"     UUID[]      NOT NULL DEFAULT '{}',
  "file_keys"     TEXT[]      NOT NULL DEFAULT '{}',
  "files_pending" TEXT[]      NOT NULL DEFAULT '{}',
  "created_at"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  "exported_at"   TIMESTAMPTZ,
  "reapplied_at"  TIMESTAMPTZ
);
CREATE INDEX "privacy_tombstones_subject_ref_idx" ON "privacy_tombstones" ("subject_ref");

-- os dois restores gravam a marca no banco NOVO; o `ops:privacy-reapply` a fecha (aberta = a prontidão bloqueia)
CREATE TABLE "privacy_restore_marks" (
  "id"          UUID        PRIMARY KEY,
  "source"      TEXT        NOT NULL CHECK ("source" IN ('backup-restore','restore.sh','manual')),
  "restored_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "list_sha256" CHAR(64),
  "list_count"  INTEGER,
  "applied_at"  TIMESTAMPTZ
);

-- G-19/D-10: usos de cupom de quem foi anonimizado, presos ao HMAC do e-mail, com prazo. SEM chave estrangeira para "coupons" (B-M1 da
-- revisão do #99): a marca vinda da lista de fora pode ser de um cupom que um backup antigo ainda não tem, e não pode se perder.
CREATE TABLE "coupon_subject_marks" (
  "id"           UUID        PRIMARY KEY,
  "coupon_id"    UUID        NOT NULL,
  "tombstone_id" UUID        NOT NULL REFERENCES "privacy_tombstones"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "subject_hash" CHAR(64)    NOT NULL CHECK ("subject_hash" ~ '^[0-9a-f]{64}$'),
  "uses"         INTEGER     NOT NULL CHECK ("uses" > 0),
  "expires_at"   TIMESTAMPTZ NOT NULL,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "coupon_subject_marks_coupon_subject_idx" ON "coupon_subject_marks" ("coupon_id", "subject_hash");

-- ---------------------------------------------------------------- G-20: o domínio anonimizado só num cadastro excluído, no formato do token
-- NOT VALID (baixa da revisão do #99): vale para toda linha nova ou alterada; um cadastro ANTIGO com o domínio (o código anterior aceitava a
-- entrada) não trava o deploy — e não abre nada: o domínio não entrega e-mail, e toda entrada passa a recusá-lo.
ALTER TABLE "customers" ADD CONSTRAINT "customers_anonymized_email_ck"
  CHECK (lower("email") NOT LIKE '%@anonimizado.invalid' OR ("deleted_at" IS NOT NULL AND "email" ~ '^removido-[0-9a-f]{24}@anonimizado\.invalid$')) NOT VALID;

-- ---------------------------------------------------------------- exceção ESTREITA no trigger de support_messages (§14.7)
-- A mensagem continua imutável. A única exceção: UPDATE só do `body`, só para o marcador exato, só em mensagem DO CLIENTE e só com a
-- flag da transação `infinity.privacy_anonymize = on` (set_config(…, true): vale só até o fim da transação). DELETE, outra coluna,
-- outro texto, mensagem da equipe ou do sistema, ou sem a flag: recusado como antes.
CREATE OR REPLACE FUNCTION trg_support_messages_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('infinity.privacy_anonymize', true) = 'on'
     AND OLD."author_type" = 'customer'
     AND NEW."body" = '[removido a pedido do titular]'
     AND NEW."id" = OLD."id" AND NEW."case_id" = OLD."case_id" AND NEW."author_type" = OLD."author_type"
     AND NEW."author_user_id" IS NOT DISTINCT FROM OLD."author_user_id" AND NEW."visibility" = OLD."visibility"
     AND NEW."system_code" IS NOT DISTINCT FROM OLD."system_code" AND NEW."client_key" IS NOT DISTINCT FROM OLD."client_key"
     AND NEW."created_at" = OLD."created_at" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'support_messages é imutável (%): mensagens de atendimento não são editadas nem apagadas', TG_OP;
END;
$$ LANGUAGE plpgsql;
