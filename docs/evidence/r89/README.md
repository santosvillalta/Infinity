# Evidência — R-89 (sem link do Mercado Pago com cobrança em andamento)

Documento: [`docs/04-pagamentos/R-89_SEM_SEGUNDA_COBRANCA.md`](../../04-pagamentos/R-89_SEM_SEGUNDA_COBRANCA.md). Rodado localmente em
11/10/2026, com banco de teste descartável (Postgres 16) e Mercado Pago SIMULADO. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES da correção, no código antigo. O bloco de pagamento falha 1 de 10; o teste de banco do R-89 falha 7 de 7. Com Pix pendente, cartão em análise ou cobrança retida, o link continuava sendo entregue, e uma sessão nova abria mesmo com cobrança retida. |
| `after.log` | Depois: bloco 10/10, R-89 7/7 e todas as suítes de banco do Checkout Pro (sessões 32, cobranças 43, ações 13, revisões 13 e 7, A-10 11, homologação 19, rollback 3, orçamento 2, R-37 32). |
| `e2e.log` | Suíte `checkout-pro` (servidor próprio, Checkout Pro ligado, gateway de teste): 11/11. Inclui a verificação invertida das linhas 71–75: com o Pix pendente, nenhum "Continuar no Mercado Pago" e o texto "se já pagou, não pague de novo". |
| `checks.log` | Lint e build. |

As capturas (computador e celular, Pix pendente e antes do pagamento) ficam com a coordenação, para o "sim" do dono.
