-- ROLLBACK de 20261010120000_r38_financial_identity (R-38, revisão do Codex). Manual, junto com o rollback do CÓDIGO e
-- ANTES de qualquer rollback anterior (sequência: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06; cada script recusa se o seguinte ainda está aplicado).
-- FAIL-CLOSED: o código anterior (a) escolhe o pagamento do estorno pelo "mais recente", (b) aplica efeitos de pedido por
-- orderId + status, (c) não conhece a obrigação de efeitos pendentes nem a revisão do legado e (d) só aceita UMA exceção por
-- pagamento+tipo. Se o banco depender disso, reverter faria o código antigo agir errado → o script ABORTA sem alterar nada.
-- Concorrência: as tabelas envolvidas ficam travadas contra ESCRITA durante toda a verificação e a alteração (um escritor
-- concorrente espera o fim do script ou o script espera ele terminar — nunca há verificação velha nem alteração parcial).
-- Faça backup antes. Restore de backup NÃO desfaz operações feitas no Mercado Pago depois do backup: ver docs/08-historico/HANDOFF_26C.md
-- §R-38 "Rollback e recuperação" antes de retomar a operação.
BEGIN;
-- DRENAGEM (R-38, 2ª revisão): o rollback só roda com a aplicação, os webhooks e os jobs PARADOS. Qualquer outra sessão
-- conectada a este banco = escritor possível com o código de uma das duas versões ⇒ recusa antes de alterar qualquer coisa.
DO $$ BEGIN
  -- (3ª revisão) conservador: uma role sem pg_read_all_stats enxerga a sessão de OUTRA role com backend_type NULO — conta também
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "payment_refunds", "payment_exceptions" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261011120000_r38_review_guards' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261011120000_r38_review_guards';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "status" IN ('processing','unknown')) THEN
    RAISE EXCEPTION 'rollback recusado: há estornos sem resultado final (processing/unknown) — concilie antes; o código anterior os atribuiria por valor/data';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "status" = 'succeeded' AND "effects_applied_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há estornos concluídos com efeitos pendentes (pagamento/pedido/estoque) — rode o job reconcile-refunds antes';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_refunds" WHERE "review_reason" IS NOT NULL OR "legacy_status" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há estornos em revisão operacional ou reclassificados — o código anterior não preserva essa proveniência';
  END IF;
  IF EXISTS (SELECT 1 FROM "payment_exceptions" GROUP BY "payment_id", "kind" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'rollback recusado: há mais de uma exceção por pagamento+tipo (cobranças adicionais distintas) — o esquema anterior não as representa';
  END IF;
  IF EXISTS (SELECT 1 FROM "payments" p WHERE p."status" IN ('approved','partially_refunded') GROUP BY p."order_id" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'rollback recusado: há pedido com mais de um pagamento aprovado — o código anterior escolheria o alvo do estorno por data';
  END IF;
END $$;
-- identidades preservadas para a recuperação/reaplicação (a migration as restaura exatamente; nunca re-deriva por data)
CREATE TABLE IF NOT EXISTS "r38_rollback_preserved_settlement" ("order_id" UUID PRIMARY KEY, "settled_payment_id" UUID NOT NULL, "preserved_at" TIMESTAMPTZ NOT NULL DEFAULT now());
INSERT INTO "r38_rollback_preserved_settlement" ("order_id", "settled_payment_id")
  SELECT "id", "settled_payment_id" FROM "orders" WHERE "settled_payment_id" IS NOT NULL
  ON CONFLICT ("order_id") DO UPDATE SET "settled_payment_id" = EXCLUDED."settled_payment_id", "preserved_at" = now();

DROP INDEX IF EXISTS "payment_exceptions_payment_kind_charge_uq";
ALTER TABLE "payment_exceptions" ADD CONSTRAINT "payment_exceptions_payment_kind_uq" UNIQUE ("payment_id", "kind");
DROP INDEX IF EXISTS "payment_refunds_review_idx";
DROP INDEX IF EXISTS "payment_refunds_effects_pending_idx";
ALTER TABLE "payment_refunds" DROP COLUMN "legacy_status", DROP COLUMN "review_reason", DROP COLUMN "effects_applied_at";
DROP INDEX IF EXISTS "orders_settled_payment_idx";
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_settled_payment_id_fkey";
ALTER TABLE "orders" DROP COLUMN "settled_payment_id";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261010120000_r38_financial_identity';
COMMIT;
