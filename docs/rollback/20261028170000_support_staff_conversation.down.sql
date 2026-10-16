-- Rollback da migration 20261028170000_support_staff_conversation ("Falar com o cliente"). Só depois que nenhuma imagem deste
-- PR estiver atendendo.
-- ATÔMICO e FAIL-CLOSED (revisão do PR #62, M-2; mesmo padrão do rollback do R-87): o código ANTERIOR lista, abre, conta e deixa
-- responder pela conta usando só o `customer_id` do caso — uma conversa iniciada pela loja que virasse `account` apareceria na
-- "Minha conta" de quem a sessão não prova ser o dono (pedido feito sem conta, R-87; orçamento com e-mail trocado ou digitado
-- errado, R-111/R-120). Por isso a tabela fica travada ANTES da checagem e, com alguma conversa `staff`, NADA é revertido: faça o
-- rollback PARA A FRENTE (FALAR_COM_O_CLIENTE.md §7) e decida o destino dessas conversas antes — nunca reescrever em silêncio.
-- Reverter SÓ o código, sem este script, tem o mesmo efeito de exposição: também é proibido enquanto houver conversa `staff`.
-- Rodar com `psql -v ON_ERROR_STOP=1 -f`. Ensaio: docs/evidence/falar-com-o-cliente/rollback-rehearsal.sh (+ rollback.log).
BEGIN;
LOCK TABLE "support_cases" IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "support_cases" WHERE "origin" = 'staff') THEN
    RAISE EXCEPTION 'rollback recusado: há conversas iniciadas pela loja (origin = staff) — o código anterior as mostraria na conta; faça o rollback para a frente (FALAR_COM_O_CLIENTE.md §7)';
  END IF;
END $$;
DROP INDEX IF EXISTS "support_cases_staff_quote_uq";
DROP INDEX IF EXISTS "support_cases_staff_order_uq";
DROP INDEX IF EXISTS "support_cases_staff_after_sales_uq";
DROP INDEX IF EXISTS "support_cases_staff_return_uq";
ALTER TABLE "support_cases" DROP CONSTRAINT IF EXISTS "support_cases_staff_root_chk";
ALTER TABLE "support_cases" DROP CONSTRAINT "support_cases_origin_chk";
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_origin_chk" CHECK ("origin" IN ('account','order','return'));
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028170000_support_staff_conversation';
COMMIT;
