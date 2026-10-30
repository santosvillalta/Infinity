#!/usr/bin/env bash
# O DONO liga ou desliga o pagamento online (Checkout Pro do Mercado Pago) sem editar o `.env.production` à mão.
# Roteiro: docs/07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md. Uso (no PowerShell do PC do dono):
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento estado
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento homologacao   # digita HOMOLOGAR
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento producao      # digita PRODUCAO-TESTE (sem MP_HOMOLOGATED_AT) ou PRODUCAO
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento desligar      # digita DESLIGAR
# - `homologacao`: CHECKOUT_PRO_ENABLED='true', MP_EXPECTED_ENVIRONMENT='homologation', APP_ENV='homologation' — a compra-teste
#   REAL no servidor de PRODUÇÃO com a loja FECHADA (decisão do dono, guia §1.1; o código só abre o link em `production` depois de
#   K1/K6 comprovados por código revisado — docs/04-pagamentos/CHECKOUT_PRO.md §5). Recusa se a senha de porta do nginx não
#   estiver ligada, e deixa o ALERTA-pagamento-homologacao (aparece no login, no infinity-atualizar e na prontidão) até o desligar.
#   Exige token, segredo do webhook e conta esperada já postos (infinity-segredo).
# - `desligar`: CHECKOUT_PRO_ENABLED='false', PAYMENT_DIRECT_CHARGE_ENABLED='false' e APP_ENV=''. Token, conta e
#   MP_EXPECTED_ENVIRONMENT FICAM: a loja continua acompanhando (webhook e consulta periódica) o pagamento que já estava em
#   andamento. Nenhum link NOVO; link aberto há menos de 30 min ainda aparece e pode ser pago (acompanhado). Apagar o token é
#   passo do técnico, depois de conferir que não há pagamento em aberto.
# - `producao`: CHECKOUT_PRO_ENABLED='true', MP_EXPECTED_ENVIRONMENT='production', APP_ENV='' — só depois de K1/K6 comprovados
#   (PR #151, docs/04-pagamentos/K1_K6_COMPROVADOS.md). Parte do pagamento DESLIGADO (homologação ligada ⇒ desligar antes).
#   ANTES de pedir a palavra, roda a prontidão do código instalado com a configuração NOVA simulada e exige "Checkout Pro" READY
#   (código sem K1/K6 ⇒ recusa). Sem MP_HOMOLOGATED_AT (R-06 não registrada), venda real só com a loja FECHADA (senha de porta),
#   com o ALERTA-pagamento-producao-teste até o desligar — é a compra-teste com Pix do roteiro; com a data registrada, liga sem
#   essa trava (abertura). Volta: `desligar` (o ambiente `production` fica gravado; `homologacao` depois disso recusa).
# Falha FECHADA: linha fora do formato NOME='valor' (ou repetida, ou em outra forma que o compose também lê), segredo
# faltando, sem terminal ou palavra errada ⇒ nada muda. Nunca mostra segredo. Teste: config/__tests__/deploy-pagamento.test.ts.
set -euo pipefail
BASE="${INFINITY_HOME:-/opt/infinity}"
APP="${APP_DIR:-$BASE/app}"
ARQ="$APP/.env.production"
INCOMPLETO="$BASE/alertas/ALERTA-deploy-incompleto"
ALERTA_HOM="$BASE/alertas/ALERTA-pagamento-homologacao"
ALERTA_PROD="$BASE/alertas/ALERTA-pagamento-producao-teste"
LOCK="$BASE/.atualizar.lock"
REG="$BASE/pagamento.log"
SITE_NGINX="${NGINX_SITE:-/etc/nginx/sites-available/infinity}"
DC=(docker compose --env-file .env.production -f docker-compose.prod.yml)
ACAO="${1:-}"
uso() { echo "uso: infinity-pagamento estado | homologacao | producao | desligar   (técnico, no 05-proxy.sh: abertura <site do nginx>)"; exit 2; }
case "$ACAO" in estado|homologacao|producao|desligar) [ "$#" -eq 1 ] || uso;; abertura) [ "$#" -eq 2 ] || uso;; *) uso;; esac
NADA="nada mudou"; [ "$ACAO" = "desligar" ] && NADA="nada mudou: o pagamento CONTINUA LIGADO — rode de novo daqui a pouco ou chame o técnico"
[ "$ACAO" = "abertura" ] && NADA="ABERTURA RECUSADA"
# `abertura` com o site ainda fechado não precisa do .env.production (no 1º 05-proxy.sh ele nem existe)
[ "$ACAO" = "abertura" ] || [ -r "$ARQ" ] || { echo "não achei $ARQ — $NADA"; exit 1; }

