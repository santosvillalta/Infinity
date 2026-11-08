-- TRABALHOS: TIPOS DE SERVIÇO EDITÁVEIS NO PAINEL (pedido do dono, 06/11: "deixa eu poder escrever novos tipos ou modificar os
-- existentes por nome"). docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §12 (Arquiteto 30; OK da Coordenação 8 para a migration).
-- ADITIVA: tabela nova `portfolio_kinds` com os 4 tipos iniciais; `portfolio_cases.kind` (texto, já existente) passa a apontar para
-- `portfolio_kinds.code` (chave estrangeira) no lugar do CHECK fixo. Nenhuma linha de trabalho muda (todas são 'repair'/'preventive',
-- que já nascem na tabela). Dinheiro, estoque, pedido, acesso e dado pessoal não são tocados.
--  - `code` = identificador ESTÁVEL (endereço do filtro `/trabalhos?tipo=<code>`, gravado nos trabalhos): nunca muda; o dono muda o NOME.
--  - nome único sem diferenciar maiúsculas/espaços nas pontas; tipo em uso não sai (FK RESTRICT); `active` = aparece para novos cadastros
--    e nos filtros da loja; `maintenance` = aparece na página de Manutenção e usa os textos "Problema encontrado / Solução aplicada".
-- Rollback (ensaiado num banco _test, log em docs/evidence/trabalhos-instalacao/rollback.log): docs/rollback/20261106120000_portfolio_kinds.down.sql.
CREATE TABLE "portfolio_kinds" (
  "code"        TEXT        NOT NULL CHECK ("code" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("code") <= 40),
  "name"        TEXT        NOT NULL CHECK (char_length(btrim("name")) BETWEEN 1 AND 40 AND "name" !~ '[<>[:cntrl:]]'),
  "sort_order"  INTEGER     NOT NULL DEFAULT 0,
  "active"      BOOLEAN     NOT NULL DEFAULT true,
  "maintenance" BOOLEAN     NOT NULL DEFAULT false,
  "created_at"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "portfolio_kinds_pkey" PRIMARY KEY ("code")
);
CREATE UNIQUE INDEX "portfolio_kinds_name_ci_key" ON "portfolio_kinds" (lower(btrim("name")));
CREATE INDEX "portfolio_kinds_sort_idx" ON "portfolio_kinds" ("sort_order");

INSERT INTO "portfolio_kinds" ("code", "name", "sort_order", "active", "maintenance") VALUES
  ('repair',       'Reparo',        0, true, true),
  ('preventive',   'Preventiva',    1, true, true),
  ('installation', 'Instalação',    2, true, false),
  ('other',        'Outro serviço', 3, true, false);

ALTER TABLE "portfolio_cases" DROP CONSTRAINT "portfolio_cases_kind_check";
ALTER TABLE "portfolio_cases" ADD CONSTRAINT "portfolio_cases_kind_fkey"
  FOREIGN KEY ("kind") REFERENCES "portfolio_kinds"("code") ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX "portfolio_cases_kind_idx" ON "portfolio_cases" ("kind");
