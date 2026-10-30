# Scripts do servidor — pendências do #152 e do #157 (Arquiteto 14, 30/10/2026)

Branch `claude/arq14-scripts-servidor`, a partir da `main` `c658613`. Toca o **pagamento** (`scripts/deploy/pagamento.sh`) e a
**abertura** (`05-proxy.sh`): segue `infinity-secure-change`; revisão com `infinity-reviewer` + `infinity-financial-review`.

## O que muda

| Item | Antes | Depois |
|---|---|---|
| #152 **M-4** | `MP_HOMOLOGATED_AT` (gravada à mão) valia como "homologação registrada" com **qualquer** valor não vazio (`'27/10/2026'`, `'sim'`, espaço): liberava a palavra `PRODUCAO` sem senha de porta e a `abertura` passava | `hom_ok()` (`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`) nos 3 pontos: `abertura` RECUSA, `producao` recusa antes de tudo ("nada mudou"), `estado` avisa. Vazio continua sendo "não registrada" |
| #152 **B-7** | GUIA §10 passo 4: "à mão" sem dizer como | como o usuário `infinity`, sem `sudo`, com o comando, e a conferência (`grep`, `ls -l` 600, `estado`); reinício redundante tirado |
| #152 **B-8** | IMPLANTACAO §8: "Não há `producao`" | `producao` desde o #152 + a regra do formato |
| #157 **MÉDIA-1** | o 2º `roda()` do teste lia respostas vazias: "uma falha no meio zera" não era provado | contador e ordem zerados a cada `roda()`; o harness abaixo prova que, sem o `seguidos=0`, o teste quebra |
| #157 **BAIXA-1** | `sleep "${CONFERE_…:-10}"`: com `sudo VAR=x`, valor ruim encerrava o script logo depois do reload, sem conferência nem volta | espera fixa `sleep 10` |
| #157 **BAIXA-2** | `--max-time 10` e `sleep 5` também depois da 6ª rodada (pior caso ~160 s) | `--max-time 5` e sem dormir depois da última (~70 s) |
| #157 **BAIXA-3** | mensagem citava só o `/api/health`; doc com `.off` × `.desligado`, "403 = chegou" e "passo 4" de fora | mensagem manda ver os códigos de cada rodada; doc aponta para o passo 7, diz que sem `--aberto` volta FECHADO, "403 **junto com** health 200" e o passo 4 **no servidor** |
| #157 **BAIXA-4** | o stub do `curl` sujava a saída na 1ª chamada | `[ -f … ] && wc -l` |

Fica para depois (lista viva): #157 BAIXA-5 (`pgrep` dos workers antigos), #152 B-1/B-2. O **aviso do token do Melhor Envio**
vencido entrou no PR dos alertas (`claude/arq14-alertas-r23`): é um alerta por e-mail, não um script.

## Cenários de falha
- Técnico grava `MP_HOMOLOGATED_AT='27/10/2026'` → `producao` recusa ("fora do formato AAAA-MM-DD — chame o técnico — nada mudou");
  a `abertura` recusa e o `05-proxy.sh` volta os arquivos (já era assim para recusas); `estado` mostra o aviso. Nunca vira "vazio"
  (que exigiria senha de porta) nem "registrada".
- Loja já aberta em produção e, se a data no servidor estiver fora do formato (não conferido por esta sessão: nada no servidor) → a próxima rodada do
  `05-proxy.sh --aberto` **recusa abrir** e mantém/volta o site anterior; o pagamento não é desligado por isso. Conferir com
  `infinity-pagamento estado` **antes** de qualquer rodada do `05-proxy.sh`.
- Site inalcançável depois do reload → volta em ~70 s em vez de ~160 s; lógica da volta (N-1 do #155) intacta.

## Impacto e rollback
Só `scripts/deploy/` e docs; nada no app, banco ou dinheiro em andamento. Depois do merge: **reinstalar os comandos**
(`IMPLANTACAO_SERVIDOR.md` §8) — até lá o servidor segue com os scripts antigos. **Rollback:** reverter o commit e reinstalar os
comandos do commit anterior (o `instalar-comandos.sh` recusa commit mais velho que o instalado: reinstalar o do revert, que é mais novo).

## Evidência
- `pagamento-before.log`: os 4 casos novos da `abertura` falhando em `c658613` (o caso do `producao` precisa de terminal: só no CI Linux).
- Antes do código, os 4 casos novos/ajustados do `deploy-abertura.test.ts` que rodam no Windows falhavam (marcador novo, sem o botão, mensagem).
- `after.log`: as 3 suítes verdes no Windows e o harness do MÉDIA-1 (script atual × mutação sem `seguidos=0`).
