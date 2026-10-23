-- Rollback da migration 20261028200000_privacy_anonymize (LGPD PR-L2; docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §14.7 e §14.10).
-- ORDEM: (1) ANTES, guardar a lista de lápides fora do servidor: `pnpm ops:privacy-tombstones --saida <pasta>` — um restore futuro
-- ainda precisa dela, e este script apaga a tabela; (2) reverter o CÓDIGO mantendo o `canAccessOrder` com a lápide (ou girar a chave
-- das permissões de pedido): sem isso, o cookie de 90 dias volta a abrir o pedido de quem foi anonimizado (lição V-24); (3) este script.
-- O que JÁ foi anonimizado NÃO volta (cadastro, e-mail da foto do pedido, orçamentos, texto das conversas): é o que a lei pede.
-- Um cadastro já anonimizado continua com o e-mail no domínio `anonimizado.invalid`: sem o CHECK, nada mais impede um cadastro VIVO
-- nesse domínio (o código antigo também não recusa a entrada).
-- Rodar com `psql -v ON_ERROR_STOP=1 -f`. Ensaio: docs/evidence/lgpd-l2/rollback.log.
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
