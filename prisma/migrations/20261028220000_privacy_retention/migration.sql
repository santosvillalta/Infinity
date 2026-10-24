-- LGPD, PR-L4 — registro dos pedidos do titular, IP do login de cliente e a permissão do painel
-- (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §3 e §5). Só cria tabelas e uma permissão: nenhum dado existente muda.
-- Rollback (ensaiado): docs/rollback/20261028220000_privacy_retention.down.sql.

-- ---------------------------------------------------------------- registro dos pedidos (G-12): SEM o e-mail real, SEM texto da equipe
CREATE TABLE "privacy_requests" (
  "id"                 UUID        PRIMARY KEY,
  "number"             SERIAL      UNIQUE,
  "kind"               TEXT        NOT NULL CHECK ("kind" IN ('confirmation','access','export','correction','anonymize','other')),
  "channel"            TEXT        NOT NULL CHECK ("channel" IN ('email','panel','terminal','account')),
  -- HMAC do e-mail normalizado (comparação EXATA; nunca ILIKE/contains — V-55) e a máscara a***@dominio para a tela
  "subject_ref"        CHAR(16)    NOT NULL CHECK ("subject_ref" ~ '^[0-9a-f]{16}$'),
  "subject_mask"       TEXT        NOT NULL CHECK (length("subject_mask") <= 260 AND "subject_mask" ~ '^[^@\s]\*\*\*@[^@\s]+$'),
  "customer_id"        UUID        REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "status"             TEXT        NOT NULL DEFAULT 'open' CHECK ("status" IN ('open','in_progress','done','refused','cancelled')),
  "received_at"        TIMESTAMPTZ NOT NULL,
  "due_at"             TIMESTAMPTZ NOT NULL,
  "done_at"            TIMESTAMPTZ,
  "detail"             JSONB       NOT NULL DEFAULT '{}'::jsonb,
  "created_by_user_id" UUID        REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "operator"           TEXT        CHECK ("operator" IS NULL OR length("operator") <= 120),
  "created_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ("due_at" >= "received_at")
);
CREATE INDEX "privacy_requests_subject_ref_idx" ON "privacy_requests" ("subject_ref");
CREATE INDEX "privacy_requests_status_due_idx" ON "privacy_requests" ("status", "due_at");

-- ---------------------------------------------------------------- D-12 (Marco Civil art. 15): IP + hora do login de cliente, 6 meses, sob sigilo
CREATE TABLE "customer_login_events" (
  "id"          UUID        PRIMARY KEY,
  "customer_id" UUID        NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "ip"          TEXT        CHECK ("ip" IS NULL OR length("ip") <= 45),
  "method"      TEXT        NOT NULL CHECK ("method" IN ('password','email_code','google')),
  "created_at"  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "customer_login_events_created_at_idx" ON "customer_login_events" ("created_at");
CREATE INDEX "customer_login_events_customer_idx" ON "customer_login_events" ("customer_id");

-- ---------------------------------------------------------------- permissão do painel: só o Administrador (D-8: o dono atende)
INSERT INTO "permissions" ("code") VALUES ('privacy.manage') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'privacy.manage'
  ON CONFLICT DO NOTHING;
