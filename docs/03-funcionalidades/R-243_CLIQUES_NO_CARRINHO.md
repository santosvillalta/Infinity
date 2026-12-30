# R-243 — cliques seguidos no + e no − do carrinho

Análise aceita pela coordenação em 30/12, com cinco acréscimos (abaixo). Sem migration e sem mudança de preço, estoque ou regra.

## Hoje

- Cada clique grava na hora e os botões ficam desligados até a resposta: cliques seguidos se perdem.
- A linha é recriada a cada gravação (`key` com a quantidade): o foco do teclado vai para o topo da página.
- Falha de rede na gravação não é tratada na linha.
- Quando o estoque cai, cada linha grava o seu ajuste (várias alterações contam no limite de uma vez).

## Como passa a ser

1. O número muda na hora (mínimo, passo e máximo pelas funções que já existem; o servidor confere tudo de novo).
2. Grava cerca de 0,6 s depois do último clique; nunca duas gravações da mesma linha ao mesmo tempo; o que mudar durante uma vai na seguinte.
3. Enquanto houver mudança pendente, os valores que ainda são os antigos (preço da linha, total físico, resumo e barra do celular) mostram
   "Atualizando…" no mesmo espaço. Nenhum preço é calculado no navegador.
4. Ir para o checkout (ou outra página da loja) com mudança pendente: grava na hora, o botão mostra "Atualizando…" e a página segue quando o
   servidor responder. A pendência é do carrinho inteiro. Recusa: fica no carrinho com a mensagem.
5. Fechar ou recarregar com pendência: aviso do navegador. "Voltar": o que faltava é enviado.
6. "Remover" cancela o que estava pendente.
7. Recusa: a linha volta ao último número confirmado, com a mensagem do servidor.
8. Sem resposta em 10 s (ou falha de rede): nada é suposto. Sai o "Atualizando…", a mensagem "Não foi possível atualizar o carrinho. Tente
   de novo." aparece e a tela relê o carrinho se o servidor responder. O checkout nunca fica preso.
9. Estoque menor que o carrinho: um ajuste só, calculado no servidor, que apenas diminui e conta 1 no limite.

## Impacto

- **Arquivos:** `cart-line-controls.tsx`, um módulo novo para a fila (`quantity-sync.ts`) e um para a tela (`cart-sync.tsx`),
  `carrinho/page.tsx`, `sticky-total-bar.tsx`, `carrinho/actions.ts`, `cart.service.ts`.
- **Dinheiro e estoque:** a quantidade continua gravada pela mesma função (`setQuantity`), com as mesmas conferências. O pedido continua
  protegido pelo que a tela de revisão envia (`expected`): se o carrinho for outro, o servidor recusa ("Seu carrinho mudou").
- **Resposta atrasada depois do aviso de 10 s:** pode gravar depois. A tela relida mostra o que o servidor tem; no pior caso vale o item acima.
- **Duas abas:** continua valendo a última gravação, como hoje.
- **Limite do R-236:** uma rajada de cliques conta 1.
- **Acesso e dados pessoais:** nada muda; a ação nova usa o cookie do carrinho, como as outras.

## Testes (antes e depois)

- Regra da fila (unidade): junta cliques, uma por vez, recusa, sem resposta, várias linhas, remover.
- Navegador, computador e celular: 5 cliques = +5 com uma gravação e foco no botão; checkout logo em seguida mostra o número novo; recusa;
  servidor sem resposta; remover com pendência; duas linhas acima do estoque com um ajuste só.

## Volta

Reverter o PR. Sem banco e sem configuração.

## O que é só da Infinity

Nada: não há marca, texto de ramo nem configuração nova.
