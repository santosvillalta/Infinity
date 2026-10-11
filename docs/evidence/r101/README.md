# Evidência — R-101 (textos do painel)

Documento: [`docs/04-pagamentos/R-101_TEXTOS_PAINEL.md`](../../04-pagamentos/R-101_TEXTOS_PAINEL.md). Rodado localmente em 11/10/2026, com
banco de teste descartável. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES, no código antigo. Falham: (a) rótulos da retida com "registre manualmente"; (b) exceção do pedido cancelado sem o painel do Mercado Pago; (c) nenhuma linha fora de "aguardando"; a linha "Nenhuma ação" aparecendo com exceção aberta (teste estático do painel). Também falha a expectativa antiga do R-90 que muda de propósito. |
| `after.log` | Depois: painel 3/3, cobranças 45, sessões 32, A-10 11, R-37 32, pagamentos 16. Typecheck e lint limpos. |

Capturas (computador e celular, com a coordenação, para o "sim" do dono): pedido pago com a sessão vencida (linha neutra),
pedido cancelado com pagamento tardio (exceção com o caminho, sem "Nenhuma ação") e cobrança retida por meio.
