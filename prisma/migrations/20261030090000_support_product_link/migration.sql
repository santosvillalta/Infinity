-- "Tire sua dúvida sobre este produto" (PR 1 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.1): conversa do
-- Atendimento aberta pelo cliente na página do produto, LIGADA AO PRODUTO. ADITIVA: coluna opcional + origem nova + CHECK.
-- Casos existentes não mudam (nenhum tem produto; nenhum tem origem 'product').
-- Rollback: docs/rollback/20261030090000_support_product_link.down.sql.
ALTER TABLE "support_cases" ADD COLUMN "product_id" UUID;
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "support_cases_product_id_idx" ON "support_cases"("product_id");
ALTER TABLE "support_cases" DROP CONSTRAINT "support_cases_origin_chk";
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_origin_chk" CHECK ("origin" IN ('account','order','return','staff','product'));
-- origem 'product' ⇔ produto preenchido; dúvida de produto não se mistura com pedido, orçamento, pós-venda ou devolução
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_product_chk" CHECK (
  ("origin" = 'product') = ("product_id" IS NOT NULL)
  AND ("origin" <> 'product' OR num_nonnulls("order_id", "quote_id", "after_sales_request_id", "return_case_id") = 0));
