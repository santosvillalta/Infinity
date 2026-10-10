#!/usr/bin/env bash
# Estresse do teste de CONCORRÊNCIA (checkout-pro-charges): 4 processos de CPU em segundo plano (`while :; do :; done`) e N rodadas
# de `vitest run tests/db/checkout-pro-charges.test.ts -t "<filtro>"` no diretório DIR (clone/worktree com node_modules, .env.test
# apontando para um banco `_test` e Prisma Client gerado). Sem retry: cada rodada conta. Saída: uma linha por rodada + resumo.
# Uso: DIR=<clone> N=50 FILTRO="CONCORRÊNCIA: webhook" bash stress.sh > saida.log
set -uo pipefail
: "${DIR:?}"; N="${N:-50}"; FILTRO="${FILTRO:-CONCORRÊNCIA: webhook}"
pids=(); for _ in 1 2 3 4; do (while :; do :; done) & pids+=($!); done
trap 'kill "${pids[@]}" 2>/dev/null' EXIT
cd "$DIR"; echo "sha: $(git log --oneline -1)"; echo "carga: 4 processos de CPU; nproc=$(nproc); filtro: $FILTRO; rodadas: $N"
pass=0; fail=0
for i in $(seq 1 "$N"); do
  out=$(npx vitest run tests/db/checkout-pro-charges.test.ts -t "$FILTRO" 2>&1 | sed 's/\x1b\[[0-9;]*m//g')
  if echo "$out" | grep -qE "Tests +[0-9]+ passed" && ! echo "$out" | grep -qE "[0-9]+ failed"; then pass=$((pass+1)); echo "rodada $i: passou"
  else fail=$((fail+1)); echo "rodada $i: FALHOU — $(echo "$out" | grep -m1 -E "timed out|AssertionError|Error:" | cut -c1-160)"; fi
done
echo "RESUMO: $pass passaram, $fail falharam (de $N)"
