# Frete grátis só na entrega mais barata (extensão do R-190)

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **Frete grátis só na entrega mais barata**

Escrito **antes** do código (mexe no valor do frete cobrado, portanto em dinheiro). Base: `main` `1030159e`. Autor: Arquiteto 43.
Pedido e desenho aprovado pelo dono em 31/12/2026 ("sim"). Continua o [R-190](R-190_FRETE_GRATIS_ATE_TETO.md), que segue valendo por inteiro.
Revisão independente obrigatória, **com a revisão financeira** (`.agents/skills/infinity-financial-review/SKILL.md`).

## 1. O problema e a decisão do dono
Hoje (R-190) **cada** opção cotada perde até o teto (R$ 30,00) quando o carrinho chega ao valor de "frete grátis a partir de" (R$ 150,00).
Por isso várias transportadoras saem grátis e a loja paga até R$ 30,00 em cada uma, inclusive nas mais rápidas e mais caras.
Decisão: dá para a loja ajudar **só na entrega mais barata**; nas outras, o cliente paga a diferença. A escolha fica no painel e a loja
volta ao jeito de hoje a qualquer hora.

## 2. A regra (uma conta só, em `applyFreeShipping`)
Com a escolha **"Pela entrega mais barata"** e carrinho a partir do valor:
- **ajuda** = o menor entre (preço da opção **cotada** mais barata, com preço > 0) e (o teto);
- a **mesma ajuda** sai de **todas** as opções cotadas: cliente paga `preço cotado − ajuda`; a loja paga a ajuda;
- a opção mais barata fica grátis quando custa até o teto; se custa mais, também paga a diferença (igual a hoje);
- a soma **ajuda + cliente = preço cotado**, sempre; a loja **nunca** paga mais do que paga hoje (a ajuda de cada opção é ≤ a de hoje).

Com a escolha **"Em todas as entregas"** vale exatamente o R-190 de hoje (cada opção perde até o teto).

| Caso (cotações em R$) | Pela mais barata (teto 30,00) | Em todas (hoje) |
|---|---|---|
| 16,90 / 21,40 / 28,70 / 44,90 | grátis / 4,50 / 11,80 / 28,00 — a loja paga 16,90 em todas | grátis / grátis / grátis / 14,90 |
| 38,00 / 52,00 (a mais barata passa do teto) | 8,00 / 22,00 | 8,00 / 22,00 |
| Empate na mais barata (20,00 / 20,00 / 35,00) | as duas grátis; a terceira 15,00 | grátis / grátis / 5,00 |
| Uma opção só | igual a hoje | igual a hoje |
| Mais barata muito lenta | continua sendo a grátis; quem tem pressa paga a diferença | — |
| Retirada e retirada expressa | já são grátis e **não** contam como "a mais barata" | iguais |
| "A combinar" (sem cotação) e cotação de R$ 0,00 | não contam e não mudam | iguais |
| Carrinho abaixo do valor, sem "a partir de" ou teto 0 | igual a hoje | igual a hoje |

## 3. Onde fica a escolha (sem migration)
- Configuração nova `shipping.free_shipping_mode` (grupo `shipping`), valores `"cheapest"` ("Pela entrega mais barata") e `"all"`
  ("Em todas as entregas"). **Linha ausente = `"all"`: instalar o código não muda nada até o dono escolher no painel.**
- Valor gravado fora do formato (texto qualquer, vazio, número, nulo) → vale **`"cheapest"`**, a regra em que a loja paga menos, e sai um
  log `shipping.free_shipping_mode.invalid`. (Em dinheiro, na dúvida, a loja paga menos — o mesmo princípio do teto, B-2 da r208.)
- Painel `/admin/frete` › "Frete grátis": o campo novo "Onde a loja ajuda" entra no **mesmo** formulário, com o **mesmo** código de
  confirmação (`shipping.free_above`) e o **mesmo** histórico (`setting.updated` + `shipping.free_shipping`, numa transação só).
  Formulário aberto antes da atualização (sem o campo) **não toca** na escolha gravada.
- Textos do painel como no desenho aprovado; o "Hoje:" e as ajudas dos campos passam a dizer a verdade nas duas escolhas.

