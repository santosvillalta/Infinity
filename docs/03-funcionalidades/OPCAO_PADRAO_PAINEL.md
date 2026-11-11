# Ordem das opções de venda pelas setas do painel (10/11/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono (10/11/2026), ao cadastrar o Google Merchant Center: "como que eu faço o de 10 unidades aparecer como primeira opção"
(produto KIT-RCV-10, "Kit 10 receiving cards DH7508-S"). Primeiro foi feito um botão "Tornar padrão"; o dono preferiu **setas**: "uma seta,
onde eu defino qual fica em cima e qual fica em baixo". Este documento descreve a versão das setas.

## 1. O problema

- A página do produto abre na opção **padrão** à venda e com preço; sem ela, na primeira com preço pela ordem (`purchase-panel.tsx`,
  `start0`). O Google usa a **mesma** regra (`offerForGoogle` em `src/modules/seo/google-offer.ts`): o feed do Merchant Center e o JSON-LD
  da página mandam o preço, o `g:multipack` e o `g:id` (`<SKU>-<pacote>`) dessa opção.
- O painel não deixava mudar a ordem nem a opção que abre. No KIT-RCV-10 a padrão é uma opção antiga **desativada** ("Kit com 10",
  1 unidade) e o "Kit com 20" vem antes do "Kit com 10 unidades": a loja e o Google abrem no Kit com 20 (R$ 2.797,30).
- A ordem (`sortOrder`) nascia 0 em todas as opções: com empate, a ordem ficava a critério do banco.

## 2. O que muda

1. **Ordem única** `OFFER_ORDER` (`src/modules/products/offer-order.ts`): `sortOrder` e, no empate, `packQty` (menor primeiro). Usada pela
   página do produto (`PUBLIC_PRODUCT_SELECT`), pela aba Venda do painel (`adminProductInclude`), pelas setas e pelo aviso.
2. **Serviço** `moveOffer(user, productId, offerId, "up" | "down", swapWith)` (`products.service.ts`): permissão `products.write`; trava a
   linha do produto (`FOR UPDATE`) e relê as opções sob a trava; troca a opção com a vizinha que a tela mostrava (`swapWith`), renumera a
   ordem (0, 1, 2…) e deixa a marca de **padrão só na primeira opção À VENDA** da nova ordem (a antiga padrão desativada perde a marca).
   Assim a de cima é a que a página abre e a que vai ao Google, **sem mudar a regra** da loja e do Google (`offerForGoogle` intocada; a
   revisão do #202, ALTA-1, continua valendo: página e Google escolhem a mesma opção). Histórico: `product.offer.reordered` com a ordem e
   a padrão de antes e de depois.
3. **Painel** (Produto → aba Venda → "Opções de venda e preços"): coluna **Ordem** com os botões ↑ e ↓ em cada opção (desligados na ponta;
   nome acessível "Subir “X”" / "Descer “X”"; tamanho de toque no celular, nada depende de passar o mouse). A opção em que a página abre ganha
   o selo **"Aparece primeiro"**. Quando a página não abre na primeira opção à venda da lista (a de cima sem preço, ou produto cuja ordem
   ainda não foi escolhida aqui e tem outra marcada como padrão), um aviso diz onde abre e manda usar as setas. Painel de impacto
   `offer.order`. Sem código do aplicativo: não muda preço, cobrança, pedido nem estoque (mesma classe do "desativar opção").
4. **Desativar a opção em que a página abria** mostra um aviso: "a página do produto e o Google Shopping abriam nela e agora abrem em “X”"
   (ou que nenhuma opção à venda tem preço).
5. **Renovação**: a ação renova as páginas da loja (`revalidateStore`); o feed (`/feeds/google-merchant.xml`) já é dinâmico.

## 3. Impacto

- **Cliente:** a página do produto mostra as opções na ordem escolhida e abre na primeira à venda com preço. Carrinho, checkout e pedidos
  não mudam: o preço de cada opção é o mesmo e o servidor revalida tudo no carrinho.
- **Produtos que ninguém mexeu:** a regra de qual opção abre é a mesma de antes (a padrão à venda com preço). Muda só o desempate da ordem de
  exibição das opções com `sortOrder` igual, que antes era a critério do banco e agora é do menor pacote para o maior.
- **Google:** quando a primeira opção muda, o item passa a ter o preço, o pacote e o `g:id` da nova (ex.: `KIT-RCV-10-20` → `KIT-RCV-10-10`).
  O Merchant Center trata como item novo na próxima leitura (o antigo some), como já documentado em `GOOGLE_MERCHANT_FEED.md`.
- **Dinheiro, estoque, acesso:** nenhum. Sem migration, sem mudança de schema, sem dado real alterado por este PR. Quem põe o "Kit com 10
  unidades" em cima no KIT-RCV-10 é o dono, pelas setas, depois do deploy (a antiga "Kit com 10" desativada **não** deve ser reativada).

## 4. Cenários de falha

| Cenário | Comportamento |
|---|---|
| Clique duplo / reenvio do formulário | a troca já feita não volta (a opção já está acima/abaixo da vizinha): nada muda, sem histórico repetido |
| Duas abas com a mesma tela movendo opções diferentes | a trava do produto serializa; a 2ª acha a vizinha fora do lugar e recusa ("a ordem mudou em outra tela") |
| `offerId` ou `swapWith` de outro produto, ou inexistente | "Opção de venda não encontrado(a)"; nada muda |
| Pessoa sem `products.write` | recusa no serviço (as setas nem aparecem) |
| Opção desativada levada para cima | permitido (ela não aparece na loja); a marca de padrão vai para a 1ª à venda e a página abre nela |
| A de cima sem preço | a página abre na 1ª à venda com preço; o painel avisa |
| Banco fora do ar no meio | a transação inteira volta; ordem e marca nunca ficam pela metade |

## 5. Rollback

- **Do dado:** usar as setas de novo (o histórico do produto mostra a ordem anterior em `product.offer.reordered`).
- **Do código:** reverter o commit do PR. Sem migration nem dado novo: a ordem e a marca gravadas continuam válidas para o código antigo (ele
  respeita `is_default` e `sort_order`, as mesmas colunas de sempre).

## 6. Testes

- `tests/db/opcao-padrao.test.ts` (8): o caso do dono (a loja abre no Kit com 20 → subir o Kit com 10 unidades → abre nele, histórico),
  clique duplo, ordem mudada em outra tela, outro produto/inexistente, sem permissão, desativada em cima, concorrência de duas abas e onde a
  loja abre ao desativar. Falham no código anterior (`docs/evidence/opcao-padrao/before.log`) e passam agora (`after.log`).
- `config/__tests__/admin-action-impact.test.ts`, `admin-step-up.test.ts` e `impact-panel-recolhe.test.ts` cobrem a chave `offer.order`.
- `tests/e2e/opcao-padrao.spec.ts`: descer o "100 unidades" do pixel P3.9 faz a página abrir no de 500; volta à ordem do seed.
