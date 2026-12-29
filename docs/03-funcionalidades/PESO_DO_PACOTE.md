# Peso e medidas do pacote por opção de venda (R-216, 10/11/2026)

> **Atualização R-235 (29/12/2026):** o peso (da peça e do pacote) agora é editado **só na aba Frete e medidas**, em gramas; a aba Venda apenas mostra. Onde este texto diz "aba Venda" para editar o pacote, leia "aba Frete e medidas" — veja [`PESO_UM_LUGAR.md`](PESO_UM_LUGAR.md). A regra do frete (`offerPackage`) não mudou.

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono (10/11/2026): "o peso por unidade é tão baixo que não faz sentido eu cadastrar esse peso, deve ser bem menos de um grama".
Proposta aprovada pela Coordenação 8 no mesmo dia. PR empilhado sobre o #223 (setas de ordem).

## 1. O problema

- O frete monta o volume de cada opção de venda como **peso da unidade × tamanho do pacote**, com as **medidas da unidade** (sem escalar):
  `packagesForCart` e `quoteOfferShipping` (`shipping.service.ts`), o "Testar frete" do painel (`shipping-admin.service.ts`), a retirada
  expressa (`pickup-express/service.ts`: fatos da oferta, selo da página e fatos do carrinho) e o `g:shipping_weight` do feed do Google
  (`merchant-feed.ts`).
- O peso é um **inteiro em gramas** por unidade. Peça vendida em pacote de milhares (1.000 pixels = 90 g) pesa menos de 1 g por unidade: a aba
  *Frete e medidas* arredonda 0,00009 kg para 0 g e recusa com uma mensagem técnica ("weightGrams: Number must be greater than 0"); quem digita
  90 achando que é o pacote faz o frete contar 90 g × 1.000 = **90 kg**.
- As medidas do pacote (uma caixinha com 1.000 pixels) também não são as da unidade.

## 2. O que muda

1. **Migration aditiva** `20261110200000_offer_package`: quatro colunas novas, **nulas**, em `product_offers`: `package_weight_grams`,
   `package_height_mm`, `package_width_mm`, `package_length_mm`. CHECK `product_offers_package_all_or_none`: as quatro preenchidas (todas > 0)
   ou as quatro nulas. Peso de pacote com medida da unidade continuaria errado, por isso nunca uma parte só.
2. **Função única** `offerPackage(oferta)` (`src/modules/shipping/offer-package.ts`): com o pacote preenchido, usa peso e medidas do pacote;
   senão, a regra de sempre (peso da unidade × pacote, medidas da unidade); sem nenhum dos dois, `null`, e quem chama segue o caminho "sem peso
   e medidas" que já existia. Usada nos 7 lugares do §1. **R-209 (r224 ALTA-1), falha fechada:** se QUALQUER item do carrinho fica sem peso
   e medidas, `packagesForCart` devolve o carrinho inteiro sem volume — não há opção de frete, o pedido não fecha (ou sai "a combinar", se a
   loja ligou `checkout.allow_unquoted_shipping`) e o resumo diz qual produto falta. Antes, o item saía da conta e o checkout cobrava o frete
   só dos outros, sem aviso.
3. **"O produto tem peso e medidas?"** (`productHasShippingData`): sim quando o produto tem as medidas da unidade **ou** quando toda opção
   à venda tem o pacote. Usada no checklist de publicação, na prontidão (`readiness.ts`) e na lista "produtos sem medidas" da tela Frete.
4. **Painel, aba Venda:** seção "Peso e medidas do pacote (opcional)": para cada opção, peso do pacote em gramas e altura, largura e
   comprimento em cm ("o pacote inteiro, como vai na caixa"), e a linha "Hoje o frete usa: …" com o cálculo em uso (do pacote, ou unidade ×
   pacote, ou "sem peso"). Salvar com os quatro em branco volta à regra da unidade. Serviço `setOfferPackage` (`products.write`, opção do
   próprio produto, histórico `product.offer.package` com antes e depois, lido sob a trava da opção). Peso do pacote só com dígitos ("1.200"
   virava 1 g — r224 M-1) e a confirmação repete o pacote salvo ("Pacote salvo: 1,2 kg, 5 × 10 × 15 cm"). Peso acima de 30 kg fica em
   destaque na linha "Hoje o frete usa". Painel de impacto `offer.package`.
