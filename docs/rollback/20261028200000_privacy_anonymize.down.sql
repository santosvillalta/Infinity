\set ON_ERROR_STOP on
-- Rollback da migration 20261028200000_privacy_anonymize (LGPD PR-L2; docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14.7, §14.10 e §14.12).
-- ORDEM: (1) ANTES, guardar a lista de lápides fora do servidor: `pnpm ops:privacy-tombstones --saida <pasta>` — um restore futuro
-- ainda precisa dela, e este script apaga a tabela; (2) reverter o CÓDIGO mantendo o `canAccessOrder` com a lápide (ou girar a chave
-- das permissões de pedido): sem isso, o cookie de 90 dias volta a abrir o pedido de quem foi anonimizado (lição V-24); (3) este script.
-- TRAVA (B-M4 da revisão do #99): com qualquer lápide no banco, o script RECUSA, salvo rodado com `-v lista_salva=1` (depois do passo 1).
-- CAMINHO DE VOLTA (ensaiado em docs/evidence/lgpd-l2/rollback-revisao1.log): ao reaplicar a migration, rodar
--   TARGET_DATABASE_URL=<o banco> pnpm ops:privacy-reapply --lista <a cópia do passo 1> --sem-pasta --marcar-restaurado
-- e as lápides e as marcas do cupom voltam (o titular já anonimizado continua anonimizado).
-- O que JÁ foi anonimizado NÃO volta (cadastro, e-mail da foto do pedido, orçamentos, texto das conversas): é o que a lei pede.
-- Rodar com `psql [-v lista_salva=1] -f`. A 1ª linha liga ON_ERROR_STOP (sem ele o psql seguiria para os DROP depois do RAISE), e só um
-- valor VERDADEIRO libera (`-v lista_salva=0` não libera) — conferência do delta do #99. Ensaios: docs/evidence/lgpd-l2/rollback.log (banco
-- novo), rollback-revisao1.log (com dados e lápides) e rollback-revisao2.log (ON_ERROR_STOP e lista_salva=0).
\set liberar false
\if :{?lista_salva}
\if :lista_salva
\set liberar true
\endif
\endif
\if :liberar
\echo 'lista_salva definido: as lápides serão apagadas (a cópia da lista é a única que fica).'
\else
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "privacy_tombstones") THEN
    RAISE EXCEPTION 'há lápides da LGPD neste banco: grave a lista (pnpm ops:privacy-tombstones --saida <pasta>) e rode de novo com -v lista_salva=1';
  END IF;
END $$;
\endif
BEGIN;
DROP TABLE "coupon_subject_marks";
DROP TABLE "privacy_restore_marks";
DROP TABLE "privacy_tombstones";
ALTER TABLE "customers" DROP CONSTRAINT "customers_anonymized_email_ck";

-- a função ORIGINAL (20261001120000_support), sem a exceção
CREATE OR REPLACE FUNCTION trg_support_messages_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'support_messages é imutável (%): mensagens de atendimento não são editadas nem apagadas', TG_OP;
END;
$$ LANGUAGE plpgsql;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028200000_privacy_anonymize';
COMMIT;
