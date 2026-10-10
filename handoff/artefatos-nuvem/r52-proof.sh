#!/usr/bin/env bash
# uso: r52-proof.sh <rótulo> <dir> <next|standalone> <porta> [VAR=valor ...]
S=/tmp/claude-0/-home-user-Infinity/7fdad5c2-c059-5d43-ac14-02963c05cb7f/scratchpad
label=$1; dir=$2; mode=$3; port=$4; shift 4
set -a; . $S/wt-r52/.env.test; set +a; DB="$DATABASE_URL"
base=(PATH="$PATH" HOME="$HOME" NODE_ENV=production DATABASE_URL="$DB" AUTH_SECRET="$(openssl rand -base64 32)" APP_ENCRYPTION_KEY="$(openssl rand -base64 32)" AUTH_URL="http://localhost:$port" NEXT_TELEMETRY_DISABLED=1 PORT=$port HOSTNAME=127.0.0.1)
log=$S/r52-proof-$label.log
cd "$dir"
if [ "$mode" = next ]; then cmd=(node_modules/.bin/next start -p "$port" -H 127.0.0.1); else cmd=(node .next/standalone/server.js); fi
env -i "${base[@]}" "$@" "${cmd[@]}" > "$log" 2>&1 & pid=$!
code=000; for i in $(seq 1 30); do
  sleep 1
  if ! kill -0 $pid 2>/dev/null; then wait $pid; ec=$?; echo "[$label] processo ENCERROU em ~${i}s, código $ec; /api/health nunca respondeu"; break; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$port/api/health)
  if [ "$code" != 000 ]; then echo "[$label] SUBIU: /api/health → HTTP $code em ~${i}s"; kill $pid; wait $pid 2>/dev/null; break; fi
done
echo "  env extra: ${*:-(nenhuma)} · modo: $mode"
grep -v "^\s*$" "$log" | sed "s|$S|<scratch>|g" | head -8 | sed 's/^/  | /'
