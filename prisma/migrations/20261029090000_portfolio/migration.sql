-- TRABALHOS (portfólio de manutenção) — docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §2. ADITIVA: só cria duas tabelas e uma
-- permissão; nenhuma tabela, dado comercial (produto, preço, estoque), pedido ou dinheiro existente muda.
-- Rollback (ensaiado num banco _test, log em docs/evidence/trabalhos/rollback.log): docs/rollback/20261029090000_portfolio.down.sql.
-- Os tetos abaixo repetem config/portfolio.ts (2ª barreira; a 1ª é o serviço).

CREATE TABLE "portfolio_cases" (
  "id"           UUID        NOT NULL,
  "slug"         TEXT        NOT NULL CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 80),
  "panel_type"   TEXT        NOT NULL CHECK (char_length(btrim("panel_type")) BETWEEN 1 AND 80),
  "kind"         TEXT        NOT NULL DEFAULT 'repair' CHECK ("kind" IN ('repair','preventive')),
  "problem"      TEXT        NOT NULL CHECK (char_length(btrim("problem")) BETWEEN 1 AND 300),
  "solution"     TEXT        NOT NULL CHECK (char_length(btrim("solution")) BETWEEN 1 AND 600),
  "status"       TEXT        NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft','published')),
  "sort_order"   INTEGER     NOT NULL DEFAULT 0,
  "published_at" TIMESTAMPTZ,
  "version"      INTEGER     NOT NULL DEFAULT 1 CHECK ("version" >= 1),
  "created_by"   UUID,
  "updated_by"   UUID,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"   TIMESTAMPTZ NOT NULL,
  CONSTRAINT "portfolio_cases_pkey" PRIMARY KEY ("id"),
  -- publicado sempre tem data de publicação; rascunho nunca
  CONSTRAINT "portfolio_cases_published_at_check" CHECK (("status" = 'published') = ("published_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "portfolio_cases_slug_key" ON "portfolio_cases"("slug");
CREATE INDEX "portfolio_cases_status_sort_order_idx" ON "portfolio_cases"("status", "sort_order");

CREATE TABLE "portfolio_media" (
  "id"           UUID        NOT NULL,
  "case_id"      UUID        NOT NULL,
  "phase"        TEXT        NOT NULL CHECK ("phase" IN ('before','after')),
  "content_type" TEXT        NOT NULL CHECK ("content_type" IN ('image/jpeg','image/png','image/webp','video/mp4')),
  -- chave gerada no servidor: portfolio/<uuid do trabalho>/<uuid>.<ext>
  "storage_key"  TEXT        NOT NULL CHECK ("storage_key" ~ '^portfolio/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp4)$'),
  "poster_key"   TEXT        CHECK ("poster_key" IS NULL OR "poster_key" ~ '^portfolio/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  "bytes"        INTEGER     NOT NULL CHECK ("bytes" > 0),
  "poster_bytes" INTEGER     CHECK ("poster_bytes" IS NULL OR "poster_bytes" BETWEEN 1 AND 2097152),
  "width"        INTEGER     NOT NULL CHECK ("width" BETWEEN 1 AND 20000),
  "height"       INTEGER     NOT NULL CHECK ("height" BETWEEN 1 AND 20000),
  "duration_ms"  INTEGER,
  "alt"          TEXT        NOT NULL CHECK (char_length(btrim("alt")) BETWEEN 1 AND 160),
  "sort_order"   INTEGER     NOT NULL DEFAULT 0,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_media_pkey" PRIMARY KEY ("id"),
  -- vídeo: MP4 com capa, até 60 s e 20 MB; foto: sem capa nem duração, até 8 MB
  CONSTRAINT "portfolio_media_kind_check" CHECK (
    ("content_type" = 'video/mp4' AND "poster_key" IS NOT NULL AND "poster_bytes" IS NOT NULL
      AND "duration_ms" BETWEEN 1 AND 60000 AND "bytes" <= 20971520)
    OR ("content_type" <> 'video/mp4' AND "poster_key" IS NULL AND "poster_bytes" IS NULL AND "duration_ms" IS NULL AND "bytes" <= 8388608))
);
CREATE UNIQUE INDEX "portfolio_media_storage_key_key" ON "portfolio_media"("storage_key");
CREATE UNIQUE INDEX "portfolio_media_poster_key_key" ON "portfolio_media"("poster_key");
CREATE INDEX "portfolio_media_case_id_phase_sort_order_idx" ON "portfolio_media"("case_id", "phase", "sort_order");
-- RESTRICT: o trabalho só sai depois que o serviço apagou os arquivos e as mídias (nunca a linha sem o arquivo)
ALTER TABLE "portfolio_media" ADD CONSTRAINT "portfolio_media_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "portfolio_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- permissão do painel: só o Administrador (D-1)
INSERT INTO "permissions" ("id", "code") VALUES (gen_random_uuid(), 'portfolio.write') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'portfolio.write'
  ON CONFLICT DO NOTHING;
