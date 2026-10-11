# Evidência — PR dos baixos, parte 3 (rodada 1)

Documento: [`docs/06-riscos-e-bugs/BAIXOS_PARTE_3.md`](../../06-riscos-e-bugs/BAIXOS_PARTE_3.md). Rodado localmente em
11/10/2026, com banco de teste descartável (Postgres 16) e Mercado Pago SIMULADO. O CI do PR é a prova oficial.

Ordem: plano (`fa735e4`, e `093c751` para os itens do #54) → testes → **antes** → código → **depois**.

| Arquivo | O que mostra |
|---|---|
| `p54-before.log` | Itens da conferência do #54, no código de `2ad8a66` (com a `main` `87bf067`), antes da correção: o teste do **R-114** (texto do cartão "Cancelar" com cobrança retida) falha; o da **BAIXA-A** fica "esperando" a trava da linha do pagamento (8 s, sem limite). Os da **BAIXA-F** (classe do erro de permissão e `Section` com `anchorId`) já passam: são de cobertura. |
| `after.log` | Depois: unidade e estático 43/43 (próxima ação, página do pedido, painel do Checkout Pro, caixa do Checkout Pro, datas); banco, um arquivo por vez, **145/145**: topo do pedido × dinheiro (6, com a BAIXA-A), R-89 (15, com os 7 casos da B-4 do #49), pedidos, A-10, cobranças e sessões do Checkout Pro, fotos da conta e Operação de hoje. |

**Testes de guarda (B-4 do #49).** Os 7 casos novos do `r89-no-second-charge.test.ts` não mudam código: provam que o caminho
de `chargeInProgress` já cobre retida com situação `in_mediation`, `charged_back`, `authorized`, `refunded` e nula, cobrança
direta viva e sessão `failed` cobrada. Passam antes e depois. O da sessão `failed` cobrada usa o caminho real (criação "não
enviada" → `failed`; a cobrança chega pelo aviso do Mercado Pago, porque a descoberta periódica pula sessão `failed`).

**Só documentação** (sem log): #43 F1, #48 N-1/N-2, #49 B-5/N-5/D-4, #54 BAIXA-C/D, política de modelos no `START_HERE.md` §10
e o `POS_LANCAMENTO.md`.

**Capturas** (o cartão "Cancelar" com e sem cobrança retida, computador e celular): pasta da coordenação
`capturas/baixos-3/`.
