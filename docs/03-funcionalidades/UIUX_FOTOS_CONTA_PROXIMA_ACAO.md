# Fotos em "Meus pedidos" e próxima ação no pedido do painel

> [Índice da documentação](../README.md) › **Funcionalidades**

> Itens 1 e 2 da prévia de UI/UX (os que esperavam o #36 e o #38). Branch `claude/uiux-account-photos-next-action`, base
> `main` `9f5b0d1` (11/10/2026). Correção da revisão independente (MÉDIA-1, BAIXA-1, BAIXA-3, BAIXA-4) na seção 3,
> escrita ANTES do código da correção.

## 1. Foto dos produtos na área do cliente
- **Onde:** cartões de pedido em "Minha conta" e "Meus pedidos", e a lista de itens no detalhe do pedido.
- **Regra (fonte única):** a mesma do painel (PR #40), agora exportada de `src/modules/orders/order-thumbs.ts`
  (`PRODUCT_THUMB_SELECT` + `toThumb`): foto principal ATUAL do produto (senão a de menor ordem); sem foto, ou se ela não
  carregar, a ilustração da peça pela categoria (a mesma da loja).
- **Dados:** a foto vem no MESMO `select` dos pedidos do cliente (`customer-account.service.ts`), sem consulta por item. O
  DTO ganha só `thumb: { url, categoryName }` por item; **nenhum campo de id do produto ou da imagem é lido nem sai** (o
  detalhe do pedido continua com os ids que já tinha, como o do próprio pedido e os de documentos e fotos da conta —
  baixos parte 3, BAIXA-D da conferência). A **URL** da foto é a pública da vitrine
  (`/uploads/products/<produto>/<arquivo>`): ela contém o caminho em que a foto foi gravada, como na loja, e não acrescenta
  nada ao que qualquer visitante já vê. Esconder também esse caminho exigiria uma rota opaca de foto (fora deste PR).
- O pedido guarda nome, SKU e preço da venda, não a imagem: se a foto do produto mudar, o pedido mostra a nova. Nada aqui
  escreve no pedido.

## 2. Próxima ação no topo do pedido do painel
- **Antes:** o topo repetia a situação do pedido ("Pago", por exemplo), que já aparece no cartão "Pedido" logo abaixo.
- **Agora:** o topo mostra a **próxima ação** como botão que leva à seção certa da página (âncora); sem permissão de mudar
  o pedido (`orders.status`), só o texto.
- **Regra (fonte única):** `src/modules/orders/next-step.ts`. `nextActionFor` saiu de `insights.service.ts` (Operação de
  hoje) sem mudar os textos; `orderNextStep` põe as **pendências de dinheiro** antes de qualquer passo, nesta ordem:
  1. exceção de pagamento aberta → "Resolver a exceção de pagamento" (vai para a exceção);
  2. pagamento sem resultado confirmado → "Verificar o pagamento no Mercado Pago" (vai para Pagamento);
  3. disputa aberta no Mercado Pago → "Resolver a disputa no Mercado Pago" (vai para o bloco do Mercado Pago);
  4. cobrança RETIDA pela conferência, ou cobrança ligada que deixou de passar na conferência → "Conferir a cobrança retida
     no Mercado Pago" (vai para o bloco do Mercado Pago);
  5. estorno sem resultado confirmado → "Conferir o estorno sem resultado confirmado" (vai para Pagamento);
  6. pedido pago ou em preparação com a barreira de estorno do R-38 → "Conferir o estorno antes de expedir" (vai para
     Pagamento);
  7. pedido de cancelamento do cliente (expedição retida) → "Ver o pedido de cancelamento do cliente";
  8. senão, o texto da Operação de hoje ("Separar e preparar", "Registrar expedição", "Postar e informar rastreio",
     "Marcar como enviado", "Acompanhar entrega").
- "Aguardar pagamento" só informa (sem botão): nada no topo leva a cobrar de novo. Pedido entregue, cancelado ou estornado
  sem pendência de dinheiro: sem próxima ação.
- O botão **só rola a página** até a seção; nenhuma ação é executada por ele. Quem decide o que pode acontecer continua
  sendo o serviço (transições, bloqueio de expedição, estorno).
- **Diferença conhecida (BAIXA-2 da revisão, fica para o PR de baixos):** a Operação de hoje mostra a urgência "Despachar —
  prazo vencido"; o topo do pedido não (o prazo depende do prazo de cada produto e de uma configuração, e a página não o
  calcula). No pedido pago, o topo diz "Separar e preparar"; na Operação de hoje, o mesmo pedido pode aparecer como
  "Despachar — prazo vencido". Os textos são os mesmos; só a urgência não vem para o pedido.

## 3. Correção da revisão independente (11/10/2026)

### MÉDIA-1 — o topo não conhecia três situações de dinheiro
**Problema.** Com (a) cobrança RETIDA do Checkout Pro, (b) disputa no Mercado Pago ou cobrança que deixou de passar na
conferência e (c) estorno sem resultado confirmado, o topo dizia "Aguardar pagamento" ou mostrava "Separar e preparar" /
"Registrar expedição" / "Marcar como enviado", enquanto a própria página (em vermelho) e o serviço mandavam parar. Nenhum
dinheiro se movia errado (o serviço continuava barrando), mas a frase mais lida da página contrariava as advertências e a
regra do projeto: cobrança ou estorno desconhecido nunca vira "ainda não pagou" nem "siga".

**Correção (mesmos predicados do serviço, sem regra nova).**
- `orderFulfillmentBlocks` (`orders.service.ts`) passa a ser a **leitura única** das duas barreiras de expedição — as
  funções do banco `order_refund_fulfillment_block` (R-38) e `checkout_charge_fulfillment_block` (Checkout Pro). Usam esta
  função: `changeOrderStatus` e `registerShipment` (com o pedido travado, como antes) e o topo da página (só leitura).
  Assim o botão do topo e o bloqueio nunca divergem.
- `orderMoneyAttention` (`orders.service.ts`, exige `orders.read`) junta, numa leitura só: as duas barreiras acima; o
  estorno sem resultado confirmado pelo `unconfirmedRefundWhere` (o MESMO do filtro "Estorno sem confirmação" da lista de
  pedidos e do indicador de prontidão); e a cobrança retida pelo `chargeInProgress` do R-89 (a MESMA regra que impede o
  cliente de receber link para pagar de novo: retida que não esteja recusada/cancelada; situação desconhecida conta).
- A página calcula a próxima ação **depois** do `Promise.all` (com essas leituras prontas), e não antes.
- Onde cada pendência vale: disputa, cobrança retida e estorno sem resultado confirmado valem em **qualquer** situação do
  pedido (como a exceção de pagamento já valia); a barreira de estorno do R-38 só vale no pedido **pago ou em preparação**,
  porque é ali que ela barra (no pedido estornado ela é sempre verdadeira e não pede nada).
- **Destino do botão.** Retida e disputa levam ao **bloco do Mercado Pago** (Checkout Pro), onde estão a cobrança em vermelho
  e o que fazer. A revisão sugeria "Pagamento", mas, no pedido aguardando pagamento com cobrança retida, a seção Pagamento
  diz "Sem pagamento registrado" e mostra "Cancelar pedido": levar a pessoa para lá seria levar para o lugar errado. O bloco
  do Mercado Pago sempre existe nesses casos (a cobrança observada pertence a uma sessão deste pedido). Os dois casos de
  estorno levam a Pagamento, onde estão os estornos.

### BAIXA-1 — URL da foto
O texto da seção 1 e o comentário do serviço diziam que "o id do produto não sai"; vale para os **campos**, não para a URL
pública da foto. Texto corrigido; o teste passa a usar a forma real da URL e confere as **chaves** do `thumb` (só `url` e
`categoryName`: nenhum campo de id do produto ou da imagem), não a ausência do id como texto.

### BAIXA-3 — o botão parecia executar, mas só leva à seção
- O botão ganha nome acessível "<próxima ação> — ir para a seção “<seção>”" (o texto visível continua no começo do nome).
- O alvo deixa de ser um `<div>` vazio: o `id` vai para o **título da seção** (ou para a própria seção, no bloco do Mercado
  Pago, na exceção e na solicitação), com `tabIndex={-1}`. O Next leva o foco até o alvo ao seguir a âncora; com o alvo
  focável e nomeado, o leitor de tela anuncia para onde foi, e o Tab continua dali. Nada muda na aparência.

### BAIXA-4 — lacunas de teste
- Pedido feito sem entrar na conta (`placedWithoutAccount`) mostra a foto na conta (só a foto; endereço e afins continuam
  escondidos, regra do R-87 inalterada).
- Cada destino do botão existe como `id` na página (teste lê o código da página, como o `checkout-session-panel.test.ts`).
- Sem `orders.status`: texto sem botão (renderização real do trecho do topo).

### Impacto
- **Telas:** só o topo da página do pedido no painel (rótulos novos nas três situações) e a acessibilidade da âncora. O
  componente `Section` do painel ganha uma propriedade opcional (`anchorId`); quem não a usa não muda.
- **Serviço:** `changeOrderStatus` e `registerShipment` trocam as duas chamadas pela função única `orderFulfillmentBlocks`:
  mesmas funções do banco, mesma ordem (estorno antes da cobrança), mesmas mensagens e mesmo campo de erro. A única
  diferença é que a barreira da cobrança passa a ser lida também quando a de estorno já barrou (uma consulta `STABLE` a
  mais, só leitura, dentro da mesma transação).
- **Banco:** sem migration. A barreira de estorno (`order_refund_fulfillment_block`) trava a linha do pagamento
  (`FOR UPDATE`) pelo tempo da consulta — a mesma trava curta que ela já usa para se alinhar com a reserva de estorno. Na
  página, isso só faz a leitura esperar uma reserva de estorno em andamento terminar (milissegundos); nada é gravado, e a
  leitura não segura outra trava (não há como formar impasse).
- **Dinheiro, estoque, acesso:** nada muda. Nenhuma regra nova de bloqueio; nenhum botão novo que execute algo.

### Cenários de falha (da correção)
- **Leitura desatualizada** (a situação muda entre abrir a página e clicar): o topo é só orientação; o serviço revalida
  tudo com o pedido travado, como sempre.
- **Clique duplo / resposta perdida / concorrência:** nada é gravado pelo topo.
- **Mercado Pago fora:** nada é consultado no Mercado Pago; só o banco local.
- **Banco fora ou leitura com erro:** a página falha inteira, como já falhava com as outras leituras — nunca mostra
  "Separar e preparar" por falta da informação.
- **Cobrança retida sem desfecho no sistema:** a retida (R-89) não tem um estado "resolvida"; enquanto ela não for recusada
  ou cancelada no Mercado Pago, o topo continua mandando conferir (lado seguro; o mesmo vale para o aviso do cliente no
  R-89).
- **Acesso de outra pessoa:** a leitura exige `orders.read`; sem `orders.status`, só o texto.

### Rollback
Reverter o commit da correção (volta ao estado anterior do PR) ou o PR inteiro. Sem migration, dado ou configuração.

## Cenários de falha
- **Foto removida ou fora do ar:** a ilustração pela categoria aparece no lugar (mesma reserva da loja).
- **Acesso de outra pessoa:** o filtro pelo dono (`customerId`) não mudou; pedido de outra pessoa continua inacessível
  (teste).
- **Clique duplo / resposta perdida / concorrência:** não se aplicam — nada é gravado. O botão do topo é um link interno.
- **Estado de pagamento ou estorno desconhecido, cobrança retida ou em disputa:** o topo nunca sugere cobrar; com cobrança
  retida, disputa, pagamento sem resultado confirmado ou estorno sem confirmação, manda conferir (seção 3). **Dois casos
  ainda caem no texto normal** (baixos parte 3, BAIXA-C da conferência; nenhum move dinheiro errado):
  - sessão do Checkout Pro `unknown`/`creating` no pedido aguardando: "Aguardar pagamento", sem botão (o serviço recusa
    cancelar e o bloco do Mercado Pago manda verificar);
  - estorno parcial `processing` há menos de 10 min: "Separar e preparar" (o valor está reservado e o serviço permite
    preparar; depois de 10 min ele conta como "sem confirmação").

## Testes
- `tests/db/account-order-photos.test.ts` (escrito antes, falhava): foto principal na lista, em Minha conta e no detalhe;
  nenhuma chave de id no DTO (URL na forma real); sem foto → ilustração; pedido de outra pessoa inacessível; pedido feito
  sem entrar na conta também com foto.
- `src/modules/orders/__tests__/next-step.test.ts` (escrito antes, falhava): próxima ação e seção por situação; lado
  seguro primeiro; pedido encerrado sem ação; textos da Operação de hoje iguais. Correção: retida, disputa, cobrança que
  deixou de passar na conferência, estorno sem resultado confirmado e barreira de estorno (escritos antes, falhavam); nome
  acessível do botão.
- `src/modules/orders/__tests__/next-step-page.test.ts` (correção, escrito antes, falhava): cada destino existe na página;
  a próxima ação é calculada depois das leituras; trecho do topo com e sem `orders.status`.
- `tests/db/order-next-step-money.test.ts` (correção, escrito antes, falhava): com o banco e os serviços reais, a leitura do
  topo bate com a barreira do serviço — retida (pedido aguardando), disputa (pedido pago; `changeOrderStatus` recusa) e
  estorno sem resultado confirmado.
- Evidência: `docs/evidence/uiux-54/`.

## Rollback
Reverter o PR. Sem migration, dado ou configuração.
