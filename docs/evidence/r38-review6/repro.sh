#!/usr/bin/env bash
# Uso: repro.sh <sha> <tag> <shim.py> <tests-from-ref> <test files...>
# Worktree descartável do SHA revisado + banco `_test` próprio; os testes vêm do ref indicado (versão ORIGINAL, staged);
# o shim é aplicado DEPOIS e o diff completo (worktree × index) é salvo — só o que o shim mudou.
set -euo pipefail
SHA=$1; TAG=$2; SHIM=$3; FROM=$4; shift 4
REPO=<repo>; SP=<scratchpad>
WT=$SP/wt-$TAG; DB=infinity_store_r38${TAG}_test; OUT=$SP/repro/$TAG; mkdir -p $OUT
cd $REPO; rm -rf $WT; git worktree prune; git worktree add -f $WT $SHA >/dev/null 2>&1
cd $WT; ln -s $REPO/node_modules node_modules
sed "s#infinity_store_test#$DB#" $REPO/.env.test > .env.test
for f in "$@"; do if [ "$FROM" = WORKTREE ]; then cp "$REPO/$f" "$f"; else git -C $REPO show "$FROM:$f" > "$f"; fi; git add "$f"; done
python3 $SHIM
git diff > $OUT/shim.diff
set -a; . ./.env.test; set +a
PGPASSWORD=infinity psql -h localhost -U infinity -d postgres -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" >/dev/null 2>&1
node node_modules/prisma/build/index.js generate >/dev/null 2>&1
node node_modules/prisma/build/index.js migrate deploy > $OUT/migrate.log 2>&1
git log --oneline -1 > $OUT/sha.txt
npx vitest run "$@" > $OUT/vitest.raw.log 2>&1 || true
# log sanitizado: sem caminhos locais, sem credenciais, sem códigos de cor
sed -E 's/\x1b\[[0-9;]*m//g; s#'"$WT"'#<worktree>#g; s#'"$REPO"'#<repo>#g; s#postgresql://[^ "]*#postgresql://<redacted>#g' $OUT/vitest.raw.log > $OUT/vitest.log
rm $OUT/vitest.raw.log
cd $REPO; git worktree remove --force $WT; git worktree prune
PGPASSWORD=infinity psql -h localhost -U infinity -d postgres -qc "DROP DATABASE IF EXISTS $DB" >/dev/null 2>&1
grep -E "^\s+(✓|×) |Tests " $OUT/vitest.log | sed 's/^\s*//' | cut -c1-200
