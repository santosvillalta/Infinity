#!/usr/bin/env bash
# Passo 6: gera o `.env.production` NO servidor, com segredos fortes aleatórios que nunca são impressos.
# NUNCA sobrescreve um arquivo existente (os segredos do banco e das sessões não podem mudar depois de subir).
# Uso: bash 06-env.sh <dominio> <email-do-administrador>   (como o usuário infinity, dentro de /opt/infinity/app)
# Os segredos do dono (Mercado Pago, Resend, Google, backup) ficam VAZIOS aqui; ele os põe com `definir-segredo.sh`.
set -euo pipefail
DOMINIO="${1:?uso: $0 <dominio> <email-admin>}"
ADMIN_EMAIL="${2:?uso: $0 <dominio> <email-admin>}"
APP="${APP_DIR:-/opt/infinity/app}"
ARQ="$APP/.env.production"
[ -e "$ARQ" ] && { echo "$ARQ já existe — nada mudou (apagar perde o acesso ao banco e derruba as sessões)"; exit 1; }
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { echo "domínio inválido"; exit 1; }
[[ "$ADMIN_EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$ ]] || { echo "e-mail do administrador inválido"; exit 1; }

umask 077
PG_SENHA="$(openssl rand -hex 32)"                   # hex: sem caractere que precise de escape na URL do banco
AUTH_SECRET="$(openssl rand -base64 48 | tr -d '\n')"
APP_KEY="$(openssl rand -base64 32 | tr -d '\n')"   # exatamente 32 bytes em base64 (R-85)

# Aspas SIMPLES em tudo: o compose não interpola `$` dentro delas (env_file e --env-file).
cat > "$ARQ" <<EOF
# Gerado por scripts/deploy/06-env.sh em $(date -Iseconds). NUNCA versionar nem copiar para o chat.
# Segredos do dono: \`bash scripts/deploy/definir-segredo.sh NOME\` (entrada escondida). Lista em IMPLANTACAO_SERVIDOR.md §8.
NODE_ENV='production'
APP_ENV=''
POSTGRES_USER='infinity'
POSTGRES_PASSWORD='$PG_SENHA'
POSTGRES_DB='infinity_store'
DATABASE_URL='postgresql://infinity:$PG_SENHA@db:5432/infinity_store'
NEXT_PUBLIC_SITE_URL='https://$DOMINIO'
AUTH_URL='https://$DOMINIO'
# R-01/R-52: o nginx da máquina SOBRESCREVE X-Real-IP com o IP real (CF-Connecting-IP, aceito só das faixas do Cloudflare)
CLIENT_IP_SOURCE='x-real-ip'
TRUSTED_PROXY_HOPS='1'
AUTH_SECRET='$AUTH_SECRET'
APP_ENCRYPTION_KEY='$APP_KEY'
QUOTE_PUBLIC_ACCESS='open'
ADDRESS_LOOKUP_PROVIDER='viacep'
EMAIL_TRANSPORT='auto'
EMAIL_FROM='Infinity Technology <no-reply@$DOMINIO>'
PAYMENT_REMINDER_EMAIL='on'
# pagamento online DESLIGADO até a homologação (R-06); cobrança direta sempre desligada (R-86)
CHECKOUT_PRO_ENABLED='false'
PAYMENT_DIRECT_CHARGE_ENABLED='false'
MP_EXPECTED_ENVIRONMENT=''
MP_EXPECTED_ACCOUNT_ID=''
MP_PUBLIC_KEY=''
MP_ACCESS_TOKEN=''
MP_WEBHOOK_SECRET=''
MP_HOMOLOGATED_AT=''
# Entrar com o Google DESLIGADO até o dono configurar (docs/07-lancamento/GUIA_ENTRAR_COM_O_GOOGLE.md)
CUSTOMER_GOOGLE_SIGNIN='off'
GOOGLE_OAUTH_CLIENT_ID=''
GOOGLE_OAUTH_CLIENT_SECRET=''
RESEND_API_KEY=''
AI_PROVIDER='none'
SEED_ADMIN_EMAIL='$ADMIN_EMAIL'
# declarações (só o dono, por comando próprio — nunca um agente)
BACKUP_RESTORE_PROVEN_AT=''
ALERTS_CONFIGURED_AT=''
FISCAL_MANUAL_INVOICE_DECLARED_AT=''
FISCAL_MANUAL_INVOICE_DECLARED_BY=''
# backup fora do servidor (R-04): o dono escolhe o destino e põe as chaves
BACKUP_TARGET=''
BACKUP_PUBLIC_KEY=''
BACKUP_S3_ENDPOINT=''
BACKUP_S3_BUCKET=''
BACKUP_S3_REGION=''
BACKUP_S3_ACCESS_KEY=''
BACKUP_S3_SECRET_KEY=''
BACKUP_GDRIVE_CLIENT_ID=''
BACKUP_GDRIVE_CLIENT_SECRET=''
BACKUP_GDRIVE_REFRESH_TOKEN=''
BACKUP_GDRIVE_FOLDER_ID=''
BACKUP_PROTECTION_DECLARED_AT=''
BACKUP_PROTECTION_DECLARED_BY=''
EOF
chmod 600 "$ARQ"
unset PG_SENHA AUTH_SECRET APP_KEY
echo "criado $ARQ (600) — segredos gerados e não exibidos"
