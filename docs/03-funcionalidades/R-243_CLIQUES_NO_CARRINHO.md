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
6. "Remover" cancela o que estava pendente; entra na mesma fila, com o mesmo prazo e o mesmo aviso.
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

## Depois da revisão (30/12)

| Achado | Acerto |
|---|---|
| Voltar em seguida aos cliques e avançar mostrava o número velho, e o clique seguinte apagava o aumento | Se algo ainda gravava quando o carrinho fechou, a abertura seguinte relê do servidor antes de aceitar cliques; até lá, tudo mostra "Atualizando…". Vale também para a tela que o navegador guarda inteira (voltar no celular) |
| "Você economiza" mostrava o valor antigo | Espera junto com o total |
| O prazo de 10 s contava o tempo de fila | Uma gravação por vez no carrinho inteiro; o prazo conta de quando ela sai. A espera inteira tem teto de 30 s |
| Uma linha travada recarregava a página e perdia a mudança da outra | A tela relê sem recarregar a página (sem pergunta de saída) e a outra linha é gravada depois |
| "Remover" sem resposta ficava girando | Aviso e botão de volta em 10 s |
| A busca do topo perdia a mudança | Grava antes de sair, como os links |

A releitura insiste por até 10 s até o servidor mostrar o número pedido (o Next descarta a resposta de uma gravação quando a pessoa usa
voltar ou avançar). Releitura que não volta em 15 s deixa de segurar o checkout. Nada disso calcula preço no navegador nem muda o que o
checkout confere.

**Cuidado para quem mexer aqui (Next 15.5.25):** quando uma navegação interrompe a única ação pendente, o roteador não atualiza o fim da
fila, e uma ação enviada enquanto a navegação corre nunca é executada. Por isso a próxima gravação só sai quando a releitura termina, e ao
fechar a tela o que falta é enviado de uma vez (a fila do Next executa em ordem).

## Falhas de rede (depois da r296, 30/12) — impacto e volta (escrito antes do código)

| Ponto | O que acontece hoje | Como passa a ser |
|---|---|---|
| Gravação feita ao sair do carrinho se perde | ao voltar ao carrinho aparece o número antigo, sem aviso | se o que a loja mostra não é o que foi pedido e a gravação ficou sem resposta, a linha avisa, com a frase que já existe |
| Avançar sem internet ou com o servidor fora | o carrinho dá lugar à página de erro | a releitura só acontece quando o servidor responde; até lá, "Atualizando…", e tenta de novo sozinha |
| Resposta perdida com o servidor lento | o número antigo fica descoberto até a releitura começar | coberto com "Atualizando…" desde a conferência |

- O aviso não sai só por falta de resposta: quando há navegação no meio, o navegador pode descartar a resposta de uma gravação que valeu.
  Por isso a loja compara o que mostra com o que foi pedido.
- **Fica registrado, sem conserto:** se a gravação feita na saída ficar presa no caminho e uma mais nova chegar antes, a antiga grava por cima.
  O checkout e o pedido usam o número gravado, que é o mostrado neles; o carrinho pode ter mostrado o maior até a página ser relida. É raro e exige
  atraso de rede. Numerar as gravações exigiria mudar o banco.
- Nada muda em preço, estoque, limite ou pedido. Volta: reverter o PR; sem banco e sem configuração.

**Depois da r306 (escrito antes do código).** Com a rede lenta, a releitura passa de 15 s, a página recarrega e o aviso some junto, porque o que
se perdeu só está na memória. Passa a ser: antes de recarregar, o aviso que está na tela é guardado; o que ficou sem resposta na saída é guardado
como **o que foi pedido**, e comparado com o carrinho já recarregado (assim não há aviso de gravação que valeu). E não recarrega se a releitura
terminou enquanto se perguntava ao servidor. Nada muda em preço, estoque, limite ou pedido. Volta: reverter o PR.

## Aviso guardado (B1 da r308, 31/12) — impacto e volta (escrito antes do código)

O aviso "Não foi possível atualizar o carrinho" atravessa a recarga guardado no navegador. Ele podia voltar quando já não valia:
peça removida (a remoção valeu) e comprada de novo na mesma aba, ou aviso que a pessoa já tinha tirado da tela.

Passa a ser: na recarga, guarda só o aviso que está **na tela**; ao abrir o carrinho, apaga o que for de peça que não está nele (também
quando ele abre vazio); e o que fica guardado vale **10 minutos**, como o aviso de estoque. Nada muda em quantidade, preço, estoque,
pedido ou no servidor. Risco: um aviso que valia deixar de aparecer depois de 10 minutos; o número na tela é sempre o da loja.
Volta: reverter o commit (sem banco).

**Limite conhecido (O1 da r308).** Se a loja responde à pergunta "você está aí?" e a rede cai logo em seguida, a releitura falha, a
página recarrega sozinha e o aviso pode não aparecer. O número mostrado depois é o do banco.

## Testes (antes e depois)

- Regra da fila (unidade): junta cliques, uma por vez, recusa, sem resposta, várias linhas, remover.
- Navegador, computador e celular: 5 cliques = +5 com uma gravação e foco no botão; checkout logo em seguida mostra o número novo; recusa;
  servidor sem resposta; remover com pendência; duas linhas acima do estoque com um ajuste só.

## Volta

Reverter o PR. Sem banco e sem configuração.

## O que é só da Infinity

Nada: não há marca, texto de ramo nem configuração nova.

## Sem internet: só a frase de erro (item 8, visto na instalação de 31/12) — impacto e volta
**Antes:** depois de uma gravação sem resposta, o carrinho ficava coberto por "Atualizando…" até a loja responder; sem internet ela nunca
responde, então o aviso aparecia junto com a cobertura e os botões sumiam.

**Agora:** com o aviso à vista **e** o pedido de confirmação falhando por falta de rede, a cobertura sai: ficam o número confirmado, o
aviso e os botões. A loja continua sendo procurada (a cada 1 s, depois 5 s); quando responde, o carrinho é coberto só durante a
releitura e passa a mostrar o que ela gravou.

**Continua coberto (de propósito):** loja alcançável mas lenta (pergunta que estoura o prazo não conta como falta de rede; a gravação pode
estar no caminho) e tela guardada pelo navegador, sem aviso nenhum (número possivelmente velho).

**Falhas consideradas**
| Cenário | Resultado |
|---|---|
| Resposta perdida e a rede cai | mostra o número confirmado com o aviso; ao voltar, mostra o que a loja gravou |
| Clique repetido sem rede | um aviso só; cada tentativa falha sozinha, sem fila presa |
| Checkout sem rede | não fica preso: é a navegação comum do navegador sem internet; o checkout sempre lê o carrinho da loja |
| Loja fora do ar (servidor não aceita a conexão) | igual à falta de rede |
| Ajuste automático de estoque | continua esperando a releitura de verdade, não a tela descoberta |

**Risco aceito:** sem rede, o número na tela é o último confirmado e a loja pode já ter outro (resposta perdida). O aviso diz que a
atualização não foi possível e o checkout e a cobrança usam o carrinho da loja, nunca o número da tela.

**Limite conhecido:** sair do carrinho ainda sem rede e voltar pela memória do navegador pode mostrar o número antigo sem releitura (como já
acontecia antes ao sair depois do prazo de 15 s). É só a tela; o checkout lê o carrinho da loja.

**Impacto:** só a tela do carrinho; nenhuma gravação nova, preço, estoque, pedido, migration ou configuração.
**Volta:** reverter o commit deste item.
