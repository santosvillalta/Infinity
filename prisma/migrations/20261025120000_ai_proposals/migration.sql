-- Infinity AI — Bloco 1: PROPOSTAS com prévia validada pelo servidor, SEM execução comercial. Aditiva: nenhuma tabela
-- comercial é tocada e nenhuma linha existente é alterada.
--  1. permissões de PREPARAR proposta por domínio (só admin por padrão). Não concedem execução — nenhuma existe;
--  2. interruptor OPERACIONAL `ai.proposals.enabled` (desliga sem deploy; a flag AI_PROPOSALS_ENABLED também é exigida);
--  3. `ai_proposals`: proposta do PRÓPRIO usuário. Só três estados existem neste bloco (CHECK): aguardando, expirada e
--     cancelada — `executing`/`succeeded` são recusados pelo banco. Sem texto da conversa (só o vínculo, que vira NULL
--     quando a conversa é apagada). Expira 15 min após o preparo; terminais são apagadas 30 dias depois (job purge-ai-history).
-- Idempotente. Rollback: docs/rollback/20261025120000_ai_proposals.down.sql.

INSERT INTO "permissions" ("code") VALUES ('ai.propose.products'), ('ai.propose.inventory'), ('ai.propose.promotions') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p
  WHERE r."code" = 'admin' AND p."code" IN ('ai.propose.products', 'ai.propose.inventory', 'ai.propose.promotions')
  ON CONFLICT DO NOTHING;

INSERT INTO "settings" ("key", "value", "type", "group", "label", "updated_at")
  VALUES ('ai.proposals.enabled', 'true'::jsonb, 'boolean', 'ai', 'Infinity AI: preparar propostas (sem execução)', now())
  ON CONFLICT ("key") DO NOTHING;

CREATE TABLE IF NOT EXISTS "ai_proposals" (
  "id"                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id"           UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "conversation_id"   UUID REFERENCES "ai_conversations"("id") ON DELETE SET NULL,
  "chat_request_id"   UUID REFERENCES "ai_chat_requests"("id") ON DELETE SET NULL,
  "request_key"       UUID NOT NULL,
  "tool"              TEXT NOT NULL,
  "tool_version"      INTEGER NOT NULL,
  "status"            TEXT NOT NULL DEFAULT 'awaiting_confirmation',
  "targets"           JSONB NOT NULL,
  "params"            JSONB NOT NULL,
  "preview"           JSONB NOT NULL,
  "observed"          JSONB NOT NULL,
  "blockers"          JSONB NOT NULL,
  "warnings"          JSONB NOT NULL,
  "fingerprint"       TEXT NOT NULL,
  "perms_fingerprint" TEXT NOT NULL,
  "created_at"        TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at"        TIMESTAMPTZ NOT NULL,
  "closed_at"         TIMESTAMPTZ,
  "close_reason"      TEXT,
  "superseded_by"     UUID,
  CONSTRAINT "ai_proposals_status_chk" CHECK ("status" IN ('awaiting_confirmation', 'expired', 'cancelled')),
  CONSTRAINT "ai_proposals_tool_chk" CHECK ("tool" IN ('rascunho_produto', 'entrada_estoque', 'promocao')),
  CONSTRAINT "ai_proposals_tool_version_chk" CHECK ("tool_version" BETWEEN 1 AND 1000),
  CONSTRAINT "ai_proposals_fingerprint_chk" CHECK ("fingerprint" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "ai_proposals_expiry_chk" CHECK ("expires_at" > "created_at"),
  CONSTRAINT "ai_proposals_closed_chk" CHECK (("status" = 'awaiting_confirmation') = ("closed_at" IS NULL)),
  CONSTRAINT "ai_proposals_close_reason_chk" CHECK ("close_reason" IS NULL OR "close_reason" IN ('expired', 'user', 'superseded')),
  CONSTRAINT "ai_proposals_preview_size" CHECK (pg_column_size("preview") <= 32768),
  CONSTRAINT "ai_proposals_observed_size" CHECK (pg_column_size("observed") <= 16384),
  CONSTRAINT "ai_proposals_targets_size" CHECK (pg_column_size("targets") <= 8192),
  CONSTRAINT "ai_proposals_params_size" CHECK (pg_column_size("params") <= 4096),
  CONSTRAINT "ai_proposals_issues_size" CHECK (pg_column_size("blockers") <= 8192 AND pg_column_size("warnings") <= 8192)
);
-- mesma requisição (refresh, clique duplo, reenvio) nunca cria duas propostas
CREATE UNIQUE INDEX IF NOT EXISTS "ai_proposals_user_id_request_key_key" ON "ai_proposals" ("user_id", "request_key");
CREATE INDEX IF NOT EXISTS "ai_proposals_user_id_status_idx" ON "ai_proposals" ("user_id", "status");
CREATE INDEX IF NOT EXISTS "ai_proposals_chat_request_id_idx" ON "ai_proposals" ("chat_request_id");
CREATE INDEX IF NOT EXISTS "ai_proposals_awaiting_expires_idx" ON "ai_proposals" ("expires_at") WHERE "status" = 'awaiting_confirmation';
CREATE INDEX IF NOT EXISTS "ai_proposals_closed_at_idx" ON "ai_proposals" ("closed_at") WHERE "status" <> 'awaiting_confirmation';
