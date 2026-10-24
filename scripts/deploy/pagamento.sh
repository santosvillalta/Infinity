#!/usr/bin/env bash
# O DONO liga ou desliga o pagamento online (Checkout Pro do Mercado Pago) sem editar o `.env.production` à mão.
# Roteiro: docs/07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md. Uso (no PowerShell do PC do dono):
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento estado
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento homologacao   # digita HOMOLOGAR
#   ssh -t -i $HOME\.ssh\infinity_vps infinity@<IP> infinity-pagamento desligar      # digita DESLIGAR
# - `homologacao`: CHECKOUT_PRO_ENABLED='true', MP_EXPECTED_ENVIRONMENT='homologation', APP_ENV='homologation' — a compra-teste
#   REAL com a loja fechada (o código só abre o link em `production` depois de K1/K6 comprovados por código revisado;
#   docs/04-pagamentos/CHECKOUT_PRO.md §5). Exige token, segredo do webhook e conta esperada já postos (infinity-segredo).
# - `desligar`: só CHECKOUT_PRO_ENABLED='false'. Token, conta e ambiente esperado FICAM: a loja continua acompanhando (webhook e
#   consulta periódica) o pagamento que já estava em andamento. Apagar o token é passo do técnico, depois de conferir que não
#   há pagamento em aberto.
# - Não existe `producao` aqui: o modo produção vem depois do PR que grava os valores observados (K1/K6), em passo próprio.
# Falha FECHADA: linha fora do formato NOME='valor' (ou repetida, ou em outra forma que o compose também lê), segredo
# faltando, sem terminal ou palavra errada ⇒ nada muda. Nunca mostra segredo. Teste: config/__tests__/deploy-pagamento.test.ts.
set -euo pipefail
BASE="${INFINITY_HOME:-/opt/infinity}"
APP="${APP_DIR:-$BASE/app}"
ARQ="$APP/.env.production"
INCOMPLETO="$BASE/alertas/ALERTA-deploy-incompleto"
LOCK="$BASE/.atualizar.lock"
REG="$BASE/pagamento.log"
ACAO="${1:-}"
case "$ACAO" in estado|homologacao|desligar) ;; *) echo "uso: infinity-pagamento estado | homologacao | desligar"; exit 2;; esac
[ "$#" -eq 1 ] || { echo "uso: infinity-pagamento estado | homologacao | desligar"; exit 2; }
[ -r "$ARQ" ] || { echo "não achei $ARQ"; exit 1; }

