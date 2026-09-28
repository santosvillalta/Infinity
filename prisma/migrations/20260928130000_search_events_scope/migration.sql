-- Etapa 24B.2.5 (complemento) — escopo de origem dos eventos de busca. ADITIVA (só amplia a lista permitida).
-- Do navegador: só busca vista / clique no resultado / clique na sugestão — e só com recibo do servidor (validado no serviço).
-- search_zero_result e search_reformulated são DERIVADOS no servidor (origin = 'server').
-- Rollback: recriar o CHECK com a lista da 20260925120000.
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_browser_scope";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_browser_scope" CHECK ("origin" = 'server' OR (
  "type" IN ('product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
             'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added',
             'search_submitted','search_result_clicked','search_suggestion_clicked')
  AND "order_id" IS NULL));
