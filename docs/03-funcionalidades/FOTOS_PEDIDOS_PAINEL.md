# Fotos dos produtos nos pedidos do painel — impacto, falhas e rollback

> [Índice da documentação](../README.md) › **Funcionalidades**

> Branch `claude/uiux-order-photos`, base `main` `a3d563c` (11/10/2026). Origem: 3º commit da prévia UI/UX (`34e3410`),
> que nunca chegou ao repositório; reimplementado a partir da descrição e das capturas da prévia. Pedido do dono:
> "foto do produto nos pedidos, como no Mercado Livre". Aguarda aprovação visual do dono e revisão independente.

## 1. O que muda

| Tela | Mudança | Arquivos |
|---|---|---|
| Operação de hoje | foto principal ao lado de cada item | `admin/operacao/page.tsx` |
| Lista de pedidos | coluna "Itens" vira "Produtos": até 3 fotos sobrepostas, "+N", nome do item principal | `admin/pedidos/page.tsx` |
| Detalhe do pedido | foto ao lado de cada item (2 imports, 1 linha de dados, a célula do item) | `admin/pedidos/[id]/page.tsx` |
| Painel, registro inexistente | página "Não encontrado" dentro do painel, com os atalhos que o papel abre (Pedidos, Produtos) e Visão geral | `admin/not-found.tsx` |
| Lista de produtos, telas médias (768–1279 px) | código, categoria e opções numa linha sob o nome; ações numa linha só a partir de 900 px | `admin/produtos/page.tsx` |

Peças novas: `src/modules/orders/order-thumbs.ts` (leitura) e `src/components/admin/product-thumb.tsx` (desenho).

## 2. Regras da leitura nova

- Só leitura, exige `orders.read` (a mesma permissão das telas de pedido), e escopada por pedido: recebe IDs de pedidos e
  só lê fotos de produtos que estão nos itens deles. Devolve só `url` e categoria. A UI não acessa o Prisma.
- A foto é a **atual** do produto: o pedido guarda nome, SKU e preço da venda, não a imagem. Nada é gravado no pedido.
- Foto principal = mesma regra da loja: a marcada como principal; senão, a de menor ordem.
- Sem foto, ou se a foto não carregar (arquivo removido, armazenamento fora): a ilustração da peça pela categoria
  (`SafeImg` + `ProductArt`, os mesmos da loja).
- Lista de pedidos: itens em ordem de maior valor (desempate pelo nome), até 3 fotos; "+N" = itens além dos 3.
  Número constante de consultas por chamada (itens dos pedidos da página, produtos com categoria e 1ª imagem), nunca uma
  por pedido ou item. Não há teste que conte consultas (registrado na revisão).

## 3. Cenários de falha

| Cenário | Efeito | Evidência |
|---|---|---|
| Papel sem `orders.read` | a leitura recusa (`ForbiddenError`); as telas já exigiam a mesma permissão | `tests/db/order-thumbs.test.ts` |
| Produto sem foto | ilustração da peça; o item nunca some da lista | idem |
| Foto removida ou armazenamento fora | `SafeImg` troca pela ilustração, inclusive antes da hidratação | capturas "sem foto" |
| Produto trocou de foto depois da venda | o painel mostra a foto nova (documentado: é a foto atual) | — |
| Pedido com muitos itens | 3 fotos + "+N"; contagem total correta | teste "até 3 fotos" |
| Dinheiro, estoque, reserva, cobrança, estorno, webhook | nada muda: nenhuma escrita, nenhum service existente alterado | diff |
| Concorrência / duplicidade / clique duplo | não se aplica: só leitura, sem ação nova | — |

## 4. Rollback

Antes do merge: fechar o PR. Depois: `git revert -m 1 <merge>`; sem migration, dado ou configuração. As telas voltam
a mostrar só texto; a leitura nova deixa de ser chamada.

## 5. Conflitos conhecidos

Os PRs abertos #36 (painel do pedido, caixa do Checkout Pro) e #38 (R-87) mexem em telas de pedido. Aqui o detalhe do
pedido muda só 4 linhas; quando eles entrarem, a `main` é incorporada por merge antes do merge deste PR.