# Lê NOME de um arquivo: exatamente UMA linha, no formato NOME='valor' que o 06-env.sh escreve. O leitor do compose também
# aceita `NOME: valor`, `export NOME=…` e `NOME` sozinho, e vale a ÚLTIMA repetida: qualquer uma dessas ⇒ recusa (não dá para
# saber qual valor a loja usa). Resultado em $V (função, não `$(…)`: o `exit` precisa sair do script).
ler() {
  local n="$1" f="${2:-$ARQ}" linhas qtd
  linhas="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${n}([[:space:]]*[=:]|[[:space:]]*$)" "$f" || true)"
  qtd="$(printf '%s' "$linhas" | grep -c '' || true)"
  if [ "$qtd" != 1 ] || ! [[ "$linhas" =~ ^${n}=\'([^\']*)\'$ ]]; then
    echo "a linha $n do .env.production não está no formato esperado ($n='...', uma vez só) — $NADA; chame o técnico"; exit 1
  fi
  V="${BASH_REMATCH[1]}"
}
tem() { [ -n "$1" ] && echo "definido" || echo "VAZIO"; }
# conferência do #152, M-4: MP_HOMOLOGATED_AT é gravada À MÃO — só AAAA-MM-DD vale como "homologação registrada"; outro valor não
# vazio ('27/10/2026', 'sim', espaço) é RECUSADO nos três pontos (abertura, producao, estado), nunca tratado como vazio nem como data
hom_ok() { [[ "$1" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; }
HOM_RUIM="MP_HOMOLOGATED_AT fora do formato AAAA-MM-DD — chame o técnico"
# A loja está FECHADA? Todo `location / {` do site gerado pelo 05-proxy.sh (o resto do site) tem de ter `auth_basic "…"`
# dentro dele, e tem de haver ao menos um. Um auth_basic em OUTRO bloco não vale. Linha comentada não conta. Bloco aninhado
# dentro do `location /` encerra a leitura antes da hora ⇒ recusa (lado seguro). Arquivo ilegível ⇒ recusa.
porta_fechada() {
  [ -r "$SITE_NGINX" ] || return 1
  awk '
    /^[[:space:]]*#/ { next }
    /^[[:space:]]*location[[:space:]]+\/[[:space:]]*\{/ { if (dentro) ruim = 1; dentro = 1; senha = 0; n++; next }
    dentro && /^[[:space:]]*auth_basic[[:space:]]+"/ { senha = 1 }
    dentro && /^[[:space:]]*\}/ { if (!senha) ruim = 1; dentro = 0 }
    END { exit (n > 0 && !ruim && !dentro) ? 0 : 1 }' "$SITE_NGINX"
}
modo() { # on amb appenv direta
  if [ "$4" != "false" ]; then echo "MISTURADO (a cobrança direta está ligada: PAYMENT_DIRECT_CHARGE_ENABLED=$4) — chame o técnico"
  elif [ "$1" = "false" ]; then echo "DESLIGADO (nenhum pagamento novo pelo site)"
  elif [ "$1" = "true" ] && [ "$2" = "homologation" ] && [ "$3" = "homologation" ]; then echo "HOMOLOGAÇÃO (compra-teste real com a loja fechada)"
  elif [ "$1" = "true" ] && [ "$2" = "production" ] && [ -z "$3" ]; then echo "PRODUÇÃO"
  else echo "MISTURADO (CHECKOUT_PRO_ENABLED=$1, MP_EXPECTED_ENVIRONMENT=$2, APP_ENV=$3) — chame o técnico"; fi
}

# Compara o arquivo com a loja RODANDO (o arquivo só vale depois do reinício): lê as 4 chaves sem segredo do contêiner do app.
# IGUAL=1 só quando bate; LIDO=1 quando a loja rodando respondeu; RODANDO_MSG diz o que foi visto.
conferir_rodando() {
  local on amb appenv direta rodando r1 r2 r3 r4
  ler CHECKOUT_PRO_ENABLED; on="$V"; ler MP_EXPECTED_ENVIRONMENT; amb="$V"; ler APP_ENV; appenv="$V"; ler PAYMENT_DIRECT_CHARGE_ENABLED; direta="$V"
  ARQ_MSG="$(modo "$on" "$amb" "$appenv" "$direta")"; IGUAL=""; LIDO=""
  if rodando="$(cd "$APP" && "${DC[@]}" exec -T app printenv CHECKOUT_PRO_ENABLED MP_EXPECTED_ENVIRONMENT APP_ENV PAYMENT_DIRECT_CHARGE_ENABLED 2>/dev/null)" \
     && [ "$(printf '%s\n' "$rodando" | grep -c '')" = 4 ]; then
    LIDO=1
    { read -r r1; read -r r2; read -r r3; read -r r4; } <<<"$rodando"
    if [ "$r1|$r2|$r3|$r4" = "$on|$amb|$appenv|$direta" ]; then IGUAL=1; RODANDO_MSG="Na loja rodando: igual ao arquivo"
    else RODANDO_MSG="ATENÇÃO — na loja RODANDO: $(modo "$r1" "$r2" "$r3" "$r4"). O arquivo só vale depois do reinício: chame o técnico"; fi
  else RODANDO_MSG="ATENÇÃO — não consegui ler a loja rodando (ela está no ar?): chame o técnico"; fi
}

mostrar() {
  local hom
  ler MP_HOMOLOGATED_AT; hom="$V"
  conferir_rodando
  echo "No arquivo: $ARQ_MSG"
  if [ "$ARQ_MSG" = "PRODUÇÃO" ] && [ -z "$hom" ]; then
    echo "  ATENÇÃO: PRODUÇÃO sem a homologação registrada (MP_HOMOLOGATED_AT vazio): só compra-teste — a loja NÃO pode ser aberta"
  elif [ -n "$hom" ] && ! hom_ok "$hom"; then
    echo "  ATENÇÃO: $HOM_RUIM (não vale como homologação registrada: a abertura e o modo produção recusam)"
  fi
  echo "$RODANDO_MSG"
  for n in MP_ACCESS_TOKEN MP_PUBLIC_KEY MP_WEBHOOK_SECRET MP_EXPECTED_ACCOUNT_ID; do ler "$n"; echo "  $n: $(tem "$V")"; done
  echo "  MP_HOMOLOGATED_AT: ${hom:-VAZIO}"
  [ -e "$ALERTA_HOM" ] && echo "  ALERTA-pagamento-homologacao: presente (some no desligar)"
  [ -e "$ALERTA_PROD" ] && echo "  ALERTA-pagamento-producao-teste: presente (some no desligar)"
  return 0
}

if [ "$ACAO" = "estado" ]; then mostrar; exit 0; fi

# `abertura <site>` (revisão do #152, A-1; chamado pelo 05-proxy.sh com o site GERADO, antes do nginx -t): o site sem a senha de
# porta no `location /` (loja aberta) só passa com o pagamento DESLIGADO, ou em PRODUÇÃO com a homologação registrada
# (MP_HOMOLOGATED_AT), e sem nenhum ALERTA-pagamento-*. Só lê; código 1 = o 05-proxy.sh volta os arquivos anteriores.
if [ "$ACAO" = "abertura" ]; then
  SITE_NGINX="$2"
  [ -r "$SITE_NGINX" ] || { echo "ABERTURA RECUSADA: não consegui ler o site novo ($SITE_NGINX)"; exit 1; }
  porta_fechada && exit 0                         # o site novo ainda pede a senha de porta: nada a conferir
  for a in "$ALERTA_HOM" "$ALERTA_PROD"; do
    [ -e "$a" ] && { echo "ABERTURA RECUSADA: existe o $(basename "$a") — rode infinity-pagamento desligar até ele sumir, antes de abrir a loja"; exit 1; }
  done
  [ -r "$ARQ" ] || { echo "ABERTURA RECUSADA: não consegui ler $ARQ (o .env.production) para conferir o pagamento"; exit 1; }
  ler CHECKOUT_PRO_ENABLED; on="$V"; ler MP_EXPECTED_ENVIRONMENT; amb="$V"; ler APP_ENV; appenv="$V"
  ler PAYMENT_DIRECT_CHARGE_ENABLED; direta="$V"; ler MP_HOMOLOGATED_AT; hom="$V"
  m="$(modo "$on" "$amb" "$appenv" "$direta")"
  case "$m" in
    DESLIGADO*) exit 0 ;;
    PRODUÇÃO) [ -n "$hom" ] && ! hom_ok "$hom" && { echo "ABERTURA RECUSADA: $HOM_RUIM antes de abrir"; exit 1; }
      [ -n "$hom" ] && exit 0
      echo "ABERTURA RECUSADA: o pagamento está em PRODUÇÃO sem a homologação registrada (MP_HOMOLOGATED_AT vazio) — rode infinity-pagamento desligar, ou registre a data (GUIA_MERCADO_PAGO_PRODUCAO.md §12.4) antes de abrir"; exit 1 ;;
    *) echo "ABERTURA RECUSADA: o pagamento está em $m — rode infinity-pagamento desligar antes de abrir a loja"; exit 1 ;;
  esac
