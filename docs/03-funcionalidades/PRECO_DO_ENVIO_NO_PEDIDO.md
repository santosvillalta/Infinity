# Preço do envio no Melhor Envio, no pedido (R-237 P3)

Quadro na seção **Expedição** do pedido, acima de "Dados para a etiqueta do Melhor Envio" (`COPIAR_DADOS_ENVIO.md`). O dono aprovou o
desenho em 30/12/2026. **Só consulta:** nada é comprado, nada vai para o carrinho do Melhor Envio, nenhuma chave nova, nenhuma tabela nova.
Remetente e compra da etiqueta ficam para depois (a compra será com nota fiscal).

## Como funciona
- Aparece na **mesma condição** do quadro de dados: pedido pago, em preparação ou enviado; não é retirada; sem cancelamento em andamento
  nem pagamento sem estoque; quem vê tem `orders.status` (Administrador e Atendimento). A condição fica num lugar só
  (`modules/orders/shipment-prep.ts`) e **o servidor confere de novo** em cada consulta.
- Caixa já preenchida: peso = soma (peso do item × quantidade); altura = soma (caixas empilhadas); largura e comprimento = os maiores.
  Peso e medidas vêm de `offerPackage`, a mesma regra do frete. Item sem cadastro: campos vazios e aviso. Até 10 caixas.
- **Ver preços** chama o adaptador do Melhor Envio **direto** (`quoteDetailed`), nunca `quoteShipping`: este aplica frete grátis, cai na
  tabela própria quando o Melhor Envio falha e guarda o resultado, e aqui cada uma das três daria preço falso.
- Cada serviço mostra prazo, preço e quanto é para a loja; o escolhido no checkout vem marcado.
- **Sem parte da loja:** a linha compara com o frete que o cliente pagou ("a loja paga … a mais", "sobra …").
- **Com parte da loja** (frete grátis com teto, ou cupom de frete): o topo diz "A loja já ia pagar …" e a linha separa o previsto do que
  passa dele ("como previsto", "… além do previsto", "sobram … do previsto"). Cliente + loja = preço da etiqueta (r314).
- Caixa acima de 200 kg ou de 300 cm numa medida: a tela diz o limite e pede para dividir em mais caixas.
- Preço vazio ou que não é número na resposta descarta a opção (vale também para o checkout); preço "0" de verdade continua aceito,
  como antes.

## O que sai da loja e o que fica
Vão ao Melhor Envio só: CEP de origem, CEP de destino, peso, medidas e o valor dos itens como valor declarado. Nenhum nome, documento,
telefone ou rua. A resposta não é gravada nem vai para log. Nada é escrito no banco (a única exceção, que já existia: chave recusada gera o
alerta de operação).

## Falhas
| Caso | O que acontece |
|---|---|
| Fora do ar ou lento (6 s) | "O Melhor Envio não respondeu. Nada foi comprado. Tente de novo." |
| Chave ausente ou recusada | "O preço real não está disponível: o Melhor Envio não está conectado. Peça ao suporte técnico." |
| Nenhum serviço, ou a caixa/CEP não é aceito | "Nenhum serviço atende esta caixa neste CEP. Confira o peso e as medidas." |
| Serviço do cliente não veio | frase própria; os outros aparecem |
| Pedido mudou (cancelamento, retirada, entrega) com a tela aberta | a consulta é recusada no servidor, sem chamar o Melhor Envio |
| Clique repetido | o segundo clique é ignorado (o botão segue com o foco do teclado); no máximo 20 consultas a cada 10 minutos por pessoa |
| Acesso sem permissão | recusado no servidor |

## Riscos e volta
- O preço da compra pode ser diferente do da consulta: a tela diz isso.
- Caixa medida errada dá preço errado: a tela pede para medir a caixa fechada.
- Não mexe em dinheiro, pedido, estoque nem no checkout: `quote()` do adaptador devolve o mesmo de antes (com teste); a única diferença é
  que opção com preço vazio deixa de aparecer como R$ 0,00.
- **Volta:** reverter o PR. Não há migration nem dado gravado.

## Testes
`src/modules/shipping/__tests__/label-price.test.ts` (regras e adaptador com resposta falsa), `tests/db/r237-p3-label-price.test.ts`
(permissão, pedido bloqueado, o que é enviado, nada gravado, limite) e `tests/e2e/preco-do-envio.spec.ts` (tela). Nunca usam a chave real:
a transportadora é falsa. Para ver a tabela de preços numa prévia local: `scripts/e2e/fake-melhorenvio.cjs`.

Os testes foram escritos antes do código; por ser tela nova, a execução de "antes" só falharia por o módulo não existir e não foi guardada.
Provas: `docs/evidence/r237-p3/`.

## Para a revisão decidir
O Atendimento não vê a linha "custo real do envio", mas vê o valor no campo "Custo real (R$)" do formulário (já era assim; este PR não
mexeu). O dono liberou para o Atendimento o PREÇO e a diferença, não a margem nem o custo do produto.

## Outra loja
Sem marca no quadro. Só da Infinity: nada novo (o `User-Agent` do adaptador já tem o nome fixo; fica na fila da marca).
