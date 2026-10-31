# R-183 — o checkout soma o prazo de despacho ao prazo do frete

Arquiteto 18, 31/10/2026. Achado RG-8 do Revisor Geral (`docs/06-riscos-e-bugs/REVISAO_GERAL_2026-10-31.md`). Escrito antes da implementação.

## 1. O problema

A página do produto diz "Envio em até N dias úteis" (`product.leadTimeDays`, ou o padrão `shipping.default_lead_time_days`). O checkout
mostra só o prazo da transportadora ("Envio · até 3 dias úteis"), na escolha da entrega e na revisão; o pedido grava só `etaDays` do frete,
e a página do pedido diz "Até 3 dias úteis após o envio". Para item sob encomenda (quase todo o catálogo), o cliente paga contando com 3 dias
e recebe em ~18. A oferta vincula (CDC arts. 30/35): reclamação, desistência, contestação no Mercado Pago, Procon.

## 2. O que muda

- **Uma regra só para o prazo de despacho do pedido:** o MAIOR entre os itens, `leadTimeDays` do produto ou o padrão da loja
  (`shipping.default_lead_time_days`), igual à página do produto. Sai de `notifications.service.ts` (`dispatchDaysFor`, privado) para
  `src/modules/shipping/dispatch-days.ts`, usado pelo checkout e pelos e-mails. Sem prazo cadastrado → `null` (nada inventado).
- **Checkout, passo "Entrega":** acima das opções, quando há prazo de despacho: "Os prazos abaixo contam a partir do envio. Este pedido é
  despachado em até N dias úteis depois do pagamento."
- **Checkout, revisão:** o bloco "Entrega" mostra "Despacho em até N dias úteis + entrega em até M dias úteis" e o total ("até N+M dias
  úteis depois do pagamento", com "(estimativa)" quando o frete é estimado). Retirada: "Pronto para retirar em até N dias úteis".
- **Pedido:** `shippingSelected.dispatchDays` (JSON, sem migration) grava o prazo de despacho mostrado; a página de confirmação do pedido
  (`/pedido/[id]`), o pedido em "Minha conta" (`deadlineText`: antes do envio, despacho + entrega; depois do envio, só a entrega) e o e-mail
  "pedido recebido" passam a citar o despacho + a entrega. O e-mail "pagamento aprovado" usa o prazo gravado (o que o cliente viu), e só
  calcula de novo em pedido antigo. Pedido antigo (sem o campo) continua como hoje.
- Texto único da tela: `deliveryPromise` em `purchase-model.ts` (testado sem banco).
- Nada muda em valores, estoque, pagamento.

## 3. Cenários

| Cenário | Comportamento |
|---|---|
| Carrinho com item de prateleira (2 dias) e sob encomenda (15) | despacho = 15 (o maior) |
| Produto sem prazo e loja sem padrão | sem linha de despacho (como hoje) |
| Prazo do produto muda entre a revisão e o pedido | o pedido grava o valor lido na hora do pedido (o mesmo cálculo); o `expected` não compara prazo (não é dinheiro) |
| Frete "a combinar" (sem prazo) | só o despacho |
| Retirada (o provedor de retirada não informa prazo) | "pronto para retirar em até N dias úteis depois do pagamento" |
| Falha ao ler o prazo no e-mail | o e-mail sai sem a linha de prazo (nunca deixa de sair) |

## 4. Rollback

Reverter o commit. `dispatchDays` a mais no JSON de pedidos já gravados é ignorado pelo código antigo.

## 5. Testes

- Serviço (`tests/db/arq18-prazo-despacho.test.ts`, banco `_test`): passo "Entrega", revisão e pedido com item de 15 dias + frete de 3 →
  `dispatchDays: 15`, `etaDays: 3`; carrinho misto → o maior; sem prazo → `null`. Falha antes (`docs/evidence/arq18-prazo-despacho/before.log`).
- Puros: `deliveryPromise` (`purchase-model.test.ts`), `deadlineText` (`order-view.test.ts`), e-mail "pedido recebido"
  (`email-brand-catalog.test.ts`). Depois: `after.log`, 51/51.
- Capturas (computador e celular) do passo "Entrega", da revisão e da página do pedido, em banco de demonstração descartável, para o "sim" do
  dono: pasta da coordenação `capturas-arq18`. **Sem o "sim", não há merge.**
