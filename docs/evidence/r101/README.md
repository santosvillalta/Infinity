# Evidência — R-101 (textos do painel)

Documento: [`docs/04-pagamentos/R-101_TEXTOS_PAINEL.md`](../../04-pagamentos/R-101_TEXTOS_PAINEL.md). Rodado localmente em 11/10/2026, com
banco de teste descartável. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES, no código antigo. Falham: (a) rótulos da retida com "registre manualmente"; (b) exceção do pedido cancelado sem o painel do Mercado Pago; (c) nenhuma linha fora de "aguardando"; a linha "Nenhuma ação" aparecendo com exceção aberta (teste estático do painel). Também falha a expectativa antiga do R-90 que muda de propósito. |
| `after.log` | Depois: painel 3/3, cobranças 45, sessões 32, A-10 11, R-37 32, pagamentos 16. Typecheck e lint limpos. |

Capturas (computador e celular, com a coordenação, para o "sim" do dono): pedido pago com a sessão vencida (linha neutra),
pedido cancelado com pagamento tardio (exceção com o caminho, sem "Nenhuma ação") e cobrança retida por meio.

## Revisão independente do PR #53 (SHA `b6a7068`) — correções
Antes da correção, a `main` foi incorporada (`13d7be7`).

| Arquivo | O que mostra |
|---|---|
| `review-before.log` | Testes novos rodados no código revisado (com a `main`). **Falham:**<br>- `config/__tests__/r101-panel-texts-review.test.ts` (8 de 8): pedido pago com cobrança retida, disputa ou conta divergente lia "não exige ação"; retida com "se não for aceitar"; "aparece como exceção"; "no Checkout Pro, só";<br>- o teste estático do painel (3 de 4): sem `sessionNeedsChargeAction`, sem `!cpChargeAction` e sem a orientação da disputa;<br>- 3 testes de rótulo em `checkout-pro-charges` (R-90/R-101), que mudam de propósito. |
| `review-after.log` | Depois: `config` 20/20; `checkout-pro-charges` 45/45; demais suítes do Checkout Pro (A-10, ações, revisões 1 e 2, sessões, correções da homologação, rollback) 98/98. |
| `review-checks.log` | typecheck sem erros; lint sem erros. Os 5 avisos são de arquivos que esta correção não mexe. |

Capturas (computador e celular) ficam com a coordenação, para o "sim" do dono:
- **A:** pedido pago sem pendência ("esta sessão não exige ação");
- **D:** pedido pago com disputa (linha da sessão e orientação da disputa);
- **F:** pedido pago com 2ª cobrança retida;
- **B:** pedido cancelado com pagamento tardio (exceção);
- **G:** pedido cancelado com cobrança retida, sem "Nenhuma ação";
- **E:** pedido aguardando com retida por valor (K7), sem "aceitar".
