-- REMOÇÃO do SEC-01 no banco (migrations 20261020120000_quote_access_codes e 20261021120000_access_code_verify_marks).
-- Desfaz SÓ o que elas criaram.
-- NÃO é o rollback normal. O rollback seguro é QUOTE_PUBLIC_ACCESS=closed (sem banco) — ver docs/05-seguranca/SEC-01_ORCAMENTO_PUBLICO.md §2.
-- NUNCA use isto para voltar a uma imagem anterior ao SEC-01: ela reabre ver/aceitar/recusar orçamento por número + e-mail
-- (e roda sobre o schema novo sem precisar deste script). Use só ao SUBSTITUIR o SEC-01 por correção equivalente sem quote_id.
-- Ordem obrigatória: (1) QUOTE_PUBLIC_ACCESS=closed em todas as instâncias; (2) deploy da imagem substituta e DRENAGEM —
-- nenhuma instância do SEC-01 atendendo (ela lê quote_id em TODOS os códigos de acesso, inclusive pedido e confirmação);
-- (3) backup (no servidor: pnpm ops:backup-offsite — o ops:backup é só de desenvolvimento); (3b) se o SEC-01B estiver aplicado, rodar ANTES scripts/dev/rollback-sec01b.sql — o CHECK
--     de `purpose` recriado abaixo não aceita `quote_list` (falharia, sem gravar nada) e a tabela `access_code_verify_marks`,
--     apagada abaixo, também é usada pelo SEC-01B; (4) este script em transação; (5) remover a linha da migration:
--   DELETE FROM _prisma_migrations WHERE migration_name IN ('20261020120000_quote_access_codes', '20261021120000_access_code_verify_marks');
-- Efeito: apaga só os códigos 'quote_access' (temporários, 10 min). Orçamentos, pedidos, códigos das outras finalidades e
-- dados comerciais são preservados (verificado em banco descartável; ver doc §3).
--   psql -v ON_ERROR_STOP=1 -1 -f scripts/dev/rollback-sec01.sql
DROP TABLE IF EXISTS "access_code_verify_marks";   -- marca transitória, sempre vazia
DELETE FROM "customer_access_codes" WHERE "purpose" = 'quote_access';
DROP INDEX IF EXISTS "customer_access_codes_quote_id_idx";
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_quote_check";
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset'));
ALTER TABLE "customer_access_codes" DROP COLUMN IF EXISTS "quote_id";
