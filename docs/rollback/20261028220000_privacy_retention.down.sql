\set ON_ERROR_STOP on
-- Rollback da migration 20261028220000_privacy_retention (LGPD PR-L4; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §7).
-- ORDEM: (1) reverter o CÓDIGO antes (o job, a tela e os comandos usam as tabelas); (2) guardar fora do servidor o que este script apaga;
-- (3) este script. O que a limpeza automática JÁ fez NÃO volta (é o que a lei pede).
-- TRAVAS (no padrão do .down.sql do PR-L2): com pedido no registro ou IP de login guardado, o script RECUSA, salvo:
--   -v registro_salvo=1 — depois de guardar o registro (só máscara e HMAC, sem e-mail), por exemplo:
--      psql "$DATABASE_URL" -c "\copy (SELECT number, kind, channel, subject_ref, subject_mask, status, received_at, due_at, done_at, detail FROM privacy_requests ORDER BY number) TO 'registro-privacidade.csv' CSV HEADER"
--   -v ips_salvos=1 — depois de guardar os IPs de login de cliente (Marco Civil art. 15: 6 meses, sob sigilo — guarde CIFRADO, fora do servidor):
--      psql "$DATABASE_URL" -c "\copy (SELECT customer_id, ip, method, created_at FROM customer_login_events ORDER BY created_at) TO 'ips-login.csv' CSV HEADER"
-- Só um valor VERDADEIRO libera (-v registro_salvo=0 não libera). Rodar com `psql [-v registro_salvo=1] [-v ips_salvos=1] -f`.
-- Ensaio (banco _test, com dados): docs/evidence/lgpd-l4/rollback.log.
\set liberar_registro false
\if :{?registro_salvo}
\if :registro_salvo
\set liberar_registro true
\endif
\endif
\set liberar_ips false
\if :{?ips_salvos}
\if :ips_salvos
\set liberar_ips true
\endif
\endif
\if :liberar_registro
\echo 'registro_salvo definido: o registro dos pedidos de privacidade será apagado (a cópia é a única que fica).'
\else
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "privacy_requests") THEN
    RAISE EXCEPTION 'há pedidos no registro de privacidade: guarde uma cópia (\copy, no cabeçalho deste script) e rode de novo com -v registro_salvo=1';
  END IF;
END $$;
\endif
\if :liberar_ips
\echo 'ips_salvos definido: os IPs de login de cliente serão apagados (a cópia é a única que fica).'
\else
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "customer_login_events") THEN
    RAISE EXCEPTION 'há IPs de login de cliente guardados (Marco Civil): guarde uma cópia cifrada (\copy, no cabeçalho deste script) e rode de novo com -v ips_salvos=1';
  END IF;
END $$;
\endif
BEGIN;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'privacy.manage');
DELETE FROM "permissions" WHERE "code" = 'privacy.manage';
DROP TABLE "customer_login_events";
DROP TABLE "privacy_requests";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028220000_privacy_retention';
COMMIT;
