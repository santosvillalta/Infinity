-- Etapa 23D.3B — acompanhamento humano do Centro de Atenção. NÃO guarda métricas: só o estado humano,
-- as observações de detecção (datas) e uma assinatura mínima para detectar nova evidência.
CREATE TABLE "attention_items" (
  "attention_id"        TEXT PRIMARY KEY,                      -- id determinístico da 23D.3A (família + produto/canal)
  "family"              TEXT NOT NULL,
  "product_id"          UUID REFERENCES "products"("id") ON DELETE SET NULL,
  "channel"             TEXT,
  "state"               TEXT NOT NULL DEFAULT 'aberto' CHECK ("state" IN ('aberto','em_analise','acompanhado','resolvido','ignorado')),
  "first_detected_at"   TIMESTAMPTZ NOT NULL,
  "last_detected_at"    TIMESTAMPTZ NOT NULL,
  "last_observed_day"   DATE NOT NULL,                         -- dia (São Paulo) da última observação registrada
  "observed_days"       INTEGER NOT NULL DEFAULT 1 CHECK ("observed_days" >= 1),
  "signal_types"        TEXT[] NOT NULL,                       -- tipos de insight presentes na última detecção
  "last_priority"       TEXT NOT NULL CHECK ("last_priority" IN ('alta','media','baixa')),
  "resolution_signature" JSONB,                                -- {types, priority} no momento de resolver/ignorar
  "new_evidence_at"     TIMESTAMPTZ,
  "resolved_at"         TIMESTAMPTZ,
  "ignored_at"          TIMESTAMPTZ,
  "seen_at"             TIMESTAMPTZ,
  "seen_by"             UUID,
  "updated_by"          UUID,
  "version"             INTEGER NOT NULL DEFAULT 1,            -- concorrência otimista nas mudanças humanas
  "created_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "attention_items_state_idx" ON "attention_items" ("state", "updated_at" DESC);

CREATE TABLE "attention_events" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "attention_id" TEXT NOT NULL REFERENCES "attention_items"("attention_id") ON DELETE CASCADE,
  "type"         TEXT NOT NULL CHECK ("type" IN ('detectado','em_analise','acompanhado','resolvido','ignorado','reaberto','nova_evidencia')),
  "from_state"   TEXT,
  "to_state"     TEXT,
  "actor_id"     UUID,                                           -- NULL = sistema (detecção)
  "note"         TEXT CHECK ("note" IS NULL OR char_length("note") <= 280),
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "attention_events_item_idx" ON "attention_events" ("attention_id", "created_at");
