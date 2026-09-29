-- 26C.3 — Estorno com resultado DESCONHECIDO + conciliação com o gateway. Migration ADITIVA (nada é apagado ou convertido).
-- Problema: timeout/queda de conexão depois do gateway executar o estorno virava `failed`, liberava o teto e permitia um
-- segundo estorno do mesmo dinheiro. Agora:
--   · `unknown` = não sabemos se o gateway executou → o valor continua RESERVADO até a conciliação provar o resultado;
--   · `failed` passa a significar só "há evidência de que NÃO executou" (recusa do gateway, requisição não enviada,
--     ausência confirmada na consulta após a janela de tolerância);
--   · `provider_refund_id` guarda o id do estorno NO GATEWAY (`external_id` antigo guardava o id do PAGAMENTO — mantido
--     como está para não reescrever histórico);
--   · campos de conciliação com backoff (tentativas, última/próxima verificação, último código normalizado).
-- Rollback (só se NÃO houver linha `unknown`): ver docs/HANDOFF_26C.md §26C.3 "Rollback".

ALTER TABLE "payment_refunds" DROP CONSTRAINT IF EXISTS "payment_refunds_status_check";
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_status_check"
  CHECK ("status" IN ('processing','succeeded','failed','manual_pending','unknown'));

ALTER TABLE "payment_refunds"
  ADD COLUMN "provider_refund_id"  TEXT CHECK ("provider_refund_id" IS NULL OR length("provider_refund_id") <= 64),
  ADD COLUMN "reconcile_attempts"  INTEGER NOT NULL DEFAULT 0 CHECK ("reconcile_attempts" >= 0),
  ADD COLUMN "last_reconciled_at"  TIMESTAMPTZ,
  ADD COLUMN "next_reconcile_at"   TIMESTAMPTZ,
  ADD COLUMN "last_reconcile_code" TEXT CHECK ("last_reconcile_code" IS NULL OR length("last_reconcile_code") <= 60);

-- um estorno do gateway nunca pode ser atribuído a duas linhas do ledger (conciliação concorrente, dois estornos de mesmo valor)
CREATE UNIQUE INDEX "payment_refunds_provider_refund_uq" ON "payment_refunds" ("payment_id", "provider_refund_id");  -- NULLs não colidem
-- fila da conciliação (job): só o que ainda não tem resultado final
CREATE INDEX "payment_refunds_reconcile_idx" ON "payment_refunds" ("next_reconcile_at") WHERE "status" IN ('processing','unknown');

-- 2ª barreira do teto: `unknown` conta como valor potencialmente devolvido (reservado), igual a processing/succeeded/manual
CREATE OR REPLACE FUNCTION trg_refunds_within_paid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_paid int; v_sum int;
BEGIN
  SELECT amount_cents INTO v_paid FROM payments WHERE id = NEW.payment_id;
  SELECT COALESCE(SUM(amount_cents),0) INTO v_sum FROM payment_refunds
   WHERE payment_id = NEW.payment_id AND status IN ('processing','succeeded','manual_pending','unknown') AND id <> NEW.id;
  IF NEW.status IN ('processing','succeeded','manual_pending','unknown') AND v_sum + NEW.amount_cents > v_paid THEN
    RAISE EXCEPTION 'Estorno ultrapassaria o valor pago (pago %, já estornado %, novo %)', v_paid, v_sum, NEW.amount_cents USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
