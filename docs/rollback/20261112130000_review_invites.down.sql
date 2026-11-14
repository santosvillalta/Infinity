-- ROLLBACK da migration 20261112130000_review_invites (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md §5).
-- ORDEM: 0) desligue o interruptor "Pedir avaliação por e-mail" no painel (e, se for reverter o código, deixe as avaliações desligadas:
--           o convite antigo não conhece o descadastro);
--        1) volte o CÓDIGO (git revert do merge + deploy): o código novo lê estas tabelas;
--        2) rode este arquivo. A LISTA DE DESCADASTRO SE PERDE (guardava só HMAC): quem pediu para sair pode voltar a receber se o convite for religado.
--           As avaliações já criadas por link continuam (são linhas de product_reviews). Só se perde a marca de "link já usado".
-- Ensaiado num banco _test descartável: docs/evidence/convite-avaliacao-email/rollback.log.
BEGIN;
DROP TABLE IF EXISTS "product_review_invite_uses";
DROP TABLE IF EXISTS "review_invite_optouts";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261112130000_review_invites';
COMMIT;
