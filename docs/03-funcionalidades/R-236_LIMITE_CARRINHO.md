# R-236 — limite de alterações seguidas no carrinho (e R-238 parte 1)

Escrito antes do código (a medição da tela foi acrescentada depois). Sem migration, sem dependência nova, sem mudança de preço, estoque ou regra de compra.

## O que muda
- **Limite:** adicionar ao carrinho e mudar a quantidade passam a ter um teto de gravações em sequência, por carrinho e
  por IP confiável. Sem IP confiável, vale só o do carrinho. Os valores ficam em `config/checkout.ts`.
- **"Comprar agora" conta à parte** (somado depois da revisão, no PR do R-232): tem os mesmos tetos, em contador próprio. Cliques no + e
  alterações de outra pessoa no mesmo IP não recusam o botão. Ele continua com teto, inclusive por IP, porque também grava: só o uso
  repetido do próprio botão o recusa, com a mesma frase.
- **Onde é conferido:** na server action (`carrinho/actions.ts`), antes de qualquer transação. Nada é gravado numa recusa.
- **Texto da recusa** (aprovado pelo dono): "Muitas alterações seguidas no carrinho. Aguarde um instante e tente de novo."
- **R-238 parte 1** (texto aprovado pelo dono): mudar a quantidade de um item que já saiu do carrinho passa a dizer "Este produto não está
  mais no seu carrinho. Atualize a página para ver os itens atuais." no lugar de "Item do carrinho não encontrado(a)". Se o item continua
  no carrinho e o produto é que foi excluído no meio, a frase é a de produto indisponível, que a loja já usa.

## O que não muda
Ler o carrinho, remover item, aplicar e retirar cupom (o cupom já tem o limite dele) e a criação do pedido.

## Impacto
| Caso | Resultado |
|---|---|
| Uso normal (poucas alterações) | nada muda |
| Muitas alterações seguidas no mesmo carrinho | recusa com o texto; volta sozinho em instantes |
| Várias pessoas atrás do mesmo IP (empresa, operadora) | o teto por IP é bem mais folgado que o do carrinho |
| Sem IP confiável (configuração ausente ou cabeçalho faltando) | vale só o do carrinho: um balde comum trancaria todos |
| Trocar de cookie a cada pedido | o teto por IP segura; valor fora do formato da loja divide um balde só |
| Ajuste automático de estoque na tela do carrinho | conta como gravação |
| Reinício do app | os contadores zeram (memória de uma instância, como o do cupom) |

Não protege sozinho contra quem troca de carrinho e de IP ao mesmo tempo.

## O que a tela manda (medido no navegador, loja de teste)
| Gesto | Gravações |
|---|---|
| Um clique em + ou − no carrinho | 1 (o botão trava até a resposta) |
| Digitar a quantidade e dar Enter, ou sair do campo | 1 |
| Segurar Enter no botão + | 1 (o foco sai do botão quando ele trava) |
| Muitos cliques sem esperar a resposta | 1 ou 2 |
| + e − na página do produto | 0 (só consulta o preço) |

Onde a recusa aparece: embaixo do item, no carrinho; e embaixo dos botões, na página do produto.

## Volta
Reverter o PR. Nada é gravado no banco.
