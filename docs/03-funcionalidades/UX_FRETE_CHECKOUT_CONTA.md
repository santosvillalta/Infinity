# Rolagem do frete, checkout no topo e largura da conta no celular (Arq 45, 06/12/2026)

> [Índice da documentação](../README.md) › Funcionalidades

> Três pedidos do dono (06/12/2026), todos de **comportamento de tela** na área de checkout e na conta. Escrito **antes do código** (CLAUDE.md:
> checkout exige análise de impacto e rollback no repositório antes de implementar). **Não toca** cálculo de frete, preço, pedido, pagamento,
> estoque, banco, migration, Server Actions nem regra de negócio. Sem risco novo (R-xx). Aguarda CI, revisão independente e o "sim" do dono.

## 1. Os três pedidos

1. **Frete.** "Quando a pessoa apertar no botão de calcular frete, já direcionar para as opções de frete. E, caso falte o cliente passar, por exemplo, o número, que role novamente para cima a página e já direcione o cliente para a informação que está faltando."
2. **Checkout no topo.** "Quando a pessoa clica em comprar eu quero que a pessoa seja redirecionada para o topo da página ali do finalizar pedido. Desse jeito fica meio confuso o que a pessoa tem que fazer e em que página ela foi redirecionada." (captura do iPhone: o `/checkout` abria rolado; título "Finalizar pedido" e etapas escondidos.)
3. **Conta no iPhone.** `/minha-conta` "totalmente desproporcional": a página fica mais larga que a tela (cabeçalho e faixa "Precisa hoje?" ocupando ~75% da largura, cartões passando da borda direita, nome do último pedido inteiro, sem cortar com "…").

## 2. Onde estão os botões de frete (levantamento)

| Tela | Botão | Hoje |
|---|---|---|
| Página do produto | "Calcular" (em "Frete e prazo", `ShippingEstimator`, `purchase-panel.tsx`) | mostra o resultado/erro abaixo do campo, mas **não leva a pessoa até ele** |
| Checkout, etapa Entrega | "Calcular frete" (`checkout-flow.tsx`) e o cálculo automático ao completar o CEP | resultado aparece na seção "Forma de entrega", mais abaixo; erro de CEP só vira mensagem **embaixo**; "Continuar" com campo faltando só dá foco (sem rolar com margem) |
| Carrinho | **não há botão de calcular frete** (o resumo diz que o frete é calculado no checkout) | nada a mudar |

## 3. O que muda

*(preenchido junto com o código)*
