#!/usr/bin/env bash
# R-141 — prova real das imagens de produção (Dockerfile): constrói os estágios `tools` e `app` e roda, contra um Postgres 16
# descartável, o que a produção roda — migrations, UMA rodada dos jobs (worker) e a prontidão no `tools`; o `/api/health` no `app`.
# Falha se o Prisma não achar o motor ("could not locate the Query Engine"), se algum job der erro de inicialização, se o app
# avisar que não detectou o libssl ou se o health não responder 200.
# Uso: bash scripts/ci/docker-image-smoke.sh   (precisa de Docker; ~10 min na 1ª vez). Nada de segredo real: valores aleatórios.
set -euo pipefail
cd "$(dirname "$0")/../.."
ID="r141smoke-$$"
NET="$ID-net"; PG="$ID-pg"; APP="$ID-app"
TOOLS_IMG="infinity-smoke-tools:$ID"; APP_IMG="infinity-smoke-app:$ID"
LOG="$(mktemp -d)"
limpar() { docker rm -f "$PG" "$APP" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true
  docker rmi -f "$TOOLS_IMG" "$APP_IMG" >/dev/null 2>&1 || true; rm -rf "$LOG"; }
trap limpar EXIT
falha() { echo "FALHOU: $*"; exit 1; }

echo "== build (tools e app)"
docker build -q --target tools -t "$TOOLS_IMG" . >/dev/null
docker build -q --target app -t "$APP_IMG" --build-arg NEXT_PUBLIC_SITE_URL=https://smoke.invalid . >/dev/null

echo "== Postgres 16 descartável"
docker network create "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" -e POSTGRES_USER=smoke -e POSTGRES_PASSWORD=smoke -e POSTGRES_DB=smoke_test postgres:16 >/dev/null
for i in $(seq 1 30); do docker exec "$PG" pg_isready -U smoke -q 2>/dev/null && break; sleep 2; done

# ambiente de PRODUÇÃO (as guardas de subida valem), sem nenhuma integração real e sem PRISMA_QUERY_ENGINE_LIBRARY
ENVS=(-e NODE_ENV=production -e APP_ENV= -e "DATABASE_URL=postgresql://smoke:smoke@$PG:5432/smoke_test"
  -e NEXT_PUBLIC_SITE_URL=https://smoke.invalid -e AUTH_URL=https://smoke.invalid
  -e CLIENT_IP_SOURCE=x-real-ip -e TRUSTED_PROXY_HOPS=1
  -e "AUTH_SECRET=$(openssl rand -base64 48 | tr -d '\n')" -e "APP_ENCRYPTION_KEY=$(openssl rand -base64 32 | tr -d '\n')"
  -e UPLOAD_DIR=/tmp/uploads -e PRIVATE_UPLOAD_DIR=/tmp/private)

echo "== tools: migrations"
docker run --rm --network "$NET" "${ENVS[@]}" "$TOOLS_IMG" pnpm db:migrate > "$LOG/migrate.log" 2>&1 || { tail -20 "$LOG/migrate.log"; falha "migrations"; }

echo "== tools: uma rodada dos jobs (worker)"
docker run --rm --network "$NET" "${ENVS[@]}" "$TOOLS_IMG" pnpm jobs:once > "$LOG/jobs.log" 2>&1 || true
{ grep -E '"event":"job\.(ok|error)"' "$LOG/jobs.log" || true; } | sed -E 's/"error":"([^"]{0,140})[^"]*"/"error":"\1…"/' | cut -c1-220
grep -q 'could not locate the Query Engine' "$LOG/jobs.log" && falha "worker sem motor do Prisma"
grep -q '"event":"job.error"' "$LOG/jobs.log" && falha "job com erro"
grep -q '"event":"job.ok"' "$LOG/jobs.log" || { tail -15 "$LOG/jobs.log" | cut -c1-220; falha "nenhum job rodou"; }

echo "== tools: prontidão (espera-se BLOCKED pela configuração; o que importa é conectar no banco)"
docker run --rm --network "$NET" "${ENVS[@]}" "$TOOLS_IMG" pnpm ops:readiness > "$LOG/ready.log" 2>&1 || true
grep -q 'could not locate the Query Engine' "$LOG/ready.log" && falha "prontidão sem motor do Prisma"
{ grep -E 'Conexão com o banco|Resultado' "$LOG/ready.log" || true; } | cut -c1-160
grep -E 'Conexão com o banco' "$LOG/ready.log" | grep -q READY || falha "prontidão não conectou no banco"

echo "== app: /api/health"
docker run -d --name "$APP" --network "$NET" "${ENVS[@]}" "$APP_IMG" >/dev/null
ok=""
for i in $(seq 1 30); do
  if docker exec "$APP" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then ok=1; break; fi
  sleep 2
done
docker logs "$APP" > "$LOG/app.log" 2>&1 || true
[ -n "$ok" ] || { tail -20 "$LOG/app.log"; falha "app sem /api/health 200"; }
grep -q 'failed to detect the libssl' "$LOG/app.log" && falha "app não detectou o libssl (motor do Prisma escolhido às cegas)"
echo "== app: sharp (fotos leves) carrega e converte WebP na imagem de produção"
docker exec "$APP" node -e "const s=require('sharp');s({create:{width:64,height:64,channels:3,background:'#336699'}}).png().toBuffer().then(b=>s(b).resize({width:32}).webp().toBuffer()).then(()=>process.exit(0)).catch(()=>process.exit(1))" || falha "sharp não carrega/converte na imagem app (a rota /fotos cairia no original; deploy NÃO deve seguir sem corrigir)"
echo "== OK: tools (migrations, jobs, prontidão) e app (/api/health) com o motor do Prisma certo"
