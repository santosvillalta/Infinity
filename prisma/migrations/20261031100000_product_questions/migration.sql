-- PERGUNTAS PÚBLICAS na página do produto (PR 2 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.2).
-- ADITIVA: tabela nova + permissão nova. Nada existente muda. A pergunta só aparece na loja com status 'published' (que exige resposta).
-- Rollback: docs/rollback/20261031100000_product_questions.down.sql.
CREATE TABLE "product_questions" (
  "id" UUID NOT NULL,
  "number" BIGSERIAL NOT NULL,
  "product_id" UUID NOT NULL,
  "customer_id" UUID,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "answer_body" TEXT,
  "answered_by_id" UUID,
  "answered_at" TIMESTAMPTZ,
  "published_at" TIMESTAMPTZ,
  "reject_reason" TEXT,
  "decided_at" TIMESTAMPTZ,
  "support_case_id" UUID,
  "create_key" UUID NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ NOT NULL,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "product_questions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_questions_status_chk" CHECK ("status" IN ('pending','published','private','rejected','removed','unpublished')),
  CONSTRAINT "product_questions_body_len" CHECK (char_length("body") BETWEEN 1 AND 500),
  CONSTRAINT "product_questions_answer_len" CHECK ("answer_body" IS NULL OR char_length("answer_body") BETWEEN 1 AND 1000),
  -- só vai à loja com resposta (moderação antes de publicar — decisão B do dono)
  CONSTRAINT "product_questions_published_chk" CHECK ("status" <> 'published' OR ("answer_body" IS NOT NULL AND "published_at" IS NOT NULL AND "answered_at" IS NOT NULL)),
  -- recusa / retirada sempre com motivo da lista fechada
  CONSTRAINT "product_questions_reason_chk" CHECK (("status" NOT IN ('rejected','unpublished') OR "reject_reason" IS NOT NULL)
    AND ("reject_reason" IS NULL OR "reject_reason" IN ('personal_data','offensive','spam','off_topic','duplicate')))
);
CREATE UNIQUE INDEX "product_questions_number_key" ON "product_questions"("number");
CREATE UNIQUE INDEX "product_questions_customer_id_create_key_key" ON "product_questions"("customer_id", "create_key");
CREATE INDEX "product_questions_public_idx" ON "product_questions"("product_id", "published_at" DESC) WHERE "status" = 'published';
CREATE INDEX "product_questions_pending_idx" ON "product_questions"("created_at") WHERE "status" = 'pending';
CREATE INDEX "product_questions_customer_id_created_at_idx" ON "product_questions"("customer_id", "created_at");
CREATE INDEX "product_questions_product_id_idx" ON "product_questions"("product_id");
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_answered_by_id_fkey" FOREIGN KEY ("answered_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_support_case_id_fkey" FOREIGN KEY ("support_case_id") REFERENCES "support_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Moderar perguntas e avaliações da loja: Administrador e Atendimento (desenho §3.2)
INSERT INTO "permissions" ("id", "code") VALUES (gen_random_uuid(), 'product_feedback.moderate') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" IN ('admin', 'atendimento') AND p."code" = 'product_feedback.moderate'
  ON CONFLICT DO NOTHING;
