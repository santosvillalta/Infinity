# R-232 — provas

- Recurso novo: antes deste PR não havia tela, rota nem tabela, então não há "antes" para os testes dele.
- `before-excluido.log`: o caso em que o teste falhou de verdade (criar o link enquanto o produto era excluído), antes da trava.
- `after.log`: os testes depois.
- Sabotagens feitas uma a uma no código, todas pegas pelos testes: sem permissão ao criar; vencido ou desligado continuando a valer;
  quantidade somando em vez de ficar a maior; sem o limite de código errado; remontando a imagem a cada visita; sem apagar a imagem ao
  desligar; duas visitas montando duas vezes; guardando a imagem usada por demora; teto de links sem a trava.

## Achados ao fotografar as telas (corrigidos antes do envio)

- A lista do painel falhava assim que existia um link valendo: a tela do servidor chamava uma função de um arquivo do navegador.
  Teste novo (`src/app/__tests__/server-client.test.ts`, depois estendido a todas as telas), que falhou antes (`before-lista-quebrada.log`) e passa depois.
- Na imagem com fotos, o quadro dos produtos passava por cima do título: medidas ajustadas e conferidas com 1, 2 e 5 produtos.
- Na montagem, o total aparecia como zero enquanto carregava: agora aparece um traço.

## "Comprar agora" com contador próprio (ajuste do R-236)

- Antes: `before-comprar-agora.log` (os quatro testes novos falham). Depois: `after-comprar-agora.log`.

## Acertos na página do cliente (pedido da coordenação)

- Com 1 pacote, o total de unidades não é mais repetido (`before-linha-pacote.log` / `after-linha-pacote.log`).
- Item indisponível: só a foto e o nome ficam apagados; o aviso tem cor cheia.

## Volta da migration

Em banco descartável: migrações aplicadas, `docs/rollback/20261229120000_shared_carts.down.sql` executado (as três tabelas, a permissão
e o registro da migração saíram) e migrações reaplicadas sem erro.

Repetida com links, imagens e um carrinho de cliente já gravados (`volta-com-dados.log`): só os links se perdem; produtos, carrinhos,
usuários e auditoria ficam, e a estrutura do banco fica idêntica à de um banco montado só com as migrações da `main`.

## Acertos da revisão independente (29/12)

Cada teste abaixo falhou no código anterior e passa depois.

- R-245, ordem de atualização igual à da compra: `tests/db/r232-ordem-da-compra.test.ts`.
- Itens lidos em lote, sem segunda regra: `tests/db/r232-lote.test.ts` (compara item a item) e `tests/db/r232-consultas.test.ts`
  (o número de consultas não cresce com os itens).
- Lista completa, teto por linha, limite por IP e aviso do que ficou de fora: `tests/db/r232-acertos.test.ts`.
- Imagem sem busca fora e com prazo: `tests/db/r232-imagem-e-rotas.test.ts`.
- A lista de tarefas automáticas de `tests/db/ops.test.ts` inclui `shared-cart-cards`.
- Depois de juntar a main (`24368afb`): erro provocado em `/separado` (banco descartável sem a tabela) mostra a tela de erro da loja, sem o código na tela, nos links ou no registro do servidor.
