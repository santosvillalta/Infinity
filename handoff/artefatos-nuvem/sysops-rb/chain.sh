#!/usr/bin/env bash
# Verifica: banco novo com migrations 1..k  ==  banco completo + rollbacks (k+1..N), para cada rollback existente.
set -uo pipefail
WT=/tmp/claude-0/-home-user-Infinity/7fdad5c2-c059-5d43-ac14-02963c05cb7f/scratchpad/sys-ops
OUT=/tmp/claude-0/-home-user-Infinity/7fdad5c2-c059-5d43-ac14-02963c05cb7f/scratchpad/sysops-rb
BASE=postgresql://infinity:infinity@localhost:5432
cd "$WT"
psql "$BASE/postgres" -qc "DROP DATABASE IF EXISTS infinity_sysops_ref_test" -c "CREATE DATABASE infinity_sysops_ref_test" -c "DROP DATABASE IF EXISTS infinity_sysops_rb_test" -c "CREATE DATABASE infinity_sysops_rb_test"
REF=$BASE/infinity_sysops_ref_test; RB=$BASE/infinity_sysops_rb_test
dump() { pg_dump -s --no-owner --no-privileges -T _prisma_migrations -T _local_migrations "$1" | grep -v '^--' | grep -v '^SET \|^SELECT pg_catalog' | sed '/^$/d' > "$2.schema"
  psql "$1" -tAc "select p.code from permissions p order by 1" > "$2.perms" 2>/dev/null
  psql "$1" -tAc "select r.code||':'||p.code from role_permissions rp join roles r on r.id=rp.role_id join permissions p on p.id=rp.permission_id order by 1" >> "$2.perms" 2>/dev/null; }
i=0; prev=empty
for d in $(ls -d prisma/migrations/*/ | sort); do
  name=$(basename "$d"); i=$((i+1))
  psql "$REF" -q -v ON_ERROR_STOP=1 -f "$d/migration.sql" >/dev/null || { echo "REF FAIL $name"; exit 1; }
  dump "$REF" "$OUT/ref_$name"
done
echo "ref ok ($i migrations)"
DATABASE_URL=$RB pnpm -s prisma migrate deploy >/dev/null 2>&1 || { echo "deploy fail"; exit 1; }
# rollback chain (newest first): script ; migrations it removes ; expected prefix (last migration remaining)
chain=(
 "scripts/dev/rollback-sec01b.sql|20261022120000_quote_viewer_sessions|20261021120000_access_code_verify_marks"
 "scripts/dev/rollback-sec01.sql|20261021120000_access_code_verify_marks 20261020120000_quote_access_codes|20261019120000_checkout_pro_dispute_close_validated"
 "docs/rollback/20261019120000_checkout_pro_dispute_close_validated.down.sql|20261019120000_checkout_pro_dispute_close_validated|20261018120000_checkout_pro_observation_freshness"
 "docs/rollback/20261018120000_checkout_pro_observation_freshness.down.sql|20261018120000_checkout_pro_observation_freshness|20261017120000_checkout_pro_charges"
 "docs/rollback/20261017120000_checkout_pro_charges.down.sql|20261017120000_checkout_pro_charges|20261016120000_checkout_pro_sessions"
 "docs/rollback/20261016120000_checkout_pro_sessions.down.sql|20261016120000_checkout_pro_sessions|20261015120000_r38_provider_status_confirmation"
 "docs/rollback/20261015120000_r38_provider_status_confirmation.down.sql|20261015120000_r38_provider_status_confirmation|20261014120000_r38_refund_effects_guard"
 "docs/rollback/20261014120000_r38_refund_effects_guard.down.sql|20261014120000_r38_refund_effects_guard|20261013120000_r38_refund_effects_obligation"
 "docs/rollback/20261013120000_r38_refund_effects_obligation.down.sql|20261013120000_r38_refund_effects_obligation|20261012120000_r38_evidence_consistency"
 "docs/rollback/20261012120000_r38_evidence_consistency.down.sql|20261012120000_r38_evidence_consistency|20261011120000_r38_review_guards"
 "docs/rollback/20261011120000_r38_review_guards.down.sql|20261011120000_r38_review_guards|20261010120000_r38_financial_identity"
 "docs/rollback/20261010120000_r38_financial_identity.down.sql|20261010120000_r38_financial_identity|20261009120000_payment_exception_guards"
 "docs/rollback/20261009120000_payment_exception_guards.down.sql|20261009120000_payment_exception_guards|20261008120000_payment_exceptions"
 "docs/rollback/20261008120000_payment_exceptions.down.sql|20261008120000_payment_exceptions|20261007120000_payment_creation_reconciliation"
 "docs/rollback/20261007120000_payment_creation_reconciliation.down.sql|20261007120000_payment_creation_reconciliation|20261006120000_refund_reconciliation"
 "docs/rollback/20261006120000_refund_reconciliation.down.sql|20261006120000_refund_reconciliation|20261005120000_support_inbox_seen"
 "scripts/dev/rollback-26a-support-inbox.sql|20261005120000_support_inbox_seen|20261004120000_promotions_central"
 "scripts/dev/rollback-26a-promotions.sql|20261004120000_promotions_central|20261003120000_support_intent_priority"
 "scripts/dev/rollback-26a-support.sql|20261003120000_support_intent_priority|20261002120000_rbac_refunds"
 "scripts/dev/rollback-26a-rbac.sql|20261002120000_rbac_refunds|20261001120000_support"
 "scripts/dev/rollback-26.sql|20261001120000_support|20260930120000_logistics_returns"
 "scripts/dev/rollback-25.sql|20260930120000_logistics_returns|20260929120000_after_sales"
)
for e in "${chain[@]}"; do
  IFS='|' read -r script migs expect <<<"$e"
  if ! psql "$RB" -q -v ON_ERROR_STOP=1 -1 -f "$script" > "$OUT/run_$(basename $script).log" 2>&1; then echo "FAIL-RUN  $script: $(tail -2 $OUT/run_$(basename $script).log | tr '\n' ' ')"; fi
  for m in $migs; do psql "$RB" -qc "DELETE FROM _prisma_migrations WHERE migration_name='$m'" >/dev/null; done
  dump "$RB" "$OUT/rb_after_$(basename $script)"
  s=$(diff "$OUT/ref_$expect.schema" "$OUT/rb_after_$(basename $script).schema" | grep -c '^[<>]')
  p=$(diff "$OUT/ref_$expect.perms" "$OUT/rb_after_$(basename $script).perms" | grep -c '^[<>]')
  echo "$( [ "$s$p" = "00" ] && echo OK || echo DIFF) $(basename $script) -> $expect  schema_diff_lines=$s perm_diff_lines=$p"
done
