-- Checkout Pro (2ª entrega) — COBRANÇAS da sessão. Migration ADITIVA sobre 20261016 (nenhuma coluna/dado existente apagado).
-- Uma sessão (preferência) gera ZERO, UMA ou VÁRIAS cobranças no Mercado Pago. Cada cobrança VALIDADA (referência/preferência,
-- conta recebedora, moeda, valor, ambiente, meio) vira UMA linha em `payments` ligada à sessão (`checkout_session_id`) e passa a
-- usar TODA a máquina existente (liquidação única, exceções, estorno/ledger, obrigação versionada, barreiras). Cobrança que não
-- passa na validação NÃO vira pagamento: fica em `checkout_charge_observations` (pendência visível, sem efeito financeiro).
-- Com o Checkout Pro desligado e sem sessões, nada aqui muda o checkout atual: a única alteração em objeto existente é o índice
-- `payments_one_live_attempt_uq`, recriado com o MESMO predicado restrito às tentativas diretas (`checkout_session_id IS NULL`
-- — verdadeiro para todas as linhas existentes). Locks: DROP/CREATE INDEX travam escrita em `payments` durante a criação
-- (tabela pequena; aplicar com a loja drenada, como as anteriores).
-- Rollback (fail-closed): docs/rollback/20261017120000_checkout_pro_charges.down.sql (antes do de 20261016).

-- 1) cobrança da sessão = pagamento ligado à sessão (sempre descoberto POR ID no gateway; sem chave/referência própria)
ALTER TABLE "payments" ADD COLUMN "checkout_session_id" UUID REFERENCES "checkout_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_checkout_charge_ck" CHECK ("checkout_session_id" IS NULL
  OR ("external_id" IS NOT NULL AND "creation_status" = 'created' AND "attempt_key" IS NULL AND "external_reference" IS NULL));
CREATE INDEX "payments_checkout_session_id_idx" ON "payments" ("checkout_session_id");

-- vínculo imutável e coerente: a sessão é do MESMO pedido
CREATE FUNCTION "payment_checkout_charge_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."checkout_session_id" IS DISTINCT FROM OLD."checkout_session_id" OR NEW."order_id" IS DISTINCT FROM OLD."order_id")
     AND (OLD."checkout_session_id" IS NOT NULL OR NEW."checkout_session_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'checkout_charge_link_immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW."checkout_session_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "checkout_sessions" s WHERE s."id" = NEW."checkout_session_id" AND s."order_id" = NEW."order_id") THEN
    RAISE EXCEPTION 'checkout_charge_session_mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "payment_checkout_charge_guard" BEFORE INSERT OR UPDATE OF "checkout_session_id", "order_id" ON "payments"
  FOR EACH ROW EXECUTE FUNCTION "payment_checkout_charge_guard"();

-- 2) "uma tentativa viva por pedido" (R-37) continua valendo para a cobrança DIRETA; cobranças da sessão podem ser várias
--    (ex.: Pix pendente + cartão em análise) — a exclusão sessão × cobrança direta continua nos triggers de 20261016
DROP INDEX "payments_one_live_attempt_uq";
CREATE UNIQUE INDEX "payments_one_live_attempt_uq" ON "payments" ("order_id")
  WHERE "checkout_session_id" IS NULL AND ("creation_status" IN ('requesting','unknown')
     OR ("creation_status" = 'created' AND "status" IN ('pending','in_analysis','approved')));

-- 3) a trava "sessão bloqueia nova cobrança" deixa passar só as cobranças DA PRÓPRIA sessão (coerência garantida acima)
CREATE OR REPLACE FUNCTION "payment_blocked_by_checkout_session"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "orders" WHERE "id" = NEW."order_id" FOR UPDATE;
  IF NEW."checkout_session_id" IS NOT NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM "checkout_sessions" s WHERE s."order_id" = NEW."order_id"
       AND s."state" IN ('creating','open','term_elapsed','unknown','env_mismatch')) THEN
    RAISE EXCEPTION 'payment_blocked_by_checkout_session' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- 4) sessão: descoberta periódica de cobranças e pedido de expiração (cancelamento). Divergência de ambiente observada DEPOIS
