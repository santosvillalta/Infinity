-- ROLLBACK da migration 20261031120000_slug_redirects (endereços antigos de produto/categoria — RG-9 / R-184).
-- ORDEM: 1) volte o CÓDIGO (git revert do merge + deploy) — o código novo sem esta tabela quebra a troca de endereço (slug) no painel e a página
--           de produto/categoria quando o endereço não existe (a consulta do redirecionamento falharia);
--        2) rode este arquivo com `psql -v ON_ERROR_STOP=1 -f`. Ele APAGA só a lista de endereços antigos: produtos e categorias não são tocados.
-- Efeito: links antigos que redirecionavam voltam a dar "página não encontrada" (como antes do PR). Sem perda de dado comercial.
BEGIN;
DROP TABLE IF EXISTS "slug_redirects";
-- sem esta linha o `prisma migrate deploy` acharia a migration aplicada e NÃO recriaria a tabela quando o PR voltar (convenção dos outros rollbacks)
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261031120000_slug_redirects';
COMMIT;
