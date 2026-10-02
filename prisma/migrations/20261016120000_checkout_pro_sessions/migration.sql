-- Checkout Pro (1ª entrega) — SESSÕES de checkout hospedado. Migration ADITIVA: só cria tabela, funções e triggers; não altera
-- nem apaga nenhuma coluna/dado existente. Checkout Pro fica DESLIGADO por padrão (CHECKOUT_PRO_ENABLED) e sem adapter real:
-- com ele desligado nenhuma sessão existe e o único efeito sobre o fluxo atual é a trava do pedido já tomada por `payOrder`.
-- Contratos externos ainda não comprovados (K1–K6) e análise de consumidores: docs/CHECKOUT_PRO.md.
-- Rollback (fail-closed, só sem sessão que tenha chegado ao Mercado Pago): docs/rollback/20261016120000_checkout_pro_sessions.down.sql
--
-- Estados (fonte única: config/checkout-pro.ts):
--   creating      linha gravada ANTES do POST da preferência (POST único, sem reenvio)
--   open          preferência criada, conta/ambiente conferidos, link entregável até o fim do prazo
--   term_elapsed  prazo da preferência passou (fato de RELÓGIO) — NÃO prova que deixou de ser pagável (K2)
--   unknown       resultado da criação desconhecido (timeout/queda/5xx): pode existir preferência — só a descoberta resolve
--   env_mismatch  preferência CRIADA, mas conta/ambiente divergentes ou não verificáveis: link nunca entregue; NÃO é falha
--                 definitiva (a preferência pode ser usável)
--   failed        prova de que NADA foi criado (a requisição não saiu)
--   closed_proven encerramento COMPROVADO (exige K2 + evidência gravada)
-- Bloqueiam outra sessão e nova cobrança do pedido: creating · open · term_elapsed · unknown · env_mismatch.

CREATE TABLE "checkout_sessions" (
  "id"                    UUID        NOT NULL PRIMARY KEY,
  "order_id"              UUID        NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "gateway"               TEXT        NOT NULL CHECK (length("gateway") BETWEEN 1 AND 40),
  "state"                 TEXT        NOT NULL DEFAULT 'creating'
    CHECK ("state" IN ('creating','open','term_elapsed','unknown','env_mismatch','failed','closed_proven')),
  "amount_cents"          INTEGER     NOT NULL CHECK ("amount_cents" > 0),
  -- meios oferecidos na preferência: cartão e Pix; boleto EXCLUÍDO por decisão de lançamento
  "methods"               TEXT[]      NOT NULL CHECK (cardinality("methods") >= 1 AND "methods" <@ ARRAY['credit_card','pix']::text[]),
  -- chave de idempotência e referência EXCLUSIVAS da sessão, gravadas antes da chamada
  "idempotency_key"       TEXT        NOT NULL UNIQUE CHECK (length("idempotency_key") <= 80),
  "external_reference"    TEXT        NOT NULL UNIQUE CHECK (length("external_reference") <= 64),
  "preference_id"         TEXT        UNIQUE CHECK ("preference_id" IS NULL OR length("preference_id") <= 120),
  "checkout_url"          TEXT        CHECK ("checkout_url" IS NULL OR length("checkout_url") <= 2048),
  -- AMBIENTE ESPERADO (configuração do dono, fixada antes da operação) ≠ valores OBSERVADOS (live_mode/collector_id)
  "expected_environment"  TEXT        NOT NULL CHECK ("expected_environment" IN ('homologation','production')),
  "expected_account_id"   TEXT        NOT NULL CHECK (length("expected_account_id") BETWEEN 1 AND 40),
  "observed_collector_id" TEXT        CHECK ("observed_collector_id" IS NULL OR length("observed_collector_id") <= 40),
  "observed_live_mode"    BOOLEAN,
  -- resultado da conferência: match · mismatch · unverified (sem valor esperado homologado — K6 — ou campo ausente)
  "env_check"             TEXT        CHECK ("env_check" IS NULL OR "env_check" IN ('match','mismatch','unverified')),
  "env_check_detail"      TEXT        CHECK ("env_check_detail" IS NULL OR length("env_check_detail") <= 120),
  -- fim do prazo da preferência (= reserva de estoque de 30 min, SEM extensão automática)
  "term_ends_at"          TIMESTAMPTZ NOT NULL,
  "failure_code"          TEXT        CHECK ("failure_code" IS NULL OR length("failure_code") <= 60),
  "closed_evidence"       JSONB,
  "reconcile_attempts"    INTEGER     NOT NULL DEFAULT 0 CHECK ("reconcile_attempts" >= 0),
  "last_reconciled_at"    TIMESTAMPTZ,
  "next_reconcile_at"     TIMESTAMPTZ,
  "last_reconcile_code"   TEXT        CHECK ("last_reconcile_code" IS NULL OR length("last_reconcile_code") <= 60),
  "created_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- coerência por estado (2ª barreira; a 1ª é o serviço)
  CONSTRAINT "checkout_sessions_open_ck"    CHECK ("state" <> 'open' OR ("preference_id" IS NOT NULL AND "checkout_url" IS NOT NULL AND "env_check" = 'match')),
  CONSTRAINT "checkout_sessions_url_ck"     CHECK ("checkout_url" IS NULL OR "env_check" = 'match'),
  CONSTRAINT "checkout_sessions_env_ck"     CHECK ("state" <> 'env_mismatch' OR ("preference_id" IS NOT NULL AND "env_check" IN ('mismatch','unverified'))),
  CONSTRAINT "checkout_sessions_failed_ck"  CHECK ("state" <> 'failed' OR ("preference_id" IS NULL AND "failure_code" IS NOT NULL)),
  CONSTRAINT "checkout_sessions_closed_ck"  CHECK ("state" <> 'closed_proven' OR "closed_evidence" IS NOT NULL)
);