fi

# com sudo, o arquivo novo nasceria do root (600) e a loja (usuário infinity) não o leria mais
[ "$(id -u)" -ne 0 ] || { echo "rode sem sudo (como o usuário infinity): com sudo o .env.production ficaria do root — $NADA"; exit 2; }
[ -t 0 ] || { echo "rode num terminal (ssh -t ...): a palavra de confirmação precisa ser digitada — $NADA"; exit 2; }
[ -w "$ARQ" ] || { echo "sem permissão para gravar $ARQ — $NADA"; exit 1; }

ler CHECKOUT_PRO_ENABLED; ON="$V"; ler APP_ENV; APPENV="$V"; ler PAYMENT_DIRECT_CHARGE_ENABLED; DIRETA="$V"
if [ "$ACAO" = "homologacao" ]; then
  ler MP_EXPECTED_ENVIRONMENT; AMB="$V"; ler MP_HOMOLOGATED_AT; HOM="$V"
  ler MP_ACCESS_TOKEN; TOKEN="$V"; ler MP_WEBHOOK_SECRET; SEG="$V"; ler MP_EXPECTED_ACCOUNT_ID; CONTA="$V"
  [ "$AMB" = "production" ] && { echo "o pagamento está no modo produção — voltar para homologação não é por aqui; nada mudou (chame o técnico)"; exit 1; }
  [ -z "$AMB" ] || [ "$AMB" = "homologation" ] || { echo "MP_EXPECTED_ENVIRONMENT com valor estranho — nada mudou (chame o técnico)"; exit 1; }
  [ -z "$APPENV" ] || [ "$APPENV" = "homologation" ] || { echo "APP_ENV='$APPENV' não é o da produção nem o da homologação — nada mudou (chame o técnico)"; exit 1; }
  [ -z "$HOM" ] || { echo "MP_HOMOLOGATED_AT já está preenchido: a homologação foi registrada — nada mudou (chame o técnico)"; exit 1; }
  [ "$DIRETA" = "false" ] || { echo "PAYMENT_DIRECT_CHARGE_ENABLED não está 'false' (a cobrança direta fica sempre desligada, R-86) — nada mudou; chame o técnico"; exit 1; }
  [ -n "$TOKEN" ] || { echo "falta MP_ACCESS_TOKEN (infinity-segredo MP_ACCESS_TOKEN) — nada mudou"; exit 1; }
  [ -n "$SEG" ] || { echo "falta MP_WEBHOOK_SECRET (infinity-segredo MP_WEBHOOK_SECRET) — sem ele nenhum aviso do Mercado Pago é aceito; nada mudou"; exit 1; }
  [[ "$CONTA" =~ ^[0-9]{1,20}$ ]] || { echo "MP_EXPECTED_ACCOUNT_ID vazio ou não numérico (é o número da conta, só dígitos: infinity-segredo MP_EXPECTED_ACCOUNT_ID) — nada mudou"; exit 1; }
  unset TOKEN SEG
  # venda REAL sem K1/K6 só com a loja FECHADA: o site do nginx tem de pedir a senha de porta (fase 0). Aberta (fase 3) ⇒ nunca.
  porta_fechada \
    || { echo "a senha de porta do site não está ligada (ou não consegui ler $SITE_NGINX): com a loja aberta a homologação nunca liga — nada mudou"; exit 1; }
  if [ "$ON" = "true" ] && [ "$AMB" = "homologation" ] && [ "$APPENV" = "homologation" ]; then echo "já está em homologação — nada mudou"; exit 0; fi
  # armar a venda no meio de uma atualização que não terminou: o reinício rodaria o migrate do commit novo às cegas
  [ -e "$INCOMPLETO" ] && { echo "há uma atualização que NÃO terminou (ALERTA) — nada mudou; resolva antes (IMPLANTACAO_SERVIDOR.md §9)"; exit 1; }
  PALAVRA_CERTA=HOMOLOGAR
  TROCA="CHECKOUT_PRO_ENABLED=true MP_EXPECTED_ENVIRONMENT=homologation APP_ENV=homologation"
  echo "Vai LIGAR o pagamento no modo homologação: o site passa a abrir o pagamento do Mercado Pago (DINHEIRO DE VERDADE)"
  echo "para quem passar pela senha da porta. Use só para a compra-teste do guia; depois rode: infinity-pagamento desligar"
