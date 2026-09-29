-- R-37 (conclusão) — EXCEÇÕES FINANCEIRO-OPERACIONAIS. Migration ADITIVA.
-- Dinheiro recebido que NÃO pode seguir o fluxo normal deixa de existir só em auditoria:
--   paid_without_stock          aprovado (em geral tardio) e o estoque do pedido já não existe → pedido pago, mas SEM expedição
--   paid_on_cancelled_order     aprovado depois de o pedido ter sido cancelado → cancelamento preservado, dinheiro preservado
--   unmatched_provider_payment  cobrança do gateway que não pôde ser ligada à tentativa (conflito com outra tentativa viva)
-- Nada é estornado nem cancelado automaticamente: resolução só por domínio (estoque alocado, estorno concluído ou decisão
-- registrada por quem tem permissão financeira). Abertura idempotente: UMA por (pagamento, tipo).
-- Rollback (só sem nenhuma linha): docs/rollback/20261008120000_payment_exceptions.down.sql

CREATE TABLE "payment_exceptions" (
  "id"              UUID        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "order_id"        UUID        NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  "payment_id"      UUID        NOT NULL REFERENCES "payments"("id") ON DELETE RESTRICT,
  "kind"            TEXT        NOT NULL CHECK ("kind" IN ('paid_without_stock','paid_on_cancelled_order','unmatched_provider_payment')),
  "status"          TEXT        NOT NULL DEFAULT 'open' CHECK ("status" IN ('open','resolved')),
  -- só dado operacional (itens/quantidades faltantes, id da cobrança no gateway); nunca dado do pagador ou de cartão
  "detail"          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  "resolution"      TEXT        CHECK ("resolution" IS NULL OR "resolution" IN ('stock_allocated','refunded','manual')),
  "resolution_note" TEXT        CHECK ("resolution_note" IS NULL OR length("resolution_note") <= 500),
  "resolved_by"     UUID,
  "opened_at"       TIMESTAMPTZ NOT NULL DEFAULT now(),
  "resolved_at"     TIMESTAMPTZ,
  CONSTRAINT "payment_exceptions_resolution_ck" CHECK (("status" = 'open') = ("resolved_at" IS NULL) AND ("status" = 'open') = ("resolution" IS NULL)),
  CONSTRAINT "payment_exceptions_payment_kind_uq" UNIQUE ("payment_id", "kind")
);
CREATE INDEX "payment_exceptions_open_idx" ON "payment_exceptions" ("order_id") WHERE "status" = 'open';

-- 2ª barreira (a 1ª é o serviço): pedido pago SEM estoque alocado não entra em preparação/envio/entrega.
CREATE FUNCTION "orders_block_fulfillment_without_stock"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_exceptions" e WHERE e."order_id" = NEW."id" AND e."status" = 'open' AND e."kind" = 'paid_without_stock') THEN
    RAISE EXCEPTION 'pedido % com pagamento recebido sem estoque alocado: expedição bloqueada até a resolução', NEW."number"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "trg_orders_block_fulfillment_without_stock" BEFORE UPDATE OF "status" ON "orders"
  FOR EACH ROW WHEN (NEW."status" IN ('preparing','shipped','delivered') AND NEW."status" IS DISTINCT FROM OLD."status")
  EXECUTE FUNCTION "orders_block_fulfillment_without_stock"();
