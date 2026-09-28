-- Etapa 23D.2 — interpretações de insights por IA: cache por hash do contexto + proveniência auditável.
-- Não guarda prompt bruto, chave de API nem dado pessoal. `cost_scope` separa o que foi gerado COM custo/margem
-- (só visível a quem tem costs.read) do que foi gerado sem.
CREATE TABLE "ai_interpretations" (
  "id"                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "context_hash"        TEXT NOT NULL,
  "insight_id"          TEXT NOT NULL,
  "insight_type"        TEXT NOT NULL,
  "insight_fingerprint" TEXT NOT NULL,
  "cost_scope"          BOOLEAN NOT NULL,
  "product_id"          UUID REFERENCES "products"("id") ON DELETE SET NULL,
  "period_label"        TEXT NOT NULL,
  "provider"            TEXT NOT NULL,
  "model"               TEXT NOT NULL,
  "prompt_version"      TEXT NOT NULL,
  "sources"             JSONB NOT NULL,
  "output"              JSONB NOT NULL,
  "created_by"          UUID,
  "created_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at"          TIMESTAMPTZ NOT NULL,
  CONSTRAINT "ai_interpretations_context_hash_key" UNIQUE ("context_hash"),
  CONSTRAINT "ai_interpretations_output_size" CHECK (pg_column_size("output") <= 16384)
);
CREATE INDEX "ai_interpretations_lookup_idx" ON "ai_interpretations" ("insight_id", "insight_fingerprint", "cost_scope", "created_at" DESC);
