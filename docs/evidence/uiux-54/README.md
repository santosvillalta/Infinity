# Evidência — PR #54, correção da revisão independente (MÉDIA-1, BAIXA-1, BAIXA-3, BAIXA-4)

> [Índice da documentação](../../README.md) · Doc: [`UIUX_FOTOS_CONTA_PROXIMA_ACAO.md`](../../03-funcionalidades/UIUX_FOTOS_CONTA_PROXIMA_ACAO.md) §3

Ordem do rito: doc com impacto, falhas e rollback (§3) → testes novos → **antes** (falham) → código → **depois** (passam) →
regressão das suítes afetadas → capturas. Banco `_test` local; nada de produção; e-mails só `@exemplo.com`.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | head `350f606` + testes novos, sem a correção: `next-step.test.ts` 6 falhas (retida, disputa, estorno, barreira de estorno, ordem, nome acessível); `next-step-page.test.ts` 2 falhas + 3 que dependem do componente novo; `order-next-step-money.test.ts` 5 falhas (`orderMoneyAttention` não existe — os cenários do banco chegam até lá: retida = `held` no R-89, estorno = `unknown`); `account-order-photos.test.ts` passa (BAIXA-1/4 só corrigem texto e cobrem caso que já funcionava). |
| [`after.log`](after.log) | os mesmos 4 arquivos: 11 + 5 + 5 + 4 passam; regressão de 23 suítes de banco (323 testes — a soma das 23 linhas do log; o "359" anterior estava errado: baixos parte 3, BAIXA-D da conferência) que passam por `changeOrderStatus`/`registerShipment`, pelas barreiras do R-38 e do Checkout Pro, pela Operação de hoje e pelo R-87; testes que leem a página; typecheck e lint; E2E com build de produção: `checkout-pro` 11/11 e os da página do pedido no painel (`r37`, `stage25`, `stage26c3`, `fluxos-criticos`) 43/43. |

## Navegador (build de produção, banco fictício de capturas)
Três pedidos fictícios criados pelos serviços reais com o Mercado Pago simulado dos testes (cliente "Rita Topo (teste)",
`rita.topo@exemplo.com`): #29 cobrança retida (valor diferente), #30 disputa aberta, #31 estorno parcial com a resposta
perdida. Conferido no Chromium, em 1280 px e 390 px:

| Pedido | Topo (texto visível) | Nome acessível | Destino | Foco depois do clique |
|---|---|---|---|---|
| #29 aguardando pagamento | Conferir a cobrança retida no Mercado Pago | … — ir para a seção “Pagamento pelo Mercado Pago” | `#mercadopago` | a seção "Pagamento pelo Mercado Pago (Checkout Pro)" |
| #30 pago | Resolver a disputa no Mercado Pago | … — ir para a seção “Pagamento pelo Mercado Pago” | `#mercadopago` | a mesma seção |
| #31 pago | Conferir o estorno sem resultado confirmado | … — ir para a seção “Pagamento” | `#pagamento` | o título "Pagamento" |

Antes da correção, os três mostravam "Aguardar pagamento" (#29) e "Separar e preparar" (#30, #31).

Capturas (fora do repositório, pasta da coordenação `capturas/54/`; feitas na árvore de trabalho equivalente ao `c23eb0c`,
antes do commit): `1-retida-*`, `2-disputa-*`, `3-estorno-*`, cada uma
em `computador`, `celular` e `computador-destino` (depois do clique). No #31, o estorno foi criado pelo caminho de teste
(como o fixture `--stuck-refund` do E2E): por isso a mesma página mostra também o aviso "Estorne no painel do Mercado Pago"
do Checkout Pro — dado fictício, só para mostrar o aviso novo.
