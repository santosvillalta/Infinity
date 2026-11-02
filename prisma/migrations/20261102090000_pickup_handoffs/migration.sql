-- RETIRADA EXPRESSA POR APP (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §7.1): uma linha por pedido de retirada expressa. O código NÃO é guardado (HMAC).
-- ADITIVA: tabela nova; nenhuma coluna nova em `orders`, nenhum valor novo no enum de status, nenhum dado existente muda.
-- Rollback: docs/rollback/20261102090000_pickup_handoffs.down.sql.
CREATE TABLE "pickup_handoffs" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "code_version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "failed_attempts" INTEGER NOT NULL DEFAULT 0,
  "locked_at" TIMESTAMPTZ,
  "ready_at" TIMESTAMPTZ,
  "collected_at" TIMESTAMPTZ,
  "collected_by_user_id" UUID,
  "pickup_person_note" TEXT,
  "terms_accepted_at" TIMESTAMPTZ NOT NULL,
  "high_value_confirmed_at" TIMESTAMPTZ,
  "high_value_confirmed_by" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "pickup_handoffs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pickup_handoffs_status_chk" CHECK ("status" IN ('pending', 'ready', 'collected', 'voided')),
  CONSTRAINT "pickup_handoffs_counters_chk" CHECK ("code_version" >= 1 AND "failed_attempts" >= 0),
  CONSTRAINT "pickup_handoffs_note_chk" CHECK ("pickup_person_note" IS NULL OR char_length("pickup_person_note") <= 60),
  -- a prova de entrega (decisão 13 do dono): retirado sempre tem data e quem confirmou
  CONSTRAINT "pickup_handoffs_collected_chk" CHECK ("status" <> 'collected' OR ("collected_at" IS NOT NULL AND "collected_by_user_id" IS NOT NULL))
);
CREATE UNIQUE INDEX "pickup_handoffs_order_id_key" ON "pickup_handoffs"("order_id");
ALTER TABLE "pickup_handoffs" ADD CONSTRAINT "pickup_handoffs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pickup_handoffs" ADD CONSTRAINT "pickup_handoffs_collected_by_user_id_fkey" FOREIGN KEY ("collected_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pickup_handoffs" ADD CONSTRAINT "pickup_handoffs_high_value_confirmed_by_fkey" FOREIGN KEY ("high_value_confirmed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
