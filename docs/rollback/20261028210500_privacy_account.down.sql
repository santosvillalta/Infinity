\set ON_ERROR_STOP on
-- Rollback da migration 20261028210500_privacy_account (LGPD PR-L3; docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15.5 e §15.7).
-- ORDEM: (1) reverter o CÓDIGO (sem ele, a tela e o job usariam as tabelas); (2) este script.
-- TRAVA: com exclusão PENDENTE (o cliente pediu e ainda pode cancelar pelo link) ou troca de e-mail com o "não fui eu" ainda VÁLIDO, o script
-- RECUSA, salvo rodado com `-v confirmo_perda=1` — antes, avise quem tem exclusão pendente (ou execute pelo `pnpm ops:privacy-anonymize`)
-- e guarde, fora do servidor, as trocas com "não fui eu" válido (o titular perde o botão de desfazer).
-- O que já foi feito NÃO volta: exclusão concluída (anonimização do PR-L2) e e-mail trocado continuam.
-- Rodar com `psql [-v confirmo_perda=1] -f`. Ensaio: docs/evidence/lgpd-l3/rollback.log (banco _test com dados).
\set liberar false
\if :{?confirmo_perda}
\if :confirmo_perda
\set liberar true
\endif
\endif
\if :liberar
\echo 'confirmo_perda definido: exclusões pendentes e "não fui eu" válidos serão apagados.'
\else
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "account_deletion_requests" WHERE "status" = 'pending')
     OR EXISTS (SELECT 1 FROM "customer_email_changes" WHERE "status" = 'done' AND "revert_until" > now())
     OR EXISTS (SELECT 1 FROM "customer_email_changes" WHERE "status" = 'contested' AND "old_email" IS NOT NULL) THEN
    RAISE EXCEPTION 'há exclusão pendente, troca de e-mail com "não fui eu" válido ou troca contestada à espera do atendimento: resolva/avise os titulares e rode de novo com -v confirmo_perda=1';
  END IF;
END $$;
\endif
BEGIN;
DROP TABLE "account_deletion_requests";
DROP TABLE "customer_email_changes";
DELETE FROM "customer_access_codes" WHERE "purpose" IN ('account_delete', 'email_change_current', 'email_change_new', 'data_export');
DELETE FROM "access_code_failures" WHERE "purpose" IN ('account_delete', 'email_change_current', 'email_change_new', 'data_export');
-- as listas de antes deste PR (com `login`, do PR do Google M-1, 20261028210000)
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset','quote_access','quote_list'));
ALTER TABLE "access_code_failures" DROP CONSTRAINT IF EXISTS "access_code_failures_purpose_check";
ALTER TABLE "access_code_failures" ADD CONSTRAINT "access_code_failures_purpose_check"
  CHECK ("purpose" IN ('order_lookup','verify_email','password_reset','quote_access','quote_list','login'));
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028210500_privacy_account';
COMMIT;
