# Opção padrão escolhida no painel (10/11/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono (10/11/2026), ao cadastrar o Google Merchant Center: "como que eu faço o de 10 unidades aparecer como primeira opção"
(produto KIT-RCV-10, "Kit 10 receiving cards DH7508-S").

## 1. O problema

- A página do produto abre na opção **padrão** à venda e com preço; sem ela, na primeira com preço pela ordem (`sortOrder`)
  (`purchase-panel.tsx`, `start0`). O Google usa a **mesma** regra (`offerForGoogle` em `src/modules/seo/google-offer.ts`): o feed do
  Merchant Center e o JSON-LD da página mandam o preço, o `g:multipack` e o `g:id` (`<SKU>-<pacote>`) dessa opção.
- O painel mostrava a palavra "padrão", mas **não deixava escolher**. No KIT-RCV-10 o padrão é uma opção antiga **desativada** ("Kit com 10",
  1 unidade); por isso a loja e o Google caem no "Kit com 20" (R$ 2.797,30) em vez do "Kit com 10 unidades" (R$ 1.487,90).
- O serviço já sabia trocar o padrão (`updateOfferTx` com `isDefault: true` desmarca os outros), só faltava a ação no painel.

## 2. O que muda

1. **Serviço** `setDefaultOffer(user, productId, offerId)` (`products.service.ts`): permissão `products.write`; trava a linha do produto
   (`FOR UPDATE`) e relê as opções sob a trava; recusa opção de **outro produto** (anti-IDOR: "não encontrada") e opção **desativada**
   ("reative antes"); clique duplo não grava de novo (a opção já é a única padrão = nada muda, sem histórico repetido). A troca usa o
   `updateOfferTx` existente (uma regra só: desmarca as outras e marca esta) e o histórico (`product.offer.updated`) guarda qual era o
   padrão anterior (`before.previousDefault`), para voltar atrás.
2. **Painel** (Produto → aba Venda → "Opções de venda e preços"): botão **"Tornar padrão"** em cada opção **à venda** que não é a padrão;
   a padrão ganha o selo **"Padrão: a loja abre nesta"**; padrão desativada aparece como "Padrão desativada: a loja não usa". Quando não
   há padrão à venda com preço, um aviso diz em qual opção a loja e o Google abrem hoje e como escolher. Funciona no toque (nada depende
   de passar o mouse) e o painel de impacto `offer.default` explica o efeito antes do clique. Sem código do aplicativo: não muda preço,
   cobrança, pedido nem estoque (mesma classe do "desativar opção", que também não pede).
3. **Desativar a opção padrão** mostra um aviso: "Esta era a opção padrão. Agora a página do produto e o Google Shopping abrem em “X”…"
   (ou que nenhuma opção à venda tem preço), para o dono escolher a nova padrão.
4. **Renovação**: a ação renova as páginas da loja (`revalidateStore`); o feed (`/feeds/google-merchant.xml`) já é dinâmico e reflete na
   próxima leitura do Google.

## 3. Impacto

- **Cliente:** a página do produto abre na opção escolhida, com o preço dela. O carrinho, o checkout e os pedidos não mudam: o preço de
  cada opção continua o mesmo e o servidor revalida tudo no carrinho.
- **Google:** o item do produto passa a ter o preço, o pacote e o `g:id` da opção nova (ex.: `KIT-RCV-10-20` → `KIT-RCV-10-10`). O
  Merchant Center trata como item novo na próxima leitura do feed (o antigo some); é o comportamento já documentado em
  `GOOGLE_MERCHANT_FEED.md` ("quando o dono mudar o pacote padrão").
- **Dinheiro, estoque, acesso:** nenhum. Sem migration, sem mudança de schema, sem dado real alterado por este PR (quem marca o padrão
  do KIT-RCV-10 em produção é o dono, pelo botão, depois do deploy).

## 4. Cenários de falha

| Cenário | Comportamento |
|---|---|
| Clique duplo / reenvio | 2º clique acha a opção já padrão: não grava nem repete o histórico; mensagem de sucesso igual |
| Duas abas escolhendo padrões diferentes | a trava do produto serializa; termina com **uma** padrão (a do último clique) |
| Outra aba desativa a opção enquanto o dono clica | a opção é relida sob a trava: desativada → recusa com mensagem |
| `offerId` de outro produto no formulário | "Opção de venda não encontrado(a)"; nada muda |
| Pessoa sem `products.write` | recusa no serviço (o botão nem aparece) |
| Dado antigo com duas padrões | "Tornar padrão" deixa só uma |
| Banco fora do ar no meio | transação inteira volta; nenhuma opção fica sem a marca antiga por metade |

## 5. Rollback

- **Do dado:** tornar padrão a opção anterior (o histórico do produto mostra qual era em `previousDefault`).
- **Do código:** reverter o commit do PR. Sem migration nem dado novo: o padrão escolhido continua no banco e a loja continua respeitando
  (é a mesma coluna `is_default` de sempre).

## 6. Testes

- `tests/db/opcao-padrao.test.ts`: troca o padrão (e o histórico guarda o anterior), clique duplo, desativada, outro produto, sem
  permissão, duas padrões antigas, concorrência de dois cliques diferentes, e o aviso de desativar a padrão.
- `config/__tests__/admin-action-impact.test.ts` e `admin-step-up.test.ts` cobrem a chave nova `offer.default`.
- `tests/e2e/opcao-padrao.spec.ts`: o administrador torna padrão o pacote de 1.000 do pixel P3.9 e a loja abre nele; volta ao de 100.
