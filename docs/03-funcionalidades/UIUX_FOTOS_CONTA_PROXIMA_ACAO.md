# Fotos em "Meus pedidos" e próxima ação no pedido do painel

> [Índice da documentação](../README.md) › **Funcionalidades**

> Itens 1 e 2 da prévia de UI/UX (os que esperavam o #36 e o #38). Branch `claude/uiux-account-photos-next-action`, base
> `main` `9f5b0d1` (11/10/2026).

## 1. Foto dos produtos na área do cliente
- **Onde:** cartões de pedido em "Minha conta" e "Meus pedidos", e a lista de itens no detalhe do pedido.
- **Regra (fonte única):** a mesma do painel (PR #40), agora exportada de `src/modules/orders/order-thumbs.ts`
  (`PRODUCT_THUMB_SELECT` + `toThumb`): foto principal ATUAL do produto (senão a de menor ordem); sem foto, ou se ela não
  carregar, a ilustração da peça pela categoria (a mesma da loja).
- **Dados:** a foto vem no MESMO `select` dos pedidos do cliente (`customer-account.service.ts`), sem consulta por item. O
  DTO ganha só `thumb: { url, categoryName }` por item; **o id do produto e o da imagem não são lidos nem saem** (a área
  do cliente continua sem ids internos). A foto já é pública (é a da vitrine).
- O pedido guarda nome, SKU e preço da venda, não a imagem: se a foto do produto mudar, o pedido mostra a nova. Nada aqui
  escreve no pedido.

## 2. Próxima ação no topo do pedido do painel
- **Antes:** o topo repetia a situação do pedido ("Pago", por exemplo), que já aparece no cartão "Pedido" logo abaixo.
- **Agora:** o topo mostra a **próxima ação** como botão que leva à seção certa da página (âncora); sem permissão de mudar
  o pedido (`orders.status`), só o texto.
- **Regra (fonte única):** `src/modules/orders/next-step.ts`. `nextActionFor` saiu de `insights.service.ts` (Operação de
  hoje) sem mudar os textos; `orderNextStep` acrescenta o lado seguro, nesta ordem:
  1. exceção de pagamento aberta → "Resolver a exceção de pagamento";
  2. pagamento sem resultado confirmado → "Verificar o pagamento no Mercado Pago";
  3. pedido de cancelamento do cliente (expedição retida) → "Ver o pedido de cancelamento do cliente";
  4. senão, o texto da Operação de hoje ("Separar e preparar", "Registrar expedição", "Postar e informar rastreio",
     "Marcar como enviado", "Acompanhar entrega").
- "Aguardar pagamento" só informa (sem botão): nada no topo leva a cobrar de novo. Pedido entregue, cancelado ou estornado:
  sem próxima ação.
- O botão **só rola a página** até a seção; nenhuma ação é executada por ele. Quem decide o que pode acontecer continua
  sendo o serviço (transições, bloqueio de expedição, estorno).

## Cenários de falha
- **Foto removida ou fora do ar:** a ilustração pela categoria aparece no lugar (mesma reserva da loja).
- **Acesso de outra pessoa:** o filtro pelo dono (`customerId`) não mudou; pedido de outra pessoa continua inacessível
  (teste).
- **Clique duplo / resposta perdida / concorrência:** não se aplicam — nada é gravado. O botão do topo é um link interno.
- **Estado de pagamento desconhecido:** o topo nunca sugere preparar, expedir ou cobrar; sugere verificar.

## Testes
- `tests/db/account-order-photos.test.ts` (escrito antes, falhava): foto principal na lista, em Minha conta e no detalhe;
  nenhum id de produto ou imagem no DTO; sem foto → ilustração; pedido de outra pessoa inacessível.
- `src/modules/orders/__tests__/next-step.test.ts` (escrito antes, falhava): próxima ação e seção por situação; lado
  seguro primeiro; pedido encerrado sem ação; textos da Operação de hoje iguais.

## Rollback
Reverter o PR. Sem migration, dado ou configuração.