# Lê NOME de um arquivo: exatamente UMA linha, no formato NOME='valor' que o 06-env.sh escreve. O leitor do compose também
# aceita `NOME: valor`, `export NOME=…` e `NOME` sozinho, e vale a ÚLTIMA repetida: qualquer uma dessas ⇒ recusa (não dá para
# saber qual valor a loja usa). Resultado em $V (função, não `$(…)`: o `exit` precisa sair do script).
ler() {
  local n="$1" f="${2:-$ARQ}" linhas qtd
  linhas="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${n}([[:space:]]*[=:]|[[:space:]]*$)" "$f" || true)"
  qtd="$(printf '%s' "$linhas" | grep -c '' || true)"
  if [ "$qtd" != 1 ] || ! [[ "$linhas" =~ ^${n}=\'([^\']*)\'$ ]]; then
    echo "a linha $n do .env.production não está no formato esperado ($n='...', uma vez só) — nada mudou; chame o técnico"; exit 1
  fi
  V="${BASH_REMATCH[1]}"
}
tem() { [ -n "$1" ] && echo "definido" || echo "VAZIO"; }

mostrar() {
  local f="${1:-$ARQ}" on amb appenv hom
  ler CHECKOUT_PRO_ENABLED "$f"; on="$V"; ler MP_EXPECTED_ENVIRONMENT "$f"; amb="$V"; ler APP_ENV "$f"; appenv="$V"
  ler MP_HOMOLOGATED_AT "$f"; hom="$V"
  if [ "$on" = "false" ]; then echo "Pagamento online: DESLIGADO (ninguém consegue pagar pelo site)"
  elif [ "$on" = "true" ] && [ "$amb" = "homologation" ] && [ "$appenv" = "homologation" ]; then echo "Pagamento online: HOMOLOGAÇÃO (compra-teste real com a loja fechada)"
  elif [ "$on" = "true" ] && [ "$amb" = "production" ] && [ -z "$appenv" ]; then echo "Pagamento online: PRODUÇÃO"
  else echo "Pagamento online: MISTURADO (CHECKOUT_PRO_ENABLED=$on, MP_EXPECTED_ENVIRONMENT=$amb, APP_ENV=$appenv) — chame o técnico"; fi
  for n in MP_ACCESS_TOKEN MP_PUBLIC_KEY MP_WEBHOOK_SECRET MP_EXPECTED_ACCOUNT_ID; do ler "$n" "$f"; echo "  $n: $(tem "$V")"; done
  echo "  MP_HOMOLOGATED_AT: ${hom:-VAZIO}"
}

if [ "$ACAO" = "estado" ]; then mostrar; exit 0; fi

[ -t 0 ] || { echo "rode num terminal (ssh -t ...): a palavra de confirmação precisa ser digitada — nada mudou"; exit 2; }
[ -w "$ARQ" ] || { echo "sem permissão para gravar $ARQ — nada mudou"; exit 1; }

ler CHECKOUT_PRO_ENABLED; ON="$V"
if [ "$ACAO" = "homologacao" ]; then
  ler MP_EXPECTED_ENVIRONMENT; AMB="$V"; ler APP_ENV; APPENV="$V"; ler MP_HOMOLOGATED_AT; HOM="$V"
  ler MP_ACCESS_TOKEN; TOKEN="$V"; ler MP_WEBHOOK_SECRET; SEG="$V"; ler MP_EXPECTED_ACCOUNT_ID; CONTA="$V"
  [ "$AMB" = "production" ] && { echo "o pagamento está no modo produção — voltar para homologação não é por aqui; nada mudou (chame o técnico)"; exit 1; }
  [ -z "$AMB" ] || [ "$AMB" = "homologation" ] || { echo "MP_EXPECTED_ENVIRONMENT com valor estranho — nada mudou (chame o técnico)"; exit 1; }
  [ -z "$APPENV" ] || [ "$APPENV" = "homologation" ] || { echo "APP_ENV='$APPENV' não é o da produção nem o da homologação — nada mudou (chame o técnico)"; exit 1; }
  [ -z "$HOM" ] || { echo "MP_HOMOLOGATED_AT já está preenchido: a homologação foi registrada — nada mudou (chame o técnico)"; exit 1; }
  [ -n "$TOKEN" ] || { echo "falta MP_ACCESS_TOKEN (infinity-segredo MP_ACCESS_TOKEN) — nada mudou"; exit 1; }
  [ -n "$SEG" ] || { echo "falta MP_WEBHOOK_SECRET (infinity-segredo MP_WEBHOOK_SECRET) — sem ele nenhum aviso do Mercado Pago é aceito; nada mudou"; exit 1; }
  [[ "$CONTA" =~ ^[0-9]{1,20}$ ]] || { echo "MP_EXPECTED_ACCOUNT_ID vazio ou não numérico (é o número da conta, só dígitos: infinity-segredo MP_EXPECTED_ACCOUNT_ID) — nada mudou"; exit 1; }
  unset TOKEN SEG
  if [ "$ON" = "true" ] && [ "$AMB" = "homologation" ] && [ "$APPENV" = "homologation" ]; then echo "já está em homologação — nada mudou"; exit 0; fi
  # armar a venda no meio de uma atualização que não terminou: o reinício rodaria o migrate do commit novo às cegas
  [ -e "$INCOMPLETO" ] && { echo "há uma atualização que NÃO terminou (ALERTA) — nada mudou; resolva antes (IMPLANTACAO_SERVIDOR.md §9)"; exit 1; }
  PALAVRA_CERTA=HOMOLOGAR
  TROCA="CHECKOUT_PRO_ENABLED=true MP_EXPECTED_ENVIRONMENT=homologation APP_ENV=homologation"
  echo "Vai LIGAR o pagamento no modo homologação: o site passa a abrir o pagamento do Mercado Pago (dinheiro de verdade)"
  echo "para quem passar pela senha da porta. Use só para a compra-teste do guia; depois rode: infinity-pagamento desligar"
else
  if [ "$ON" = "false" ]; then echo "o pagamento online já está desligado — nada mudou"; exit 0; fi
  PALAVRA_CERTA=DESLIGAR
  TROCA="CHECKOUT_PRO_ENABLED=false"
  echo "Vai DESLIGAR o pagamento online: ninguém mais consegue abrir pagamento pelo site. O que já estava em andamento"
  echo "continua sendo acompanhado (as chaves do Mercado Pago ficam)."
fi

printf 'Para confirmar, digite %s e tecle Enter: ' "$PALAVRA_CERTA"
IFS= read -r PALAVRA || PALAVRA=""
PALAVRA="${PALAVRA%$'\r'}"
[ "$PALAVRA" = "$PALAVRA_CERTA" ] || { echo "palavra diferente de $PALAVRA_CERTA — nada mudou"; exit 1; }

# uma operação por vez: a mesma trava do infinity-atualizar e do infinity-segredo (o reinício também dispara o migrate)
{ [ -e "$LOCK" ] && [ -w "$LOCK" ]; } || { [ ! -e "$LOCK" ] && [ -w "$BASE" ]; } || { echo "sem permissão na trava $LOCK — nada mudou"; exit 1; }
exec 9>>"$LOCK"
flock -n 9 || { echo "há uma atualização (ou troca de segredo) rodando — nada mudou; espere terminar e rode de novo"; exit 1; }

# troca as linhas num arquivo novo 600, confere o resultado e só então substitui (Ctrl+C no meio apaga o temporário)
tmp="$(umask 077; mktemp "$APP/.env.production.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
trap 'exit 130' INT TERM
TROCA="$TROCA" awk 'BEGIN{ n=split(ENVIRON["TROCA"], t, " "); for(i=1;i<=n;i++){ k=substr(t[i],1,index(t[i],"=")-1); v[k]=substr(t[i],index(t[i],"=")+1) } }
  { for (k in v) if (index($0, k "='"'"'")==1) { print k "='"'"'" v[k] "'"'"'"; next } print }' "$ARQ" > "$tmp"
for par in $TROCA; do ler "${par%%=*}" "$tmp"; [ "$V" = "${par#*=}" ] || { echo "a troca de ${par%%=*} não conferiu — nada mudou (chame o técnico)"; exit 1; }; done
mv "$tmp" "$ARQ"
printf '%s %s por %s\n' "$(date -Iseconds)" "$ACAO" "${SUDO_USER:-${USER:-?}}" >> "$REG" 2>/dev/null || echo "AVISO: não consegui anotar em $REG"
echo "gravado."

if [ -e "$INCOMPLETO" ]; then
  echo "há uma atualização que NÃO terminou (ALERTA) — NÃO reiniciei: a mudança só vale quando a loja reiniciar."
  echo "Chame o técnico (IMPLANTACAO_SERVIDOR.md §9)."; exit 1
fi
cd "$APP"
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --no-build app worker backup >/dev/null \
  || { echo "o arquivo FOI trocado, mas a loja não reiniciou — chame o técnico (infinity-compose up -d --no-build app worker backup)"; exit 1; }
ok=""
for _ in $(seq 1 "${HEALTH_TENTATIVAS:-30}"); do
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep "${HEALTH_INTERVALO:-3}"
done
[ -n "$ok" ] || { echo "a loja não respondeu depois do reinício — rode infinity-pagamento desligar e chame o técnico"; exit 1; }
echo "loja reiniciada."
mostrar
