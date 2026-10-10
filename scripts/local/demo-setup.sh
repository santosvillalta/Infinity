#!/usr/bin/env bash
# Preparação da DEMONSTRAÇÃO LOCAL (serviço `setup` do docker-compose.demo.yml). Roda a cada subida e é idempotente:
#   1. segredos do servidor (AUTH_SECRET, APP_ENCRYPTION_KEY) gerados só na 1ª vez, no volume `demo-secrets`;
#   2. migrations pelo MESMO comando da produção (`prisma migrate deploy`);
#   3. dados FICTÍCIOS (os mesmos do E2E: produtos de demonstração, frete de teste, equipe e clientes de teste) só na 1ª vez,
#      com um marcador gravado só no FIM (uma 1ª vez interrompida não deixa a loja vazia em silêncio);
#   4. foto de demonstração identificada (fora do banco) e donos dos volumes de arquivos;
#   5. aviso, sem mostrar o token, se há credenciais de TESTE do Mercado Pago no .env.demo.
# Recusa qualquer banco cujo nome não termine em `_test` e qualquer ambiente de produção — nunca toca dado real.
set -euo pipefail
cd "$(dirname "$0")/../.."

source scripts/e2e/db-guard.sh
require_test_database
if [ "${APP_ENV:-}" != "staging-demo" ]; then echo "demo-setup: APP_ENV precisa ser staging-demo." >&2; exit 1; fi

# 1. segredos da instalação (nunca versionados; apagados junto com o volume em `down -v`)
SECRETS=/demo-secrets/secrets.env
if [ ! -s "$SECRETS" ]; then
  umask 022
  {
    echo "AUTH_SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64"))')"
    echo "APP_ENCRYPTION_KEY=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64"))')"
  } > "$SECRETS"
  echo "demo-setup: segredos da demonstração gerados"
fi
set -a; . "$SECRETS"; set +a
# caixa de saída de e-mails de teste, compartilhada pela loja e pelas tarefas automáticas (usuário sem privilégio)
mkdir -p /demo-outbox && chmod 0777 /demo-outbox

# 2. migrations
pnpm -s db:migrate > /dev/null
echo "demo-setup: banco atualizado"

# 3. dados fictícios (só na 1ª vez). O marcador `.seeded` é gravado só no FIM: se uma 1ª vez parar no meio (rede, timeout),
#    a próxima subida para com instrução clara em vez de abrir uma loja vazia.
SEEDED=/demo-secrets/.seeded
users=$(node -e '
  const { Client } = require("pg"); const c = new Client({ connectionString: process.env.DATABASE_URL });
  c.connect().then(() => c.query("SELECT count(*)::int AS n FROM users")).then((r) => { process.stdout.write(String(r.rows[0].n)); return c.end(); })
   .catch((e) => { console.error(e.message); process.exit(1); });')
if [ ! -f "$SEEDED" ] && [ "$users" != "0" ]; then
  echo "demo-setup: a preparação anterior não terminou (banco com $users usuários e sem o marcador de dados prontos)." >&2
  echo "demo-setup: apague a demonstração e suba de novo: docker compose -f docker-compose.demo.yml down -v && docker compose -f docker-compose.demo.yml up --build -d" >&2
  exit 1
fi
if [ ! -f "$SEEDED" ]; then
  # durante o preparo, só adapters de TESTE (como no E2E); a loja em si usa o Mercado Pago de TESTE do .env.demo
  export LOGISTICS_PROVIDER_MODE=fixture PAYMENT_GATEWAY_MODE=fixture EMAIL_TRANSPORT=outbox ADDRESS_LOOKUP_PROVIDER=fixture
  pnpm -s db:seed > /dev/null
  for f in prepare-db prepare-preview prepare-accounts; do
    echo "demo-setup: dados fictícios — $f"
    pnpm -s tsx --tsconfig tsconfig.json "scripts/e2e/$f.ts" > /dev/null
  done
  touch "$SEEDED"
  echo "demo-setup: dados de demonstração criados"
else
  echo "demo-setup: dados de demonstração já existem ($users usuários) — nada recriado"
fi

# 4. foto de demonstração IDENTIFICADA (os produtos fictícios apontam para /uploads/demo.jpg; fica no volume, fora do banco)
#    e donos dos volumes de arquivos: a loja roda como o usuário `app`, sem privilégio
[ -f /data/uploads/demo.jpg ] || cp scripts/local/demo-placeholder.jpg /data/uploads/demo.jpg
chown -R app:app /data/uploads /data/private && chmod 700 /data/private

# 5. credenciais do Mercado Pago (nunca mostra o token). A loja NÃO distingue token de teste de token real.
if [ -z "${MP_ACCESS_TOKEN:-}" ] || [ -z "${MP_EXPECTED_ACCOUNT_ID:-}" ]; then
  echo "demo-setup: Mercado Pago SEM credenciais no .env.demo — a loja abre, mas o pagamento online fica desligado"
elif [[ ! "$MP_ACCESS_TOKEN" =~ ^APP_USR- ]] || [[ ! "$MP_EXPECTED_ACCOUNT_ID" =~ ^[0-9]+$ ]]; then
  echo "demo-setup: credenciais do Mercado Pago com FORMATO inválido no .env.demo (token começa com APP_USR-; User ID só números, sem aspas)" >&2
else
  echo "demo-setup: Mercado Pago com credenciais da conta $MP_EXPECTED_ACCOUNT_ID — use SÓ a conta VENDEDORA DE TESTE (com a conta real, a cobrança seria real)"
fi
echo "demo-setup: pronto — abra http://localhost:3000"