elif [ "$ACAO" = "producao" ]; then
  ler MP_EXPECTED_ENVIRONMENT; AMB="$V"; ler MP_HOMOLOGATED_AT; HOM="$V"
  ler MP_ACCESS_TOKEN; TOKEN="$V"; ler MP_WEBHOOK_SECRET; SEG="$V"; ler MP_EXPECTED_ACCOUNT_ID; CONTA="$V"
  # revisão do #152 (B-3): ALERTA de homologação sobrando = um desligar que não confirmou a loja rodando
  [ -e "$ALERTA_HOM" ] && { echo "existe o ALERTA-pagamento-homologacao: rode infinity-pagamento desligar até ele sumir — nada mudou"; exit 1; }
  # M-4: data malformada nunca libera a palavra PRODUCAO sem senha de porta (os dois `[ -z "$HOM" ]` abaixo)
  [ -z "$HOM" ] || hom_ok "$HOM" || { echo "$HOM_RUIM — nada mudou"; exit 1; }
  [ "$DIRETA" = "false" ] || { echo "PAYMENT_DIRECT_CHARGE_ENABLED não está 'false' (a cobrança direta fica sempre desligada, R-86) — nada mudou; chame o técnico"; exit 1; }
  [ -z "$APPENV" ] || [ "$APPENV" = "homologation" ] || { echo "APP_ENV='$APPENV' não é o da produção nem o da homologação — nada mudou (chame o técnico)"; exit 1; }
  [ -z "$AMB" ] || [ "$AMB" = "homologation" ] || [ "$AMB" = "production" ] || { echo "MP_EXPECTED_ENVIRONMENT com valor estranho — nada mudou (chame o técnico)"; exit 1; }
  # revisão do #152 (M-2): "já está" só com o arquivo E a loja rodando em produção
  if [ "$ON" = "true" ] && [ "$AMB" = "production" ] && [ -z "$APPENV" ]; then
    conferir_rodando
    if [ -n "$IGUAL" ]; then echo "já está em produção — nada mudou"; exit 0; fi
    echo "$RODANDO_MSG"
    echo "o arquivo diz PRODUÇÃO, mas a loja rodando não: rode infinity-pagamento desligar e depois producao de novo (ou chame o técnico) — nada mudou"; exit 1
  fi
  [ "$ON" = "false" ] || { echo "o pagamento não está desligado (homologação ligada?): rode antes infinity-pagamento desligar — nada mudou"; exit 1; }
  [ -n "$TOKEN" ] || { echo "falta MP_ACCESS_TOKEN (infinity-segredo MP_ACCESS_TOKEN) — nada mudou"; exit 1; }
  # revisão do #152 (M-1): só a credencial de PRODUÇÃO (a mesma regra da prontidão MP_CREDENTIALS); o valor nunca aparece
  [[ "$TOKEN" == APP_USR-* ]] || { echo "MP_ACCESS_TOKEN não começa com APP_USR- (credencial de TESTE ou colada errada): o modo produção usa só a credencial de produção — nada mudou"; exit 1; }
  [ -n "$SEG" ] || { echo "falta MP_WEBHOOK_SECRET (infinity-segredo MP_WEBHOOK_SECRET) — sem ele nenhum aviso do Mercado Pago é aceito; nada mudou"; exit 1; }
  [[ "$CONTA" =~ ^[0-9]{1,20}$ ]] || { echo "MP_EXPECTED_ACCOUNT_ID vazio ou não numérico (é o número da conta, só dígitos: infinity-segredo MP_EXPECTED_ACCOUNT_ID) — nada mudou"; exit 1; }
  unset TOKEN SEG
  # sem a homologação registrada (R-06), venda real só com a loja FECHADA: é a compra-teste do roteiro
  if [ -z "$HOM" ]; then
    porta_fechada \
      || { echo "a senha de porta do site não está ligada (ou não consegui ler $SITE_NGINX) e MP_HOMOLOGATED_AT está vazio: sem a homologação registrada o modo produção só liga com a loja fechada — nada mudou"; exit 1; }
  fi
  [ -e "$INCOMPLETO" ] && { echo "há uma atualização que NÃO terminou (ALERTA) — nada mudou; resolva antes (IMPLANTACAO_SERVIDOR.md §9)"; exit 1; }
  # prontidão do código INSTALADO com a configuração nova simulada: o Checkout Pro tem de dar READY (K1/K6 comprovados,
  # valores observados e conta). A prontidão geral pode estar BLOCKED por outros itens: só a linha do Checkout Pro decide
  echo "Conferindo a prontidão do Checkout Pro com o modo produção (leva alguns segundos)…"
  PRONTO="$(cd "$APP" && "${DC[@]}" run --rm -T -e CHECKOUT_PRO_ENABLED=true -e MP_EXPECTED_ENVIRONMENT=production -e APP_ENV= \
    -e UPLOAD_DIR=/data/uploads -e PRIVATE_UPLOAD_DIR=/data/private migrate pnpm ops:readiness 2>/dev/null || true)"
  LINHA="$(printf '%s\n' "$PRONTO" | grep -F 'Checkout Pro (Mercado Pago)' | head -n 1 || true)"
  # READY e o detalhe "ligado em production (conta <a esperada>)" — revisão do #152 (M-1): a linha do Checkout Pro DESLIGADO
  # também diz READY, e só conta se o `-e` de fato ligou a produção com a conta deste arquivo
  if ! printf '%s\n' "$LINHA" | grep -Eq 'READY[[:space:]]+Checkout Pro \(Mercado Pago\)' \
     || ! printf '%s\n' "$LINHA" | grep -Fq "ligado em production (conta $CONTA)"; then
    echo "a prontidão do Checkout Pro NÃO está READY com o modo produção — nada mudou; chame o técnico"
    echo "  ${LINHA:-(a prontidão não respondeu)}" | sed 's/ (conta [0-9]*)//'; exit 1
  fi
  # a prontidão é IMPRESSA (revisão do #151, M-2): a homologação do R-06 e o resultado geral, além do Checkout Pro (sem a conta)
  echo "  $LINHA" | sed 's/ (conta [0-9]*)//'
  printf '%s\n' "$PRONTO" | grep -E 'Homologação real do Mercado Pago|^Resultado:' | sed 's/^/  /' || true
  # APP_ENV vai VAZIO (nunca `homologation` no modo produção: R-84 e a conferência das credenciais ficariam incoerentes)
  TROCA="CHECKOUT_PRO_ENABLED=true MP_EXPECTED_ENVIRONMENT=production APP_ENV="
  echo "Vai LIGAR o pagamento no MODO PRODUÇÃO: o site passa a abrir o pagamento do Mercado Pago (DINHEIRO DE VERDADE)."
  if [ -z "$HOM" ]; then
    # sem a homologação registrada a prontidão segue BLOCKED FOR PRODUCTION (PAYMENT_HOMOLOGATION): confirmação explícita de TESTE
    PALAVRA_CERTA=PRODUCAO-TESTE
    echo "A homologação NÃO está registrada (MP_HOMOLOGATED_AT vazio): a prontidão continua BLOCKED FOR PRODUCTION por ela."
    echo "A loja continua fechada pela senha da porta: só para a compra-teste do roteiro; depois rode: infinity-pagamento desligar"
  else
    PALAVRA_CERTA=PRODUCAO
    echo "MP_HOMOLOGATED_AT=$HOM: qualquer cliente que entrar no site pode pagar."
  fi