## 4. Quem usa a regra (conferido no código)
Tudo passa por `quoteShipping` → `applyFreeShipping`, então a conta é uma só:
| Onde | Como fica |
|---|---|
| Página do produto (CEP) | `quoteOfferShipping` → mesma conta. A linha "A loja paga até R$ 30,00 do frete…" (`publicFreeShippingPolicy`) segue verdadeira nas duas escolhas (a ajuda nunca passa do teto) |
| Revisão da finalização e pedido | `getCheckoutSummary`, `getCheckoutReview` e `placeOrder` usam `resolveSelectedOption` → mesma conta; `compareWithExpected` já recusa se o frete mudou |
| Carrinho por link | entra na mesma finalização |
| "Testar frete" do painel | `testShippingQuote` → `quoteShipping`; o texto "Grátis (a loja paga …)" e "cotado …; a loja paga …" já mostra a ajuda de cada opção |
| Pedido | grava `shipping_cents` (o que o cliente paga) e `shippingSelected.storeSubsidyCents` / `fullPriceCents` (a ajuda e o cotado) — o mesmo valor da tela |
| Cupom de frete grátis (R-148) | continua zerando a entrega escolhida, qualquer que seja; opção já grátis → o cupom não é gasto (`already_free`) |
| Desconto de parceiro × cupom de frete | compara o frete que sobra depois da ajuda (já é assim hoje) |
| Relatórios de lucro | leem o custo real da remessa, não a regra: não mudam |
| Feed de produtos, JSON-LD, Google | não leem a regra: não mudam |

## 5. Dinheiro: o que é gravado e cobrado
Nada novo: `orders.shipping_cents` = o frete que o cliente paga; `shippingSelected.storeSubsidyCents` = quanto a loja ajudou;
`fullPriceCents` = o cotado. Estorno e arrependimento devolvem o frete **pago** (`shipping_cents`); a ajuda da loja nunca vira dinheiro do
cliente. Pedido já feito guarda o frete dele e **não muda** com a troca da escolha.

## 6. Cenários de falha (CLAUDE.md, item 2)
| Cenário | Comportamento |
|---|---|
| O dono troca a escolha (ou o teto) entre a revisão e o "Finalizar" | o pedido recota; frete diferente do revisado → `CheckoutChangedError("shipping")`, nada gravado, o cliente recalcula |
| A opção mais barata some entre a tela e o pagamento (transportadora fora) | a ajuda passa a ser o preço da próxima, nunca acima do teto; o frete das outras muda → a trava avisa o cliente em vez de cobrar diferente |
| A mais barata não responde na cotação | a ajuda é o preço da mais barata que respondeu, nunca acima do teto |
| Clique duplo / retry / resposta perdida | idempotência do pedido inalterada (mesma chave → mesmo pedido, frete não é recobrado) |
| Provedor externo fora | cai na tabela, como hoje; a regra vale igual sobre a tabela |
| Nenhuma cotação | "a combinar" ou bloqueio, como hoje — **nunca** grátis |
| Configuração com valor estranho | `"cheapest"` + log (a loja paga menos); só a linha **ausente** vale `"all"` |
| Teto 0 ou sem "a partir de" | nenhuma ajuda, em qualquer escolha |
| Navegador manda preço ou a escolha | ignorado: só o id da opção vem do navegador; a escolha é lida no servidor |
| Acesso de outra pessoa | painel exige `settings.write` + código de confirmação, com auditoria; valor fora das duas opções é recusado |
| Duas pessoas salvam ao mesmo tempo | a última gravação vale; cada uma fica no histórico |

## 7. Impacto
- **Instalar não muda nada** (sem escolha gravada vale "Em todas"). A mudança só acontece quando o dono salva "Pela entrega mais barata".
- Depois de escolher: quem hoje leva uma entrega rápida de graça passa a pagar a diferença (risco comercial). A loja paga **menos ou igual**
  em todos os casos.
- Sem migration; +1 leitura pequena de configuração por cotação, junto com as duas que já existem, fora do cache.

## 8. Volta
1. **Na hora, pelo painel:** `/admin/frete` › "Frete grátis" › "Em todas as entregas" › Salvar (volta ao R-190 de hoje, sem código).
2. Ou reverter o PR. Sem migration. A configuração `shipping.free_shipping_mode`, se criada, fica sem uso e pode ser apagada.
Pedidos já feitos não mudam (o valor está gravado).

## 9. Testes
- `src/modules/shipping/__tests__/free-shipping.test.ts` (pura, os antigos do R-190 **sem mudança**) e
  `src/modules/shipping/__tests__/free-shipping-cheapest.test.ts` (nova): a tabela inteira de casos nas duas escolhas; ajuda + cliente = cotado;
  a loja nunca paga mais que "Em todas"; retirada, "a combinar" e R$ 0,00 fora da conta; empate; uma opção só; escolha ausente e estranha.
- `tests/db/frete-gratis-mais-barata.test.ts` (banco `_test`, escrito **antes** do código): cotação, revisão e pedido na mesma conta;
  `shipping_cents`, total e ajuda gravados; a mais barata some entre a tela e o pagamento → recusa "frete mudou"; troca da escolha no painel
  com cliente na finalização → recusa; instalar sem escolha = igual a hoje; painel grava com auditoria e código; cupom de frete grátis.
- Provas em `docs/evidence/frete-gratis-mais-barata/`.

## 10. O que deste trabalho é só da Infinity
Nada novo depende de marca, ramo ou texto fixo: a escolha e o teto vivem em configuração editável no painel; os textos do cliente já existiam.
