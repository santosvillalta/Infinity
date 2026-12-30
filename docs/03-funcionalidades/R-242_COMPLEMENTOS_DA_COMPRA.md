# R-242 e complementos da compra (30/12)

Acertos pedidos depois das revisões e quatro detalhes aprovados pelo dono em 29/12. Sem migration.

## O que muda

| Item | Hoje | Depois |
|---|---|---|
| R-242 | Compra sem conta com o mesmo e-mail de uma conta que está sendo excluída podia ser desfeita pelo banco ("Tente novamente") | Sem sessão, o cadastro do e-mail é tomado antes do carrinho, na mesma ordem da exclusão |
| R-238 parte 2, cliente | A recusa de um kit sem as peças informadas não dizia o que fazer | Texto aprovado pelo dono (28/12): "[nome do kit]: indisponível no momento. Tire este kit do carrinho para continuar ou fale com a gente no WhatsApp." |
| R-238 parte 2, painel | Nada apontava qual kit à venda está sem as peças | "Outros pontos de atenção" lista o kit e leva ao produto (texto novo, precisa do "sim" do dono) |
| Resumo da compra | "1 pacote de 100 unidades · 100 unidades" | Com 1 pacote, sem repetir o total; a mesma função da página do link |
| Carrinho para cliente | O cartão não dizia que um produto do link não pode ser comprado | Aviso no cartão do link que vale (texto novo, precisa do "sim" do dono) |
| Marca no carrinho por link | Nome e arquivos escritos no meio do código | Vêm de `config/store.ts`; o que aparece não muda |
| Volta do R-232 | Cabeçalho do `down.sql` e documento com a ordem trocada | Ordem certa |

Também: `last_order_id` no modelo de dados, testes para duas comparações do envio repetido (documento e desconto do parceiro) e, em um teste de
acesso de emergência, a conferência da resposta. Com ela a causa da falha intermitente apareceu: a data do registro de segurança sai alguns
milissegundos à frente do relógio usado como fim do período, e um resumo pedido logo em seguida podia deixá-lo de fora. A janela do teste ganhou
folga; o produto não mudou.

**Não muda:** preço, estoque, cupom, quantidade vendida nem o que é recusado.

## Impacto

- **Compra (R-242):** uma leitura a mais, com trava, só quando não há sessão. A trava é a leve (`FOR KEY SHARE`), a mesma que a compra com conta
  usa: segura a exclusão do cadastro e não atrapalha uma compra com conta do mesmo e-mail que atualiza nome ou telefone. Uma trava mais forte
  criaria uma parada mútua nova entre essas duas compras; há teste para isso.
- Exclusão que termina durante a espera: o e-mail do cadastro mudou, a compra não o encontra e cria um cadastro novo, como hoje.
- **Kit:** só muda a frase da recusa e há uma linha a mais no painel, só para quem pode ver produtos.
- **Telas:** resumo do checkout, cartão da lista de carrinhos, visão geral do painel.

## Testes (antes e depois)

- R-242: exclusão e compra sem conta ao mesmo tempo, quatro vezes; compra com conta e sem conta do mesmo e-mail com o mesmo produto.
- Kit: peças apagadas enquanto o cliente está no checkout; linha do painel com e sem kit nessa situação.
- Resumo e marca: texto com 1 e com 2 pacotes; nenhum nome nem arquivo da marca escrito no código do carrinho por link; imagem com a mesma
  impressão digital antes e depois.

## Volta

Reverter o PR. Sem banco e sem configuração nova fora do código.

## O que é só da Infinity

Os arquivos da marca e o nome em `config/store.ts`. A frase "Seu carrinho na …" supõe um nome feminino ("a loja"). A imagem fixa de reserva
tem o nome desenhado: se o nome mudar, é preciso gerar de novo.

## Fica de fora (listado para decidir)

- A repetição do total físico com 1 pacote também aparece no carrinho ("Total físico"), na página do pedido e no pedido dentro da conta. Os
  e-mails mostram nome, opção e quantidade, sem repetir.
- A conversão de um orçamento não tem carrinho; a recusa de kit nesse caminho continua com a frase atual.