else
  PALAVRA_CERTA=DESLIGAR
  TROCA="CHECKOUT_PRO_ENABLED=false PAYMENT_DIRECT_CHARGE_ENABLED=false APP_ENV="
  if [ "$ON" = "false" ] && [ -z "$APPENV" ] && [ "$DIRETA" = "false" ] && [ ! -e "$ALERTA_HOM" ] && [ ! -e "$ALERTA_PROD" ]; then
    # o arquivo já diz desligado; só sai se a loja RODANDO também disser (arquivo trocado sem reinício = ainda vende)
    conferir_rodando
    if [ -n "$IGUAL" ]; then echo "o pagamento online já está desligado — nada mudou"; exit 0; fi
    # sem resposta da loja (ex.: parada de propósito pelo técnico): o arquivo já está desligado; NÃO sobe a loja
    if [ -z "$LIDO" ]; then
      # sem resposta da loja: separa "parada" (de propósito; NÃO sobe) de "no ar/reiniciando" (regrava e reinicia)
      if ! est="$(cd "$APP" && "${DC[@]}" ps -a --format '{{.State}}' app 2>/dev/null)"; then
        echo "o arquivo já diz DESLIGADO, mas não consegui ver a loja (nem ler, nem o estado do app): não reiniciei nada — chame o técnico"; exit 1
      fi
      case "$est" in
        *running*|*restarting*|*paused*) echo "não consegui ler a loja rodando, mas o app está no ar ($est): vai regravar DESLIGADO e reiniciar." ;;
        *) echo "o arquivo já diz DESLIGADO e a loja está PARADA (${est:-sem contêiner}), talvez de propósito: não a subi."
           echo "Ninguém paga pelo site com a loja parada. Para subir de novo, chame o técnico."; exit 1 ;;
      esac
    fi
    [ -z "$LIDO" ] || echo "$RODANDO_MSG"
    # o TROCA fica: regravar os mesmos valores SOB A TRAVA é idempotente e desfaz uma homologação ligada por outra sessão
    # enquanto esta esperava a palavra (nunca "só reiniciar" a partir de uma leitura de antes da trava)
    echo "O arquivo já diz DESLIGADO, mas a loja rodando não: vai regravar DESLIGADO e reiniciar a loja para valer."
  fi
  echo "Vai DESLIGAR o pagamento online: nenhum link de pagamento NOVO. Link aberto há menos de 30 minutos ainda aparece e pode"
  echo "ser pago; o que já estava em andamento continua sendo acompanhado (as chaves do Mercado Pago ficam)."
