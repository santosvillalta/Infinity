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

## Conferência do delta (SHA `7738bee`): correções
A `main` nova foi incorporada (`f4ca4fd`, com o #41, o #49/R-89 e o #50).

| Arquivo | O que mostra |
|---|---|
| `delta-before.log` | Testes novos no `7738bee`. **Falham:**<br>- MÉDIA-A: o teste de banco falhou já no cenário da 2ª aprovação, ainda lendo "não exige ação"; o do Pix tardio sem estoque estava no mesmo teste e não chegou a rodar; a exceção aberta não contava como pendência; o teste estático também falha;<br>- BAIXA-B: "se estiver aprovada";<br>- BAIXA-C: "não devolva duas vezes".<br>A asserção da BAIXA-F ("nenhum outro aceit…") é de cobertura e já passava no `7738bee` (correção da terceira conferência, BAIXA-2). |
| `delta-after.log` | Depois, já com a `main` nova:<br>- typecheck e lint sem erros;<br>- `config` 20/20;<br>- banco, um arquivo por vez, com limites maiores (o executor de CI local estava ocupado): cobranças, A-10, ações e sessões do Checkout Pro, **102/102**. |

Capturas da versão **corrigida**, no computador e no celular, ficam com a coordenação:
- **A:** pago sem pendência;
- **D:** pago com disputa;
- **F:** pago com 2ª cobrança retida;
- **H:** pago com 2ª aprovação, que abre exceção; caso novo da MÉDIA-A;
- **B:** cancelado com pagamento tardio;
- **G:** cancelado com retida;
- **E:** aguardando com retida por valor.

## Terceira conferência (SHA `8e9ca2c`): BAIXA-1 a 6
| Arquivo | O que mostra |
|---|---|
| `d2-before.log` | Testes novos no `8e9ca2c`.<br>**Falham:**<br>- BAIXA-1: a retida pendente ou em análise sem orientação, e "Pago com…";<br>- BAIXA-5: linha de conta/ambiente sem "cada aviso";<br>- BAIXA-6: pago sem estoque sem dizer onde estornar.<br>**Passam, por serem de cobertura:** os dois testes de banco da MÉDIA-A, agora separados (BAIXA-2). |
| `d2-after.log` | Depois: typecheck e lint sem erros; `config` 22/22; Checkout Pro no banco **103/103**. |

Capturas novas, só das telas que mudaram: **E** (aguardando com retida por valor) e **F** (pago com 2ª cobrança retida),
no computador e no celular. Ficam na pasta de capturas da coordenação, em `pr53`.