--    de aberta (busca da preferência / cobrança) leva a env_mismatch: o link deixa de ser entregue; a sessão continua bloqueando
ALTER TABLE "checkout_sessions"
  ADD COLUMN "next_discovery_at"   TIMESTAMPTZ,
  ADD COLUMN "last_discovered_at"  TIMESTAMPTZ,
  ADD COLUMN "discovery_attempts"  INTEGER NOT NULL DEFAULT 0 CHECK ("discovery_attempts" >= 0),
  ADD COLUMN "last_discovery_code" TEXT CHECK ("last_discovery_code" IS NULL OR length("last_discovery_code") <= 60),
  ADD COLUMN "expire_requested_at" TIMESTAMPTZ,
  ADD COLUMN "expire_request_code" TEXT CHECK ("expire_request_code" IS NULL OR length("expire_request_code") <= 60);
CREATE INDEX "checkout_sessions_discovery_idx" ON "checkout_sessions" ("next_discovery_at") WHERE "next_discovery_at" IS NOT NULL;

CREATE OR REPLACE FUNCTION "checkout_session_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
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
    OR (OLD."state" = 'open'         AND NEW."state" IN ('term_elapsed','env_mismatch','closed_proven'))
    OR (OLD."state" = 'term_elapsed' AND NEW."state" IN ('env_mismatch','closed_proven'))
    OR (OLD."state" = 'env_mismatch' AND NEW."state" = 'closed_proven')) THEN
    RAISE EXCEPTION 'checkout_session_invalid_transition % -> %', OLD."state", NEW."state" USING ERRCODE = '23514';
  END IF;
  NEW."updated_at" := now();
  RETURN NEW;
END $$;

-- 5) OBSERVAÇÃO de cada cobrança do gateway ligada (ou candidata) a uma sessão — uma linha por id externo, atualizada a cada
--    consulta. `linked` = virou pagamento; `held_*` = dinheiro possivelmente recebido que NÃO passou na validação (sem efeito)
CREATE TABLE "checkout_charge_observations" (
  "id"                 UUID        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "external_id"        TEXT        NOT NULL UNIQUE CHECK ("external_id" ~ '^[0-9]{1,20}$'),
  "session_id"         UUID        REFERENCES "checkout_sessions"("id") ON DELETE RESTRICT,
  "order_id"           UUID        REFERENCES "orders"("id") ON DELETE RESTRICT,
  "payment_id"         UUID        UNIQUE REFERENCES "payments"("id") ON DELETE RESTRICT,
  "verdict"            TEXT        NOT NULL CHECK ("verdict" IN ('linked','held_identity','held_account','held_environment','held_currency','held_amount','held_method','held_conflict')),
  "verdict_detail"     TEXT        CHECK ("verdict_detail" IS NULL OR length("verdict_detail") <= 200),
  "provider_status"    TEXT        CHECK ("provider_status" IS NULL OR length("provider_status") <= 40),
  "status_detail"      TEXT        CHECK ("status_detail" IS NULL OR length("status_detail") <= 80),
  "external_reference" TEXT        CHECK ("external_reference" IS NULL OR length("external_reference") <= 64),
  "merchant_order_id"  TEXT        CHECK ("merchant_order_id" IS NULL OR "merchant_order_id" ~ '^[0-9]{1,20}$'),
  "collector_id"       TEXT        CHECK ("collector_id" IS NULL OR length("collector_id") <= 40),
  "currency_id"        TEXT        CHECK ("currency_id" IS NULL OR length("currency_id") <= 8),
  "amount_cents"       INTEGER,
  "live_mode"          BOOLEAN,
  "is_test"            BOOLEAN,
  "payment_type_id"    TEXT        CHECK ("payment_type_id" IS NULL OR length("payment_type_id") <= 40),
  "payment_method_id"  TEXT        CHECK ("payment_method_id" IS NULL OR length("payment_method_id") <= 40),
  "installments"       INTEGER     CHECK ("installments" IS NULL OR "installments" BETWEEN 1 AND 99),
  -- disputa aberta no gateway (in_mediation / charged_back): bloqueia expedição; efeito financeiro só com contrato K4
  "dispute_open"       BOOLEAN     NOT NULL DEFAULT false,
  "first_source"       TEXT        NOT NULL CHECK (length("first_source") <= 20),
  "last_source"        TEXT        NOT NULL CHECK (length("last_source") <= 20),
  "observations"       INTEGER     NOT NULL DEFAULT 1 CHECK ("observations" >= 1),
  "first_observed_at"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "last_observed_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "checkout_charge_obs_linked_ck" CHECK ("verdict" <> 'linked' OR ("session_id" IS NOT NULL AND "order_id" IS NOT NULL AND "payment_id" IS NOT NULL))
);
CREATE INDEX "checkout_charge_observations_session_id_idx" ON "checkout_charge_observations" ("session_id");
CREATE INDEX "checkout_charge_observations_order_id_idx" ON "checkout_charge_observations" ("order_id");
CREATE INDEX "checkout_charge_obs_attention_idx" ON "checkout_charge_observations" ("last_observed_at") WHERE "verdict" <> 'linked' OR "dispute_open";
CREATE FUNCTION "checkout_charge_obs_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'checkout_charge_observation_delete_forbidden' USING ERRCODE = '23514'; END IF;
  -- identidade imutável; uma vez ligada a um pagamento, a ligação não muda nem some
  IF NEW."external_id" <> OLD."external_id" OR (OLD."payment_id" IS NOT NULL AND NEW."payment_id" IS DISTINCT FROM OLD."payment_id")
     OR (OLD."session_id" IS NOT NULL AND NEW."session_id" IS DISTINCT FROM OLD."session_id")
     OR (OLD."order_id" IS NOT NULL AND NEW."order_id" IS DISTINCT FROM OLD."order_id") THEN
    RAISE EXCEPTION 'checkout_charge_observation_identity_immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "checkout_charge_obs_guard" BEFORE UPDATE OR DELETE ON "checkout_charge_observations" FOR EACH ROW EXECUTE FUNCTION "checkout_charge_obs_guard"();