fi

printf 'Para confirmar, digite %s e tecle Enter: ' "$PALAVRA_CERTA"
IFS= read -r PALAVRA || PALAVRA=""
PALAVRA="${PALAVRA%$'\r'}"
[ "$PALAVRA" = "$PALAVRA_CERTA" ] || { echo "palavra diferente de $PALAVRA_CERTA — $NADA"; exit 1; }

# uma operação por vez: a mesma trava do infinity-atualizar e do reinício do infinity-segredo (o reinício também dispara o migrate)
{ [ -e "$LOCK" ] && [ -w "$LOCK" ]; } || { [ ! -e "$LOCK" ] && [ -w "$BASE" ]; } || { echo "sem permissão na trava $LOCK — $NADA"; exit 1; }
exec 9>>"$LOCK"
flock -n 9 || { echo "há uma atualização (ou troca de segredo) rodando — $NADA"; exit 1; }
# de novo, já com a trava: uma atualização pode ter falhado enquanto a palavra era digitada
if [ "$ACAO" != "desligar" ] && [ -e "$INCOMPLETO" ]; then echo "há uma atualização que NÃO terminou (ALERTA) — nada mudou"; exit 1; fi

# troca as linhas num arquivo novo 600, confere o resultado e só então substitui (Ctrl+C ou queda do SSH no meio apaga o temporário)
tmp="$(umask 077; mktemp "$APP/.env.production.XXXXXX")" || { echo "não consegui criar o arquivo temporário — $NADA; chame o técnico"; exit 1; }
trap 'rm -f "$tmp"' EXIT
trap 'exit 130' INT TERM HUP
TROCA="$TROCA" awk 'BEGIN{ n=split(ENVIRON["TROCA"], t, " "); for(i=1;i<=n;i++){ k=substr(t[i],1,index(t[i],"=")-1); v[k]=substr(t[i],index(t[i],"=")+1) } }
  { for (k in v) if (index($0, k "='"'"'")==1) { print k "='"'"'" v[k] "'"'"'"; next } print }' "$ARQ" > "$tmp" \
  || { echo "não consegui montar o arquivo novo — $NADA; chame o técnico"; exit 1; }
[ "$(grep -c '' < "$tmp")" = "$(grep -c '' < "$ARQ")" ] || { echo "o arquivo novo saiu com outro número de linhas — $NADA; chame o técnico"; exit 1; }
for par in $TROCA; do ler "${par%%=*}" "$tmp"; [ "$V" = "${par#*=}" ] || { echo "a troca de ${par%%=*} não conferiu — $NADA; chame o técnico"; exit 1; }; done
# o ALERTA vem ANTES da troca: uma queda entre os dois deixa no máximo um aviso a mais, nunca venda sem aviso
if [ "$ACAO" = "homologacao" ]; then
  { mkdir -p "$(dirname "$ALERTA_HOM")" && printf 'pagamento online em HOMOLOGAÇÃO (venda REAL com a loja fechada) desde %s — ao terminar a compra-teste: infinity-pagamento desligar\n' "$(date -Iseconds)" > "$ALERTA_HOM"; } 2>/dev/null \
    || { echo "não consegui gravar o ALERTA ($ALERTA_HOM) — nada mudou (chame o técnico)"; exit 1; }
elif [ "$ACAO" = "producao" ] && [ -z "$HOM" ]; then
  { mkdir -p "$(dirname "$ALERTA_PROD")" && printf 'pagamento online em PRODUÇÃO sem a homologação registrada (compra-teste REAL com a loja fechada) desde %s — ao terminar: infinity-pagamento desligar\n' "$(date -Iseconds)" > "$ALERTA_PROD"; } 2>/dev/null \
    || { echo "não consegui gravar o ALERTA ($ALERTA_PROD) — nada mudou (chame o técnico)"; exit 1; }
fi
mv "$tmp" "$ARQ" || { echo "não consegui trocar o .env.production — $NADA; se o ALERTA ficou, rode infinity-pagamento desligar"; exit 1; }
echo "gravado."
printf '%s %s por %s\n' "$(date -Iseconds)" "$ACAO" "${SUDO_USER:-${USER:-?}}" >> "$REG" 2>/dev/null || echo "AVISO: não consegui anotar em $REG"

if [ -e "$INCOMPLETO" ]; then
  echo "há uma atualização que NÃO terminou (ALERTA) — NÃO reiniciei: a mudança só vale quando a loja reiniciar."
  [ "$ACAO" = "desligar" ] && echo "Até lá o pagamento CONTINUA LIGADO."
  echo "Chame o técnico (IMPLANTACAO_SERVIDOR.md §9)."; exit 1
fi
cd "$APP"
if ! "${DC[@]}" up -d --no-build app worker backup >/dev/null; then
  echo "o arquivo FOI trocado, mas a loja não reiniciou — chame o técnico (infinity-compose up -d --no-build app worker backup)"
  [ "$ACAO" = "desligar" ] && echo "Até a loja reiniciar, o pagamento CONTINUA LIGADO."
  exit 1
fi
ok=""
for _ in $(seq 1 "${HEALTH_TENTATIVAS:-30}"); do
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep "${HEALTH_INTERVALO:-3}"
done
if [ -z "$ok" ]; then
  if [ "$ACAO" != "desligar" ]; then echo "a loja não respondeu depois do reinício — rode infinity-pagamento desligar e chame o técnico"
  else echo "a loja não respondeu depois do reinício (ela está fora do ar, então ninguém paga por ela) — chame o técnico"; fi
  exit 1
fi
echo "loja reiniciada."
if [ "$ACAO" = "desligar" ]; then
  # o ALERTA só some quando a loja RODANDO confirma o desligamento
  conferir_rodando
  # apaga o ALERTA só se o arquivo (relido agora) E a loja rodando estão DESLIGADOS
  if [ -n "$IGUAL" ] && [[ "$ARQ_MSG" == DESLIGADO* ]]; then rm -f "$ALERTA_HOM" "$ALERTA_PROD"; else mostrar; echo "o pagamento CONTINUA LIGADO na loja rodando (ou não deu para confirmar) — chame o técnico"; exit 1; fi
fi
mostrar
