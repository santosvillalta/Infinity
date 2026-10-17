#!/usr/bin/env bash
# Ensaio do rollback da 20261028180000_admin_mfa (B1 — R-02/R-125; revisão do PR #69, B-4) num banco DESCARTÁVEL do container de
# teste local. Uso (na raiz do repo): bash <este>
set -u
C=infinity-arqlocal-pg; DB=infinity_admin_mfa_rollback_test
URL="postgresql://infinity:infinity@localhost:5442/$DB"
DOWN=docs/rollback/20261028180000_admin_mfa.down.sql
q() { docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -tA -c "$1"; }
state() {
  echo "  tabelas do B1: $(q "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('admin_sessions','admin_login_challenges','admin_devices','admin_recovery_codes')")"
  echo "  colunas de 2FA em users: $(q "SELECT count(*) FROM information_schema.columns WHERE table_name='users' AND column_name IN ('totp_secret','totp_enabled_at','totp_last_step','totp_pending_secret','totp_pending_at','mfa_failed_count','mfa_locked_until')")"
  echo "  registro da migration: $(q "SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261028180000_admin_mfa'")"
  echo "  pessoas da equipe: $(q "SELECT count(*) FROM users")"
}
echo "== 1. banco descartável $DB e migrations deste branch ($(git rev-parse --short HEAD))"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null 2>&1
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "Applying migration .20261028180000|All migrations" | sed 's/^/  /'
echo "== 2. dado: uma pessoa com 2FA ativo, uma sessão, um aparelho e um código de recuperação"
q "INSERT INTO users (email, name, password_hash, is_active, updated_at, totp_secret, totp_enabled_at, totp_last_step)
   VALUES ('ensaio.b1@exemplo.com', 'Ensaio B1', 'x', true, now(), '\\x00'::bytea, now(), 1)" >/dev/null
q "INSERT INTO admin_devices (id, user_id, token_hash, label, created_at, last_seen_at) SELECT gen_random_uuid(), id, 'h', 'Chrome no Windows', now(), now() FROM users" >/dev/null
q "INSERT INTO admin_sessions (id, user_id, device_id, mfa, activated_at, expires_at, last_seen_at, created_at)
   SELECT gen_random_uuid(), u.id, d.id, true, now(), now() + interval '8 hours', now(), now() FROM users u JOIN admin_devices d ON d.user_id = u.id" >/dev/null
q "INSERT INTO admin_recovery_codes (id, user_id, code_hash, created_at) SELECT gen_random_uuid(), id, 'c', now() FROM users" >/dev/null
echo "  o CHECK de revogação aceita step_up_failed (revisão do #69, P-5): $(q "UPDATE admin_sessions SET revoked_at = now(), revoke_reason = 'step_up_failed' RETURNING revoke_reason")"
state
echo "== 3. rollback (efeito esperado e documentado: apaga 2FA, sessões, aparelhos e códigos; a pessoa continua)"
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < "$DOWN" 2>&1 | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
state
echo "== 4. rodar o rollback de novo (idempotente na estrutura)"
docker exec -i $C psql -U infinity -d $DB -v ON_ERROR_STOP=1 -q < "$DOWN" 2>&1 | grep -v NOTICE | sed 's/^/  psql: /'
echo "  saída do psql: ${PIPESTATUS[0]}"
echo "== 5. reaplicar (migrate deploy) → estrutura de volta, a pessoa sem 2FA (ativa de novo no próximo acesso)"
DATABASE_URL="$URL" pnpm -s prisma migrate deploy 2>&1 | grep -E "Applying migration .20261028180000|All migrations|No pending" | sed 's/^/  /'
state
echo "  2FA da pessoa depois de reaplicar: $(q "SELECT coalesce(totp_enabled_at::text, 'sem 2FA') FROM users")"
echo "== 6. banco descartável apagado"
docker exec $C psql -U infinity -d postgres -qc "DROP DATABASE $DB" && echo "  ok"
