# R-231 — um envio do carrinho vira um pedido

Escrito antes do código.

## O que muda
- A compra trava a linha do carrinho antes de ler os itens. Um segundo envio do mesmo carrinho espera e encontra o carrinho vazio.
- O carrinho passa a guardar o último pedido feito dele (`carts.last_order_id`, coluna nula). O segundo envio leva a esse pedido.
- Kit com peça excluída não vira pedido (R-227), na compra e na conversão de orçamento.

## Quando o segundo envio recebe o pedido já criado
Só se **tudo** valer; senão a resposta é a de hoje ("Seu carrinho está vazio."):
1. o carrinho deste navegador está vazio e sem cupom digitado depois;
2. o pedido tem menos de 30 minutos (o prazo da reserva);
3. o pedido não está cancelado nem estornado; aguardando pagamento, só com a reserva ainda valendo;
4. a tela mandou os mesmos itens (opção, quantidade e preço), o mesmo total e frete e o mesmo cupom;
5. mesma entrega: endereço, serviço de frete, contato e observação;
6. mesmo dono: pedido com conta só para a sessão dessa conta; pedido sem conta só sem sessão.

Acesso à página do pedido: a mesma regra da repetição pela chave da tela (`grantsOrderCookie`). Comprar de novo os mesmos itens depois
continua criando pedido novo, porque o carrinho volta a ter itens.

## Impacto
- Sem tela nem texto novo. O que o cliente vê de diferente: o envio repetido abre a página do pedido já criado.
- Reserva, cupom, parceiro, limite de visitante, retirada e e-mail contam uma vez.
- "Adicionar", "Comprar agora" e cupom no mesmo carrinho esperam a compra terminar. Antes, o que entrasse nesse intervalo era apagado.
- Dentro da transação só há banco: o frete é cotado antes e o e-mail sai depois.
- Ordem das travas: cadastro (leve, `FOR KEY SHARE`, só com sessão) → carrinho → produtos. O cadastro vem antes porque a anonimização
  trava o cadastro e depois apaga o carrinho.

## Falhas
| Cenário | Resultado |
|---|---|
| O primeiro envio falha no meio | nada é gravado; o segundo cria o pedido |
| Resposta do primeiro perdida | o reenvio leva ao pedido |
| Duas abas, chaves diferentes ou sem chave | um pedido |
| Outra pessoa, outra entrega, outro cupom | resposta de hoje |
| Banco fora ou sem conexão livre | o erro sai como veio; não há segunda consulta (só as recusas da própria loja procuram o pedido) |

## Volta
A migration só acrescenta a coluna, sem índice, sem chave estrangeira e sem preencher o passado. Reverter o código num commit novo que
mantém a pasta da migration (o código antigo ignora a coluna). Para publicar um commit antigo, rodar antes o script
`docs/rollback/20261228150000_cart_last_order.down.sql`.
