-- R-37 — criação de COBRANÇA com resultado desconhecido + conciliação. Migration ADITIVA (nada apagado; histórico preservado).
-- Antes: timeout/queda/5xx na criação APAGAVA o registro local; se o Mercado Pago tivesse criado a cobrança, ela ficava sem
-- dono (webhook ignorado) e o cliente podia gerar outra. Agora cada TENTATIVA é persistida antes da chamada e tem estado:
--   requesting (chamada em curso) · created (o gateway confirmou) · failed (evidência de que NÃO criou) ·
--   unknown (pode ter criado — conciliação consulta pelo external_reference exclusivo da tentativa).
-- `payments.status` continua sendo a situação do PAGAMENTO no gateway (pending/approved/...), só com tentativa `created`.
-- Rollback (só sem tentativa requesting/unknown): docs/rollback/20261007120000_payment_creation_reconciliation.down.sql

ALTER TABLE "payments"
  ADD COLUMN "creation_status"     TEXT NOT NULL DEFAULT 'created'
    CHECK ("creation_status" IN ('requesting','created','failed','unknown')),
  -- chave de idempotência da TENTATIVA (derivada do id, gravada antes da chamada): mesma tentativa = mesma cobrança no gateway
  ADD COLUMN "attempt_key"         TEXT UNIQUE CHECK ("attempt_key" IS NULL OR length("attempt_key") <= 80),
  -- referência EXCLUSIVA da tentativa enviada ao gateway (external_reference): permite achar a cobrança sem depender de valor
  ADD COLUMN "external_reference"  TEXT UNIQUE CHECK ("external_reference" IS NULL OR length("external_reference") <= 64),
  ADD COLUMN "failure_code"        TEXT CHECK ("failure_code" IS NULL OR length("failure_code") <= 60),
  ADD COLUMN "reconcile_attempts"  INTEGER NOT NULL DEFAULT 0 CHECK ("reconcile_attempts" >= 0),
  ADD COLUMN "last_reconciled_at"  TIMESTAMPTZ,
  ADD COLUMN "next_reconcile_at"   TIMESTAMPTZ,
  ADD COLUMN "last_reconcile_code" TEXT CHECK ("last_reconcile_code" IS NULL OR length("last_reconcile_code") <= 60);

-- legado: pagamento pendente SEM id no gateway = processo caiu entre a gravação e a resposta (antes desta migration nada o
-- recuperava). Passa a ser conciliado (consulta pelo nº do pedido, referência usada antes); nada é apagado.
UPDATE "payments" SET "creation_status" = 'unknown', "next_reconcile_at" = now(), "last_reconcile_code" = 'legacy_no_external_id'
 WHERE "external_id" IS NULL AND "status" IN ('pending','in_analysis');

-- 2ª barreira (a 1ª é o serviço sob FOR UPDATE do pedido): no máximo UMA tentativa viva por pedido —
-- em curso/desconhecida, ou criada com pagamento ainda ativo. Tentativa recusada/cancelada/falha libera uma nova.
CREATE UNIQUE INDEX "payments_one_live_attempt_uq" ON "payments" ("order_id")
  WHERE "creation_status" IN ('requesting','unknown')
     OR ("creation_status" = 'created' AND "status" IN ('pending','in_analysis','approved'));

-- fila da conciliação (job poll-payments)
CREATE INDEX "payments_creation_reconcile_idx" ON "payments" ("next_reconcile_at") WHERE "creation_status" IN ('requesting','unknown');