-- no máximo UMA sessão que bloqueia por pedido (2ª barreira; a 1ª é o serviço sob FOR UPDATE do pedido)
CREATE UNIQUE INDEX "checkout_sessions_one_blocking_uq" ON "checkout_sessions" ("order_id")
  WHERE "state" IN ('creating','open','term_elapsed','unknown','env_mismatch');
CREATE INDEX "checkout_sessions_order_id_idx" ON "checkout_sessions" ("order_id");
-- fila da descoberta (sessões unknown) e do vencimento de prazo
CREATE INDEX "checkout_sessions_reconcile_idx" ON "checkout_sessions" ("next_reconcile_at") WHERE "state" IN ('creating','unknown');
CREATE INDEX "checkout_sessions_term_idx" ON "checkout_sessions" ("term_ends_at") WHERE "state" = 'open';

-- máquina de estados + imutabilidade da identidade. Nenhuma transição volta a liberar o pedido sem prova:
--   unknown → failed NÃO existe (ausência na busca não prova "não criada"); open/term_elapsed/env_mismatch só saem por closed_proven.
CREATE FUNCTION "checkout_session_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."order_id" <> OLD."order_id" OR NEW."gateway" <> OLD."gateway" OR NEW."amount_cents" <> OLD."amount_cents"
     OR NEW."methods" <> OLD."methods" OR NEW."idempotency_key" <> OLD."idempotency_key" OR NEW."external_reference" <> OLD."external_reference"
     OR NEW."expected_environment" <> OLD."expected_environment" OR NEW."expected_account_id" <> OLD."expected_account_id"
     OR NEW."term_ends_at" <> OLD."term_ends_at" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'checkout_session_identity_immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD."preference_id" IS NOT NULL AND NEW."preference_id" IS DISTINCT FROM OLD."preference_id" THEN
    RAISE EXCEPTION 'checkout_session_preference_immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW."state" <> OLD."state" AND NOT (
       (OLD."state" = 'creating'     AND NEW."state" IN ('open','unknown','failed','env_mismatch'))
    OR (OLD."state" = 'unknown'      AND NEW."state" IN ('open','env_mismatch'))
    OR (OLD."state" = 'open'         AND NEW."state" IN ('term_elapsed','closed_proven'))
    OR (OLD."state" = 'term_elapsed' AND NEW."state" = 'closed_proven')
    OR (OLD."state" = 'env_mismatch' AND NEW."state" = 'closed_proven')) THEN
    RAISE EXCEPTION 'checkout_session_invalid_transition % -> %', OLD."state", NEW."state" USING ERRCODE = '23514';
  END IF;
  NEW."updated_at" := now();
  RETURN NEW;
END $$;
CREATE TRIGGER "checkout_session_guard" BEFORE UPDATE ON "checkout_sessions" FOR EACH ROW EXECUTE FUNCTION "checkout_session_guard"();
CREATE FUNCTION "checkout_session_no_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'checkout_session_delete_forbidden' USING ERRCODE = '23514'; END $$;
CREATE TRIGGER "checkout_session_no_delete" BEFORE DELETE ON "checkout_sessions" FOR EACH ROW EXECUTE FUNCTION "checkout_session_no_delete"();

-- EXCLUSÃO MÚTUA entre os dois caminhos de cobrança do MESMO pedido (sessão hospedada × cobrança direta R-37). Os dois serviços
-- já travam o pedido (FOR UPDATE) antes de inserir; os triggers repetem a trava (no-op na mesma transação) e conferem o outro lado.
CREATE FUNCTION "checkout_session_insert_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "OrderStatus";
BEGIN
  IF NEW."state" <> 'creating' THEN RAISE EXCEPTION 'checkout_session_must_start_creating' USING ERRCODE = '23514'; END IF;
  SELECT "status" INTO st FROM "orders" WHERE "id" = NEW."order_id" FOR UPDATE;
  IF st IS DISTINCT FROM 'awaiting_payment' THEN RAISE EXCEPTION 'checkout_session_order_not_awaiting_payment' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM "payments" p WHERE p."order_id" = NEW."order_id" AND (p."creation_status" IN ('requesting','unknown')
       OR (p."creation_status" = 'created' AND p."status" IN ('pending','in_analysis','approved')))) THEN
    RAISE EXCEPTION 'checkout_session_conflicts_live_payment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "checkout_session_insert_guard" BEFORE INSERT ON "checkout_sessions" FOR EACH ROW EXECUTE FUNCTION "checkout_session_insert_guard"();

CREATE FUNCTION "payment_blocked_by_checkout_session"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "orders" WHERE "id" = NEW."order_id" FOR UPDATE;
  IF EXISTS (SELECT 1 FROM "checkout_sessions" s WHERE s."order_id" = NEW."order_id"
       AND s."state" IN ('creating','open','term_elapsed','unknown','env_mismatch')) THEN
    RAISE EXCEPTION 'payment_blocked_by_checkout_session' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "payment_blocked_by_checkout_session" BEFORE INSERT ON "payments" FOR EACH ROW EXECUTE FUNCTION "payment_blocked_by_checkout_session"();
