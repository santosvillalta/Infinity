-- Infinity AI — AI-05..AI-07: EXECUÇÃO CONFIRMADA de propostas (docs/02-arquitetura/AI_AGENT_ARCHITECTURE.md §4–§7). Aditiva.
--  1. permissões de EXECUTAR por domínio (`ai.execute.*`, separadas de `ai.propose.*` — decisão do dono) e de PREPARAR os
--     domínios novos (preços, pedidos, orçamentos). Só o papel admin recebe. Executar exige TAMBÉM a permissão do domínio;
--  2. interruptores OPERACIONAIS: `ai.actions.enabled` (todas as execuções; a flag de deploy AI_ACTIONS_ENABLED também é
--     exigida) e `ai.actions.paused` (lista de ações pausadas individualmente, sem deploy);
--  3. `ai_proposals`: estados de execução (executing, succeeded, failed, needs_review), autoridade de execução
--     (`epoch` + `lease_until` — fencing), quem confirmou, resultado e código de erro. Evidência de execução NÃO expira;
--  4. marca idempotente NO EFEITO: `products.source_proposal_id` e `promotions.source_proposal_id` (únicos) e índice único
--     de movimento de estoque com referência `ai_proposal` — uma proposta nunca gera dois efeitos.
-- Nenhuma linha comercial existente é alterada (colunas novas são NULL). Idempotente.
-- Rollback FUNCIONAL (preferido, sem tocar no schema): AI_ACTIONS_ENABLED=false e/ou `ai.actions.enabled=false`.
-- Rollback de schema: docs/rollback/20261027120000_ai_proposal_execution.down.sql (recusa se já houve execução).

INSERT INTO "permissions" ("code") VALUES
  ('ai.execute.products'), ('ai.execute.inventory'), ('ai.execute.promotions'), ('ai.execute.prices'), ('ai.execute.orders'), ('ai.execute.quotes'),
  ('ai.propose.prices'), ('ai.propose.orders'), ('ai.propose.quotes')
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p
  WHERE r."code" = 'admin' AND p."code" IN ('ai.execute.products', 'ai.execute.inventory', 'ai.execute.promotions', 'ai.execute.prices', 'ai.execute.orders', 'ai.execute.quotes',
    'ai.propose.prices', 'ai.propose.orders', 'ai.propose.quotes')
  ON CONFLICT DO NOTHING;

INSERT INTO "settings" ("key", "value", "type", "group", "label", "updated_at") VALUES
  ('ai.actions.enabled', 'true'::jsonb, 'boolean', 'ai', 'Infinity AI: executar propostas confirmadas', now()),
  ('ai.actions.paused', '[]'::jsonb, 'json', 'ai', 'Infinity AI: ações pausadas individualmente', now())
  ON CONFLICT ("key") DO NOTHING;

ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "epoch" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "lease_until" TIMESTAMPTZ;
ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "confirmed_by" UUID REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMPTZ;
ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "executed_at" TIMESTAMPTZ;
ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "result" JSONB;
ALTER TABLE "ai_proposals" ADD COLUMN IF NOT EXISTS "error_code" TEXT;

ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_status_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_status_chk"
  CHECK ("status" IN ('awaiting_confirmation', 'expired', 'cancelled', 'executing', 'succeeded', 'failed', 'needs_review'));
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_tool_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_tool_chk"
  CHECK ("tool" IN ('rascunho_produto', 'entrada_estoque', 'promocao', 'editar_texto_produto', 'preco_canal', 'status_pedido', 'cancelar_pedido', 'etapa_orcamento'));
-- abertas (aguardando, executando, precisa de revisão) não têm encerramento; terminais têm
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_closed_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_closed_chk"
  CHECK (("status" IN ('awaiting_confirmation', 'executing', 'needs_review')) = ("closed_at" IS NULL));
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_close_reason_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_close_reason_chk"
  CHECK ("close_reason" IS NULL OR "close_reason" IN ('expired', 'user', 'superseded', 'revoked', 'changed', 'executed', 'failed'));
ALTER TABLE "ai_proposals" DROP CONSTRAINT IF EXISTS "ai_proposals_execution_chk";
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_execution_chk" CHECK (
  "epoch" >= 0
  AND ("status" <> 'executing' OR ("lease_until" IS NOT NULL AND "confirmed_by" IS NOT NULL AND "confirmed_at" IS NOT NULL))
  AND ("status" <> 'succeeded' OR ("executed_at" IS NOT NULL AND "result" IS NOT NULL AND "confirmed_at" IS NOT NULL))
  AND ("result" IS NULL OR pg_column_size("result") <= 8192)
  AND ("error_code" IS NULL OR length("error_code") <= 64));
CREATE INDEX IF NOT EXISTS "ai_proposals_executing_lease_idx" ON "ai_proposals" ("lease_until") WHERE "status" = 'executing';
CREATE INDEX IF NOT EXISTS "ai_proposals_needs_review_idx" ON "ai_proposals" ("created_at") WHERE "status" = 'needs_review';

-- marca idempotente no EFEITO (uma proposta ⇒ no máximo um efeito, mesmo com queda entre o efeito e a transição)
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "source_proposal_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "products_source_proposal_id_key" ON "products" ("source_proposal_id") WHERE "source_proposal_id" IS NOT NULL;
ALTER TABLE "promotions" ADD COLUMN IF NOT EXISTS "source_proposal_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "promotions_source_proposal_id_key" ON "promotions" ("source_proposal_id") WHERE "source_proposal_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_movements_ai_proposal_ref_key" ON "inventory_movements" ("reference_id") WHERE "reference_type" = 'ai_proposal';
