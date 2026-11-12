#!/usr/bin/env bash
# O DONO põe um segredo (Mercado Pago, Resend, Google, backup, Melhor Envio) no `.env.production` sem passar pelo chat: a entrada é
# escondida, o valor não vai para a linha de comando, para o histórico nem para log, e a tela só diz o tamanho.
# ATENÇÃO (honesto): quem administra o servidor (sudo/docker) CONSEGUE ler o .env.production — ver IMPLANTACAO_SERVIDOR.md §8.
# Uso (no PowerShell do PC do dono):  ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-segredo RESEND_API_KEY
# Só aceita os nomes da lista abaixo (chaves de ligar/desligar e declarações têm caminhos próprios — §8).
set -euo pipefail
APP="${APP_DIR:-/opt/infinity/app}"
ARQ="$APP/.env.production"
PERMITIDOS="MP_PUBLIC_KEY MP_ACCESS_TOKEN MP_WEBHOOK_SECRET MP_EXPECTED_ACCOUNT_ID RESEND_API_KEY
GOOGLE_OAUTH_CLIENT_ID GOOGLE_OAUTH_CLIENT_SECRET BACKUP_TARGET BACKUP_PUBLIC_KEY BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET BACKUP_S3_REGION
BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET_KEY BACKUP_GDRIVE_CLIENT_ID BACKUP_GDRIVE_CLIENT_SECRET BACKUP_GDRIVE_REFRESH_TOKEN
BACKUP_GDRIVE_FOLDER_ID ME_CLIENT_SECRET ME_SANDBOX ML_CLIENT_ID ML_CLIENT_SECRET ML_EXPECTED_USER_ID"
NOME="${1:-}"
# nome: só [A-Z0-9_] e comparação LITERAL (-F) com a lista fechada
if ! [[ "$NOME" =~ ^[A-Z0-9_]+$ ]] || ! printf '%s\n' $PERMITIDOS | grep -qxF -- "$NOME"; then
  echo "Diga QUAL segredo. Opções:"; printf '  %s\n' $PERMITIDOS; exit 2
fi
[ -t 0 ] || { echo "rode num terminal (ssh -t ...): a digitação precisa ficar escondida"; exit 2; }
[ -w "$ARQ" ] || { echo "não achei $ARQ"; exit 1; }

printf 'Cole o valor de %s e tecle Enter (não vai aparecer na tela): ' "$NOME"
IFS= read -rs VALOR; echo
VALOR="${VALOR%$'\r'}"
VALOR="${VALOR#"${VALOR%%[![:space:]]*}"}"; VALOR="${VALOR%"${VALOR##*[![:space:]]}"}"   # tira espaços das pontas
[ -n "$VALOR" ] || { echo "vazio — nada mudou"; exit 1; }
case "$VALOR" in *"'"*|*$'\n'*) echo "o valor tem aspas simples ou quebra de linha — nada mudou (fale com o técnico)"; exit 1;; esac
[ "${#VALOR}" -le 4096 ] || { echo "valor grande demais — nada mudou"; exit 1; }
if [ "$NOME" = "BACKUP_TARGET" ] && [ "$VALOR" != "s3" ] && [ "$VALOR" != "gdrive" ]; then
  echo "BACKUP_TARGET só aceita s3 ou gdrive — nada mudou"; exit 1
fi
# ME_SANDBOX não é segredo: diz se o token do Melhor Envio é do ambiente de testes (true) ou do de verdade (false). Só cota
# frete (nada cobra) — por isso vem por aqui, com valor fechado; o app só entende true/false minúsculos (config/env.ts)
if [ "$NOME" = "ME_SANDBOX" ] && [ "$VALOR" != "true" ] && [ "$VALOR" != "false" ]; then
  echo "ME_SANDBOX só aceita true ou false (minúsculas) — nada mudou"; exit 1
