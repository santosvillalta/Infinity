# Evidência — PR dos baixos, parte 2a (B7 e BAIXAs das revisões de #33, #36, #37, #47)

Documento: [`docs/06-riscos-e-bugs/BAIXOS_TEXTOS_TESTES.md`](../../06-riscos-e-bugs/BAIXOS_TEXTOS_TESTES.md). Rodado localmente em
11/10/2026, com banco de teste descartável. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | O teste do B7 escrito antes, no código antigo: falha, porque abrir a página regravou o total (9950 por cima do valor marcador). O teste do #33 só foi dividido em três e passa (reorganização, sem regra nova). |
| `after.log` | Depois: orçamentos (quotes 10, painel 8, ações 2, revisões 11, R-72 4, R-73(e) 6, Checkout Pro 2, SEC-01 25), bloqueios de produção 13, R-52 11, R-99 20 (com os casos J e K), cobranças do Checkout Pro 43. |
| `e2e-checkout-pro.log` | Suíte `checkout-pro` 11/11. Inclui a asserção nova do painel (#36, C): pedido pago com a sessão de prazo vencido, sem "cancele este pedido". Esta é uma asserção de guarda, porque o código já estava certo por leitura. |

Typecheck e lint limpos. Os avisos do lint são os de antes, em arquivos que este PR não altera.

## Incorporação da `main` (#38, #41, #49, #50), em 11/10
Só o registro de riscos teve conflito:
- MEDIUM igual ao da `main`;
- LOW 38: os 37 da `main` mais o R-109;
- numeração: R-109 (PR #52), R-110 (PR #53), próximo livre R-111.

O código entrou sem conflito.

`merge-main-after.log`:
- typecheck sem erros;
- banco, um arquivo por vez: bloqueios de produção, orçamentos, R-99, fluxo do painel e correções de orçamento;
- unidade 61/61.

Na primeira passada, dois testes do R-99 estouraram o limite de 5 s. Esses testes vieram da `main` e o #52 não os altera.
No momento, o executor de CI local estava a 100% de CPU. Com limites maiores, o R-99 dá **20/20**. É tempo, não lógica.
