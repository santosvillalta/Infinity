-- ROLLBACK de 20261016120000_checkout_pro_sessions (Checkout Pro, 1ª entrega). Manual, junto com o rollback do CÓDIGO, logo
-- DEPOIS do de 20261017 (sequência: 17 → 16 → 15 → 14 → … → 06; recusa enquanto 20261017 estiver aplicada). Os scripts 15…06 não dependem desta migration (o único objeto dela que lê
-- colunas da 07 é o guarda de INSERT em checkout_sessions, que só falharia FECHADO), mas reverta esta antes por clareza.
-- FAIL-CLOSED: recusa se QUALQUER sessão chegou — ou pode ter chegado — ao Mercado Pago (todo estado diferente de `failed`, ou
-- qualquer preferência registrada): apagar a tabela perderia a única ligação entre o pedido e um link possivelmente pagável.
-- Sessões `failed` (prova de que nada foi criado) podem ser descartadas; o histórico continua em audit_logs. Requer drenagem.
-- Backup antes.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND (backend_type = 'client backend' OR backend_type IS NULL)) THEN
    RAISE EXCEPTION 'rollback recusado: há outras sessões conectadas ao banco — coloque a loja em manutenção e pare aplicação, webhooks e jobs (drenagem) antes';
  END IF;
END $$;
LOCK TABLE "orders", "payments", "checkout_sessions" IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261017120000_checkout_pro_charges' AND "rolled_back_at" IS NULL) THEN
    RAISE EXCEPTION 'rollback recusado: reverta antes a migration 20261017120000_checkout_pro_charges';
  END IF;
  IF EXISTS (SELECT 1 FROM "checkout_sessions" WHERE "state" <> 'failed' OR "preference_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'rollback recusado: há sessões de Checkout Pro que chegaram (ou podem ter chegado) ao Mercado Pago — resolva-as antes; a versão anterior não as representaria';
  END IF;
END $$;
DROP TRIGGER "payment_blocked_by_checkout_session" ON "payments";
DROP FUNCTION "payment_blocked_by_checkout_session"();
DROP TABLE "checkout_sessions";
DROP FUNCTION "checkout_session_guard"();
DROP FUNCTION "checkout_session_no_delete"();
DROP FUNCTION "checkout_session_insert_guard"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261016120000_checkout_pro_sessions';
COMMIT;
