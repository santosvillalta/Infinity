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