fi
# backup no Google Drive (R-04 §13; GUIA_BACKUP_GOOGLE_DRIVE.md): os comandos do PC mostram "NOME=valor" — colar a linha inteira
# gravaria um valor que o backup recusa (e ele só falharia de madrugada). Formato conferido aqui, falha fechada.
# Mercado Livre (MERCADO_LIVRE_INTEGRACAO.md §13): o número da conta da loja e o App ID são só dígitos — falha fechada
if { [ "$NOME" = "ML_EXPECTED_USER_ID" ] || [ "$NOME" = "ML_CLIENT_ID" ]; } && ! [[ "$VALOR" =~ ^[0-9]{1,20}$ ]]; then
  echo "$NOME é só o número (dígitos) que o Mercado Livre mostrou — nada mudou"; exit 1
fi
case "$VALOR" in "$NOME="*) echo "cole só o valor, sem o \"$NOME=\" do começo — nada mudou"; exit 1;; esac
if [ "$NOME" = "BACKUP_PUBLIC_KEY" ] && ! [[ "$VALOR" =~ ^infbk1pub:[A-Za-z0-9_-]{43}$ ]]; then
  echo "BACKUP_PUBLIC_KEY tem de ser a chave PÚBLICA que o ops:backup-keygen mostrou (começa com infbk1pub:) — nada mudou"; exit 1
fi
if [ "$NOME" = "BACKUP_GDRIVE_FOLDER_ID" ] && ! [[ "$VALOR" =~ ^[A-Za-z0-9_-]{5,200}$ ]]; then
  echo "BACKUP_GDRIVE_FOLDER_ID é só o identificador que o ops:backup-gdrive-auth mostrou (sem endereço) — nada mudou"; exit 1
fi
if [ "$NOME" = "BACKUP_GDRIVE_CLIENT_ID" ] && ! [[ "$VALOR" =~ ^[A-Za-z0-9_.-]+\.apps\.googleusercontent\.com$ ]]; then
  echo "BACKUP_GDRIVE_CLIENT_ID termina em .apps.googleusercontent.com — nada mudou"; exit 1
fi

# troca a linha NOME='...' (ou acrescenta) num arquivo novo 600 e substitui de uma vez; o valor passa por variável de ambiente.
# Interrupção no meio (Ctrl+C) apaga o temporário, que teria os segredos.
tmp="$(umask 077; mktemp "$APP/.env.production.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
trap 'exit 130' INT TERM
NOME="$NOME" VALOR="$VALOR" awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; feito=0}
  index($0, n"=")==1 { print n "='"'"'" v "'"'"'"; feito=1; next } { print }
  END{ if(!feito) print n "='"'"'" v "'"'"'" }' "$ARQ" > "$tmp"
mv "$tmp" "$ARQ"
echo "$NOME definido (${#VALOR} caracteres). Valor não exibido."
unset VALOR

printf 'Reiniciar a loja agora para valer? (s/n) '
read -r R
if [ "$R" = "s" ] || [ "$R" = "S" ]; then
  DEPOIS="o segredo FOI gravado; reinicie depois (infinity-compose up -d --no-build app worker backup)"
  # atualização que não terminou: reiniciar agora rodaria o migrate do commit novo (depends_on) e terminaria o deploy às cegas
  [ -e /opt/infinity/alertas/ALERTA-deploy-incompleto ] && { echo "há uma atualização que NÃO terminou (ALERTA) — não reiniciei; $DEPOIS, depois de resolver o §9"; exit 0; }
  # mesma trava do infinity-atualizar: o reinício também dispara o migrate (depends_on)
  LOCK=/opt/infinity/.atualizar.lock
  { [ -e "$LOCK" ] && [ -w "$LOCK" ]; } || { [ ! -e "$LOCK" ] && [ -w /opt/infinity ]; } || { echo "sem permissão na trava — não reiniciei; $DEPOIS"; exit 0; }
  exec 9>>"$LOCK"
  flock -n 9 || { echo "há uma atualização rodando — não reiniciei; $DEPOIS"; exit 0; }
  cd "$APP" && docker compose --env-file .env.production -f docker-compose.prod.yml up -d --no-build app worker backup >/dev/null
  echo "loja reiniciada"
else
  echo "vale no próximo reinício (infinity-compose up -d --no-build app worker backup)"
fi
