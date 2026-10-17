-- "Falar com o cliente" — conversa do Atendimento INICIADA PELA LOJA (`origin = 'staff'`), ligada a UMA entidade (orçamento,
-- pedido, solicitação de pós-venda ou devolução). ADITIVA: amplia o CHECK de `origin`, limita o vínculo raiz e garante uma
-- conversa da loja por entidade (índices únicos parciais). Casos existentes não mudam.
-- Ver docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md. Rollback: docs/rollback/20261028170000_support_staff_conversation.down.sql.
ALTER TABLE "support_cases" DROP CONSTRAINT "support_cases_origin_chk";
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_origin_chk" CHECK ("origin" IN ('account','order','return','staff'));
-- caso da loja: no máximo um vínculo raiz (orçamento OU pedido); pós-venda e devolução já exigem o pedido (support_cases_context_chk)
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_staff_root_chk" CHECK ("origin" <> 'staff' OR num_nonnulls("quote_id", "order_id") <= 1);
CREATE UNIQUE INDEX "support_cases_staff_quote_uq" ON "support_cases"("quote_id") WHERE "origin" = 'staff' AND "quote_id" IS NOT NULL;
CREATE UNIQUE INDEX "support_cases_staff_order_uq" ON "support_cases"("order_id")
  WHERE "origin" = 'staff' AND "order_id" IS NOT NULL AND "after_sales_request_id" IS NULL AND "return_case_id" IS NULL;
CREATE UNIQUE INDEX "support_cases_staff_after_sales_uq" ON "support_cases"("after_sales_request_id")
  WHERE "origin" = 'staff' AND "after_sales_request_id" IS NOT NULL AND "return_case_id" IS NULL;
CREATE UNIQUE INDEX "support_cases_staff_return_uq" ON "support_cases"("return_case_id") WHERE "origin" = 'staff' AND "return_case_id" IS NOT NULL;
