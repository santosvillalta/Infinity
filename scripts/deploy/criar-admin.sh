#!/usr/bin/env bash
# 1º administrador, rodado PELO DONO no terminal dele: gera uma senha forte, cria o administrador (seed idempotente:
# papéis, permissões, configurações e catálogo em RASCUNHO) e mostra a senha SÓ nesta tela, uma vez. A senha não é gravada
# em arquivo, nem no `.env.production`, nem em log. Ele entra no painel, troca a senha e liga a verificação em duas etapas.
# Uso (no PowerShell do PC do dono):  ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-criar-admin
# Limite honesto: durante o seed (~1 min) a senha está no ambiente do contêiner — quem tem docker no servidor poderia lê-la.
# Se o administrador já existe, NÃO mexe nele (a senha dele continua a mesma) — para perda de senha veja ops:admin-* no Manual.
set -euo pipefail
APP="${APP_DIR:-/opt/infinity/app}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$AQUI/banco-do-app.sh" ]; then . "$AQUI/banco-do-app.sh"; else . /opt/infinity/bin/banco-do-app.sh; fi
cd "$APP"
[ -t 0 ] && [ -t 1 ] || { echo "rode num terminal seu (ssh -t ...): a senha só pode aparecer para você"; exit 2; }
dc() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
# o seed roda pelo serviço `migrate` (que sobe junto): nunca no meio de uma atualização nem com uma que não terminou.
# Primeiro a trava, DEPOIS a marca (uma atualização que começa entre as duas checagens não passa)
LOCK=/opt/infinity/.atualizar.lock
{ [ -e "$LOCK" ] && [ -w "$LOCK" ]; } || { [ ! -e "$LOCK" ] && [ -w /opt/infinity ]; } || { echo "sem permissão na trava — nada mudou"; exit 1; }
exec 9>>"$LOCK"
flock -n 9 || { echo "há uma atualização rodando — nada mudou; tente depois"; exit 1; }
[ -e /opt/infinity/alertas/ALERTA-deploy-incompleto ] && { echo "há uma atualização que NÃO terminou (ALERTA) — nada mudou; resolva o §9 antes"; exit 1; }
EMAIL="$(sed -n "s/^SEED_ADMIN_EMAIL='\(.*\)'$/\1/p" .env.production)"
[ -n "$EMAIL" ] || { echo "SEED_ADMIN_EMAIL vazio no .env.production"; exit 1; }
# a consulta usa o banco do APP (DATABASE_URL), o mesmo em que o seed vai gravar — não o padrão do contêiner
banco_do_app || { echo "nada mudou"; exit 1; }
# o e-mail vai como variável do psql (:'e' = literal escapado), pela entrada padrão — nunca colado no SQL
EXISTE="$(printf '%s\n' "select count(*) from users where email = :'e';" \
  | dc exec -T db psql -h /var/run/postgresql -U "$PG_USER" -d "$PG_NOME" -tA -v e="$EMAIL" 2>/dev/null || echo erro)"
case "$EXISTE" in
  0) ;;
  erro|"") echo "não consegui consultar o banco (a loja está no ar?) — nada mudou"; exit 1;;
  *) echo "o administrador $EMAIL já existe — nada mudou."; exit 0;;
esac

# 24 caracteres; repete até ter maiúscula, minúscula e número (regra de produção: 14+ e 3 tipos)
while :; do
  SENHA="$(openssl rand -base64 30 | tr -dc 'A-Za-z0-9' | head -c 24)"
  [[ "$SENHA" =~ [A-Z] && "$SENHA" =~ [a-z] && "$SENHA" =~ [0-9] && ${#SENHA} -eq 24 ]] && break
done
export SEED_ADMIN_PASSWORD="$SENHA"
echo "Criando o administrador $EMAIL (leva ~1 min)..."
dc run --rm -T -e SEED_ADMIN_PASSWORD migrate pnpm db:seed >/dev/null
unset SEED_ADMIN_PASSWORD
exec 9>&-   # solta a trava: daqui em diante é só mostrar a senha
cat <<EOF

============================================================
 Painel:  https://$(sed -n "s#^NEXT_PUBLIC_SITE_URL='https://\(.*\)'\$#\1#p" .env.production)/admin
 E-mail:  $EMAIL
 Senha:   $SENHA
============================================================
 1. Guarde a senha no seu gerenciador de senhas AGORA (ela não fica salva em lugar nenhum).
 2. Entre no painel, TROQUE a senha e LIGUE a verificação em duas etapas.
 3. Feche esta janela depois.
EOF
unset SENHA
printf '\nTecle Enter depois de guardar a senha (a tela será limpa)... '; read -r _; clear
