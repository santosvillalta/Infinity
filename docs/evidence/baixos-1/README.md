# Evidência — PR dos baixos, parte 1 (R-91, R-92, R-96, R-98)

Documento: [`docs/06-riscos-e-bugs/BAIXOS_DINHEIRO_ACESSO.md`](../../06-riscos-e-bugs/BAIXOS_DINHEIRO_ACESSO.md). Rodado localmente
em 11/10/2026, com banco de teste descartável (Postgres 16) e Mercado Pago SIMULADO. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES das correções. Na 1ª rodada, tudo falha porque o ponto de pausa de teste do R-91 ainda não existe. Na 2ª, com o ponto de pausa e sem as correções, os problemas aparecem: R-91 (o cancelamento passa com a sessão aberta no meio), R-92 (a) e (b) (a notificação é consumida: 200), R-96 (o "Sair" mantém a permissão de pedidos) e R-98 (o compose sem a condição). O controle "sem corrida" passa. |
| `after.log` | Depois: compose 2/2, baixos 5/5, Checkout Pro (cobranças 43, sessões 32, ações 13, A-10 11, revisões 13 e 7, homologação 19), R-37 32, pagamentos 16, conta 17, R-82 12, SEC-01 30. |
| `e2e-main.log` | Suíte E2E `main` inteira no build de produção local: 116 passaram, 3 foram pulados por desenho e 1 falhou: `orcamento-admin` › "cliente → admin → cliente", ao ler o código de consulta de orçamentos. Esse fluxo não é tocado por este PR. |
| `e2e-orcamento-rerun.log` | O mesmo spec rodado de novo, sozinho: 2/2. A falha foi intermitente. |

Cobertura do R-96 no E2E: `conta.spec` (compra feita com a conta, sem `infinity_orders`).

## Achado 6 da revisão (R-96 × R-87), depois que o #38 entrou na `main`
A `main` foi incorporada antes (`a5ac72a`). Na contagem, LOW ficou 33, e o R-91, o R-92, o R-96 e o R-98 entraram na nota
"Não entram".

| Arquivo | O que mostra |
|---|---|
| `b6-before.log` | `tests/db/r96-reused-guest-order.test.ts` no `a5ac72a`: **4/4 falham**. Não há função de decisão; `placeOrder` não diz se o pedido repetido foi feito sem conta; a ação usa `!loggedIn` sozinho. |
| `b6-after.log` | typecheck e lint sem erros. Banco, um arquivo por vez, **70/70**: o teste novo, checkout, baixos, R-71, R-87, delta do R-87 e R-82. Unidade 10/10, incluindo a guarda de exportações do R-71 com a função pura nova. |
| `b6-e2e.log` | Build de produção local, suíte `main`: checkout, endereço, Checkout Pro, conta e pós-compra, **26/26**. |

## Conferência do delta (`4cf38e4..aa4e83e`): BAIXA-1, 2 e 3, depois da `main` `e7e4698`
A `main` foi incorporada antes (`37cd9a6`): MEDIUM 30 (o da `main`), LOW 33, e a nota "Não entram" com R-89, R-102 e os quatro
deste PR. O plano e os testes vieram antes do código (`6b779ed`).

| Arquivo | O que mostra |
|---|---|
| `delta-before.log` | `tests/db/r96-reused-guest-order.test.ts` no `37cd9a6`, sem a correção: os **2 casos novos falham** pelo motivo certo. BAIXA-2: o pedido da conta repetido sem sessão ganhava a permissão. BAIXA-1: com a trava do produto segurada pelo teste, a 2ª requisição passa pela busca antecipada, sai pelo caminho da corrida e volta sem `withoutAccount`. |
| `delta-after.log` | typecheck e lint sem erros. Unidade 12/12 (guarda de exportações do R-71, pedido do checkout, compose). Banco, um arquivo por vez, **82/82**: o teste do achado 6 e das BAIXAs (6), checkout, baixos, R-71, R-87, delta do R-87, R-82, R-89 e Checkout Pro do orçamento. O teste da corrida passou mais 3 vezes seguidas. |

E2E não rodado localmente nesta rodada: a ação do checkout não mudou (só a função pura que ela chama e o retorno da corrida). O
`conta.spec` (compra com a conta, sem `infinity_orders`) roda no CI.

## Incorporação da `main` `ca4462a` (com o #53 e o #46), em 11/10
- **Código, `src/lib/customer-session.ts`:** só os imports conflitaram — o #51 trouxe `revokeQuoteViewerSession`, `ORDERS_COOKIE` e
  `QUOTE_VIEWER_COOKIE` (o "Sair" do R-96); a `main` trouxe o cookie de confirmação com o nome (R-104). Os dois ficaram.
- **Registro:** MEDIUM 28 (o da `main`); LOW 36 (os 40 da `main` menos R-91, R-92, R-96 e R-98); a nota "Não entram" da `main`
  mais os quatro deste PR.
- `merge-main-ca4462a-after.log`: typecheck e lint sem erros; unidade 9/9; banco, um arquivo por vez, **140/140** (baixos, achado 6
  e BAIXAs, checkout, R-71, R-87, conta, R-104, cobranças do Checkout Pro e R-89).