-- 6) barreira de EXPEDIÇÃO: cobrança da sessão (ligada a pagamento do pedido) com disputa aberta no gateway ou que deixou de
--    passar na validação numa observação posterior → não prepara nem envia (2ª barreira; a 1ª é o serviço)
CREATE FUNCTION "checkout_charge_fulfillment_block"(p_order uuid) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM "checkout_charge_observations" o WHERE o."order_id" = p_order AND o."payment_id" IS NOT NULL AND o."dispute_open") THEN 'provider_dispute'
    WHEN EXISTS (SELECT 1 FROM "checkout_charge_observations" o WHERE o."order_id" = p_order AND o."payment_id" IS NOT NULL AND o."verdict" <> 'linked') THEN 'charge_revalidation_failed'
  END
$$;
CREATE FUNCTION "orders_block_fulfillment_checkout_charge"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  v := "checkout_charge_fulfillment_block"(NEW."id");
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'pedido %: expedição bloqueada — cobrança do Mercado Pago em disputa ou sem validação (%)', NEW."number", v USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "trg_orders_block_fulfillment_checkout_charge" BEFORE UPDATE OF "status" ON "orders"
  FOR EACH ROW WHEN (NEW."status" IN ('preparing','shipped') AND NEW."status" IS DISTINCT FROM OLD."status" AND OLD."status" <> 'cancelled')
  EXECUTE FUNCTION "orders_block_fulfillment_checkout_charge"();
CREATE FUNCTION "shipments_block_fulfillment_checkout_charge"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  IF NOT (NEW."status" IN ('posted','in_transit','delivered','returned','lost') OR NEW."posted_at" IS NOT NULL) THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND (OLD."status" IN ('posted','in_transit','delivered','returned','lost') OR OLD."posted_at" IS NOT NULL) THEN RETURN NEW; END IF;
  v := "checkout_charge_fulfillment_block"(NEW."order_id");
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'expedição bloqueada — cobrança do Mercado Pago em disputa ou sem validação (%)', v USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "trg_shipments_block_fulfillment_checkout_charge" BEFORE INSERT OR UPDATE OF "status", "posted_at" ON "shipments"
  FOR EACH ROW EXECUTE FUNCTION "shipments_block_fulfillment_checkout_charge"();
