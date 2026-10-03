# Teste instável de CONCORRÊNCIA do Checkout Pro — causa, correção e estresse

Teste: `tests/db/checkout-pro-charges.test.ts` › "2 — N cobranças, duas aprovações e concorrência" › "CONCORRÊNCIA: webhook ×
retorno × job × verificação do cliente para a MESMA cobrança → uma linha, uma liquidação". Sintoma: "Test timed out in 5000ms".
O teste costuma levar cerca de 0,3 s, então o timeout era travamento. Falhava também no SHA revisado (`0aa479d`), antes das
correções A-1 a A-10.

## Causa (confirmada) — defeito do TESTE, não da produção

O portão (`fake.beforeGetCharge`) só abria na 4ª consulta a `getCharge`. Dois dos quatro participantes disputam o claim do
intervalo mínimo da descoberta (`UPDATE … last_discovered_at`): o **retorno** (gatilho `return`, com o id como dica) e a
**verificação manual** (`manual`, sem dica). O webhook e o job chamam `observeChargeById` direto, sem claim.

Quando o retorno ganha o UPDATE, a verificação manual fica sem claim, sem dica e sem cobrança pendente (as outras estão presas
no portão, sem gravar). Ela devolve `skipped / not_due` **sem consultar**. Isso é o comportamento correto de produção: o
intervalo mínimo existe para isso, e o retorno concorrente já consultou. Só 3 consultas chegam e o portão nunca abre.

Evidência: `diagnostico-concorrencia.test.ts.txt` (diagnóstico temporário, não versionado como teste) e `diagnostico-resultado.txt`.
Foram 60 rodadas sob carga e 1 travou: 3 chamadas a `getCharge` (`observeChargeById`, `discoverSessionCharges` do retorno,
`observeChargeById`) e a manual com `skipped/not_due, candidates: 0`. Mesmo nessa rodada nenhuma consulta se perdeu:
observações (2) + descartadas por antigas (1) = 3 consultas.

## Correção (só no teste, commit `7c38405`)
- O portão abre quando **cada participante já chegou à consulta** (e fica preso) **ou terminou sem consultar**. Quem terminou
  antes da abertura é exatamente quem não consultou. A intenção "todas as consultas começam antes de qualquer gravação" fica
  preservada, sem depender de um número fixo.
- Asserção `observations + stale` = número **real** de consultas (3 ou 4). Quando são 3, o teste exige que a verificação manual
  tenha sido a que não consultou (`skipped/not_due`, 0 candidatos). Fora isso, nada foi relaxado: uma linha, uma venda, pedido pago.
- Variante nova e determinística: com o intervalo mínimo já ocupado, são sempre 3 consultas, com uma linha e uma liquidação.
- Timeout não foi aumentado; nenhum teste foi pulado. O código de produção não mudou.

## Outros testes com portão
Nenhum outro espera um número fixo de chamadas. Os demais (`checkout-pro-review1` A2/A3, `checkout-pro-charges` bloco 7,
`r38-review2/3/5/6`) pausam a **primeira** passagem por um ponto, com um único participante rodando sozinho até `reached()`, e só
então lançam o concorrente. O caminho até o ponto não depende de quem ganha uma corrida.

## Estresse (`stress.sh`: 4 processos `while :; do :; done`, nproc = 4, sem retry)
| Execução | SHA | Filtro | Resultado |
|---|---|---|---|
| Antes | `6fc83e7` (worktree limpo) | `CONCORRÊNCIA: webhook` | **58 passaram, 2 falharam (de 60)**: rodadas 22 e 32, "Test timed out in 5000ms" (`estresse-antes-6fc83e7.log`) |
| Depois | `675c9f6` (com a correção) | `CONCORRÊNCIA: webhook` | **60 passaram, 0 falharam (de 60)** (`estresse-depois-675c9f6.log`) |
| Depois | `4f8d76a` (mesmo código de teste de `675c9f6`; só entrou evidência) | `CONCORRÊNCIA \(determinística\)` | **20 passaram, 0 falharam (de 20)** (`estresse-depois-deterministica-4f8d76a.log`) |

`estresse-INVALIDO-filtro-sem-escape.log`: primeira tentativa da variante determinística com o filtro SEM escape. O `-t` do vitest
é uma expressão regular, então `(determinística)` virou um grupo e **nenhum teste rodou** (37 pulados em cada rodada). O script
contou corretamente cada rodada vazia como falha (só conta como passou quando há "N passed"). Essa bateria não vale como evidência
e foi refeita com os parênteses escapados (linha acima).
