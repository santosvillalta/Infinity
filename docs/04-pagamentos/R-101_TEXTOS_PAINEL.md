# R-101 — textos do painel que prometiam ação inexistente ou escondiam o caminho do dinheiro

> [Índice da documentação](../README.md) › **Pagamentos**

> Risco R-101 (LOW), da revisão independente do PR #36, BAIXA-6 e MÉDIA-2(ii), mais o achado A da conferência do delta do #36.
> PR dos baixos, parte 2b, da fila da coordenação (11/10/2026). Base: `main` (`71e129e`). Escrito ANTES da implementação.
> **Muda texto do painel: vai para o "sim" do dono, com capturas.**

## Problema
- **(a)** A cobrança retida por valor (`held_amount`) diz "Decida e registre manualmente", e a retida por meio (`held_method`)
  diz "Decida manualmente". Mas **não existe registro manual de pagamento no pedido** (`CHECKOUT_PRO.md` §9.1): o pedido só
  fica pago por cobrança aprovada e consultada por id.
- **(b)** No pedido cancelado com pagamento tardio (`paid_on_cancelled_order`):
  - a exceção manda "Estorne o pagamento" sem dizer que, no Checkout Pro, a devolução é só pelo painel do Mercado Pago (A-10);
  - logo abaixo, a tela mostra "Nenhuma ação de pagamento disponível nesta situação".
- **(c)** Fora de "Aguardando pagamento", o painel esconde TODO texto de orientação da sessão.
  - Isso inclui as sessões em criação, incertas e divergentes, que a prontidão ainda conta em pedido cancelado.
  - Quem abre o pedido não sabe o que fazer, nem que um pagamento que chegar vira exceção.

## Regra nova (textos)
- **(a) Retida por valor:**
  > Confira o valor no painel do Mercado Pago (parcelamento com juros? — K7). Se não for aceitar, devolva por lá. Nada foi
  > aplicado ao pedido e não existe registro manual de pagamento: o pedido só fica pago por cobrança aprovada e conferida.

  **Retida por meio:**
  > Pago com meio fora de cartão de crédito/Pix (K8). Confira no painel do Mercado Pago e devolva por lá se não for aceitar.
  > Nada foi aplicado ao pedido e não existe registro manual de pagamento.
- **(b) Exceção "Pagamento recebido em pedido cancelado":**
  > O pedido continua cancelado (não reabre nem é enviado). Devolva o pagamento — no Checkout Pro, só pelo painel do Mercado Pago —
  > e depois use "Verificar devolução no Mercado Pago". A pendência só encerra com o valor devolvido.

  Com exceção aberta, a tela não mostra "Nenhuma ação de pagamento disponível".
- **(c) Linha neutra por situação do pedido**, para as sessões que ainda podem receber pagamento (em criação, aberta, prazo
  vencido, incerta, divergente):
  - pedido pago, em preparação, enviado ou entregue: "Pedido já pago: esta sessão antiga não exige ação.";
  - pedido cancelado: "Pedido cancelado: pagamento que chegar por esta sessão aparece como exceção, com o dinheiro preservado; a
    devolução é feita só no painel do Mercado Pago.";
  - pedido estornado: nenhuma linha. Nada foi decidido para esse caso, e o painel não inventa;
  - aguardando pagamento: as orientações de hoje (R-90), sem mudança.

## O que NÃO muda
- Nenhuma regra de dinheiro: nada é aplicado, devolvido ou cancelado automaticamente.
- Os botões ("Verificar no Mercado Pago", "Verificar devolução no Mercado Pago").
- O R-90: com o pedido aguardando pagamento, a orientação de cancelar e refazer continua igual.

## Impacto e rollback
- Só texto e uma condição de exibição no painel. Sem migration.
- Rollback: reverter o PR.

## Cenários de falha (regra do dono)
- **Equipe segue o texto ao pé da letra:** não há mais promessa de "registro manual" nem de estorno pela Infinity no Checkout
  Pro (o servidor recusa, A-10). O caminho real (painel do Mercado Pago e "Verificar devolução") está escrito.
- **Pedido pago com sessão antiga:** a linha diz que não há ação. Não manda cancelar pedido pago, e o servidor recusa de
  qualquer forma.
- **Concorrência, resposta perdida, provedor fora, acesso de outra pessoa:** sem mudança, porque é só texto.

## Testes (antes da implementação)
- `tests/db/checkout-pro-charges.test.ts`, seção 6:
  - os rótulos `held_amount` e `held_method` não falam em "registre manualmente" e citam o painel do Mercado Pago;
  - `checkoutSessionAction` dá a linha neutra por situação: pago, cancelado, estornado sem linha, e aguardando como antes;
  - substitui a regra "só aguardando pagamento" do R-90, MÉDIA-1, que muda de propósito.
- `src/lib/__tests__` ou `config/__tests__`: o texto da exceção `paid_on_cancelled_order` cita o painel do Mercado Pago e o botão
  "Verificar devolução no Mercado Pago".
- Capturas do painel, no computador e no celular: pedido pago com sessão vencida, pedido cancelado com pagamento tardio e
  cobrança retida.
