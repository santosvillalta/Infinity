-- Etapa 26A.2 — atendimento conversacional: TIPO da conversa, RELÓGIO de espera da equipe e ELEVAÇÃO manual de prioridade.
-- ADITIVA: só colunas novas (nulas), CHECKs, índice e FK SET NULL. Nada é apagado; a coluna legada "priority" fica.
-- Backfill (sem inventar): intent = NULL para o histórico; waiting_since = última mensagem do cliente (ou criação) SÓ
-- nos casos que hoje aguardam a equipe; prioridade "high" manual antiga → elevação manual "high" com motivo explícito.
-- Rollback: scripts/dev/rollback-26a-support.sql

ALTER TABLE "support_cases"
  ADD COLUMN "intent" TEXT,
  ADD COLUMN "waiting_since" TIMESTAMPTZ,
  ADD COLUMN "priority_override" TEXT,
  ADD COLUMN "priority_override_reason" TEXT,
  ADD COLUMN "priority_override_by_id" UUID,
  ADD COLUMN "priority_override_at" TIMESTAMPTZ;

UPDATE "support_cases" SET "waiting_since" = COALESCE("last_customer_message_at", "created_at") WHERE "status" = 'waiting_staff';
UPDATE "support_cases" SET "priority_override" = 'high', "priority_override_reason" = 'Prioridade alta definida manualmente antes da Etapa 26A',
  "priority_override_at" = "updated_at" WHERE "priority" = 'high' AND "status" <> 'resolved';

ALTER TABLE "support_cases"
  ADD CONSTRAINT "support_cases_intent_chk" CHECK ("intent" IS NULL OR "intent" IN ('question','problem','complaint')),
  -- o relógio existe exatamente quando a equipe deve resposta
  ADD CONSTRAINT "support_cases_waiting_since_chk" CHECK (("status" = 'waiting_staff') = ("waiting_since" IS NOT NULL)),
  ADD CONSTRAINT "support_cases_override_chk" CHECK ("priority_override" IS NULL OR "priority_override" IN ('attention','high','urgent')),
  ADD CONSTRAINT "support_cases_override_reason_chk" CHECK (
    ("priority_override" IS NULL AND "priority_override_reason" IS NULL) OR
    -- IS NOT NULL explícito: sem ele, char_length(NULL) BETWEEN … = NULL e a CHECK deixaria passar (achado no teste)
    ("priority_override" IS NOT NULL AND "priority_override_reason" IS NOT NULL AND char_length("priority_override_reason") BETWEEN 5 AND 200)),
  ADD CONSTRAINT "support_cases_priority_override_by_id_fkey" FOREIGN KEY ("priority_override_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "support_cases_status_waiting_since_idx" ON "support_cases"("status", "waiting_since");