5. **Aba Frete e medidas:** peso por unidade que arredonda para 0 g é recusado com texto claro: "O peso por unidade ficou menor que 1 g…
   preencha o peso do pacote na aba Venda e deixe este campo em branco."
6. **Código do aplicativo:** não pede, no mesmo nível do peso e das medidas do produto (`product.edit_live`, R-134 a): muda só as próximas
   cotações de frete, que o checkout recalcula; não cobra nem estorna.

## 3. Impacto

- **Frete:** só as **próximas** cotações (página do produto, carrinho, checkout, retirada, "Testar frete"). Pedido já fechado guarda o frete
  cotado e não muda. Produto sem pacote preenchido: **exatamente** o cálculo de antes.
- **Google:** o `g:shipping_weight` da opção passa a ser o do pacote, quando preenchido.
- **Dinheiro:** o valor do frete muda (para menos, no caso do dono: 90 g em vez de 90 kg). Nenhuma cobrança, estorno ou preço de produto muda.
- **Dados:** colunas novas nulas; nenhum dado real alterado pelo PR. O dono preenche o pacote no painel depois do deploy.
- **Fica de fora (residual, R-216):** a planilha de produtos ainda não tem colunas de pacote e continua exigindo peso da unidade para produto
  na loja; o formulário de "Novo produto" continua pedindo peso inteiro por unidade (pode ficar em branco e o pacote ser preenchido depois).

## 4. Cenários de falha

| Cenário | Comportamento |
|---|---|
| Só parte do pacote preenchida | recusa no serviço ("os quatro ou nenhum") e no banco (CHECK) |
| Valor zero, negativo ou absurdo | recusa: peso de 1 g a 1.000 kg; medidas de 0,1 cm a 300 cm (os mesmos tetos do "Testar frete") |
| Clique duplo / reenvio | grava o mesmo valor de novo; sem efeito diferente (histórico registra as duas gravações) |
| Duas abas com valores diferentes | vale a última gravação; as duas ficam no histórico |
| Opção de outro produto no formulário | "Opção de venda não encontrado(a)"; nada muda |
| Pessoa sem `products.write` | recusa no serviço (a seção nem aparece) |
| Pacote preenchido e produto sem peso da unidade | cota pelo pacote; opção sem pacote nesse produto fica "sem peso e medidas" (R-209) |
| Carrinho misto: um item com peso e outro sem peso nenhum | sem frete para o carrinho inteiro: o pedido não fecha (ou sai "a combinar") e o resumo diz qual produto falta (R-209) |
| "1.200" digitado no peso do pacote (ponto de milhar) | recusado: "use só números inteiros em gramas, sem ponto nem vírgula (ex.: 1200)"; a confirmação repete o peso salvo (r224 M-1) |
| Cotação em andamento durante a gravação | usa o valor lido; o checkout recota ao fechar |
| Provedor de frete fora | inalterado: o fallback e o "sem opção, sem compra" de sempre |

## 5. Rollback

- **Do dado:** salvar o pacote com os quatro campos em branco (volta à regra da unidade); o histórico mostra o valor anterior.
- **Do código:** reverter o commit do PR (o código antigo ignora as colunas novas e usa a regra da unidade).
- **Do banco:** `docs/rollback/20261110200000_offer_package.down.sql` (tira o CHECK e as quatro colunas e o registro da migration). **Ordem:**
  primeiro o código, depois o banco. Ensaiado num banco `_test` descartável: `docs/evidence/peso-do-pacote/rollback.log`.

## 6. Testes

- `tests/db/peso-do-pacote.test.ts` (15): pacote de 1.000 pixels de 90 g cota 90 g (não 90 kg) no carrinho, na página do produto
  (`quoteOfferShipping`), no "Testar frete", nos fatos da retirada (`pickupFactsForOffer`, `pickupFactsForCart`) e no feed; produto sem pacote
  mantém a regra antiga; sem peso nenhum cai no "sem peso e medidas"; **carrinho misto** sem frete e sem pedido (ou "a combinar"); "1.200"
  recusado; serviço recusa parcial, outro produto e sem permissão; checklist aceita produto só com pacote. O selo da retirada na página
  (`pickupOfferBadge`, que exige a retirada ligada) usa a mesma função, conferido pela leitura. Antes/depois: `before.log`, `r224-before.log`
  e `after.log` em `docs/evidence/peso-do-pacote/`. O CHECK do banco é provado no `rollback.log` (no `before.log` as colunas não existiam).
- Unitário de `offerPackage` e da recusa do peso que arredonda para 0 g.
