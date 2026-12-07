# R-210 / R-211 / R-212 — "Comprar agora" na página do produto e 2 ajustes do cabeçalho

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **R-210 Comprar agora**

Escrito **antes** do código (mexe no caminho carrinho → checkout, portanto em pedido, estoque e dinheiro). Base: `main` `0ae90d44`.
Autor: Arquiteto 28 (Opus). Números R-210 a R-212 reservados pela coordenação (Coordenação 8, 06/11/2026). É o **PR C** da página do
produto (PR A #210 e PR B #212 já no ar). Capturas para o "sim" do dono: `coordenacao/portfolio/2026-11-06-comprar-agora/` (fora do
repositório).

## 1. O que o dono aprovou
- 01/11/2026, "tudo recomendado" às 6 perguntas do desenho da página do produto (`coordenacao/capturas-arq23/LEIA-ME.md`), pergunta 2:
  *"Pode ter um botão **Comprar agora** (põe no carrinho e já leva ao pagamento) acima do Adicionar ao carrinho?"* → **sim, por último,
  PR separado, com revisão Fable**. O protótipo aprovado mostra, na caixa de compra: quantidade → **Comprar agora** (botão cheio) →
  **Adicionar ao carrinho** (botão de contorno).
- 01/11/2026 (deploy `a33f3083`, observações visuais): o topo da caixa de compra fixa fica sob o cabeçalho em 1440 (o rótulo "Preço"
  some) e o cabeçalho translúcido deixa ver o texto da página ao rolar.

## 2. Decisão: "Comprar agora" põe no carrinho e leva ao checkout (não é uma compra separada)

| | A) põe no carrinho e leva ao checkout (**escolhida**) | B) compra só deste item (checkout separado) |
|---|---|---|
| Quem usa no Brasil | Magalu, Americanas, Casas Bahia ("Comprar" → sacola); Shopee (carrinho com só o item marcado) | Mercado Livre, Amazon |
| Código de dinheiro novo | **nenhum**: o checkout, a reserva, o frete (R-190), a retirada, o limite de visitante (R-180) e o pedido continuam lendo o carrinho como hoje | um 2º carrinho por cookie, escolha do carrinho em cada ação do checkout, junção ao entrar na conta, "voltar ao carrinho", limpeza só dele no pedido — um caminho paralelo de pedido e reserva |
| O que já está no carrinho | fica; entra no mesmo pedido, **com aviso** no checkout | fica guardado para depois |
| Aprovado pelo dono | sim (texto da pergunta 2: "põe no carrinho e já leva ao pagamento") | não perguntado |

A opção A é a mais segura (zero regra nova de preço, estoque, reserva ou frete; o serviço existente decide tudo) e é a que o dono aprovou.
O risco dela é o cliente pagar junto um item esquecido no carrinho: tratado no §3.3 (aviso no checkout) e registrado como **R-210**.

## 3. Comportamento

### 3.1 Quantidade: a linha fica com EXATAMENTE a quantidade escolhida (não soma)
"Adicionar ao carrinho" **soma** à linha que já existe (item 15 da Etapa 11). "Comprar agora" **define** a quantidade da linha daquela
oferta (pack) como a escolhida na tela:
- **idempotente**: clique duplo, resposta perdida e novo clique, voltar e clicar de novo — o carrinho termina igual (somar transformaria
  1 em 2, 3…: o cliente pagaria o dobro sem perceber — **R-211**);
- o valor cobrado por este item é o que o cliente viu na tela (quantidade × preço que o servidor recalcula);
- as **outras** linhas do carrinho não mudam; se a mesma oferta já estava no carrinho com outra quantidade, ela passa a ser a escolhida
  agora (o cliente vê no checkout).

### 3.2 Validação: a mesma do "Adicionar ao carrinho"
Nada novo: `cart.service.ts` ganha `setItemForBuyNow`, que passa pela **mesma** função interna de `addItem` (mesma trava `FOR UPDATE` do
carrinho, mesmo limite de linhas `maxItemsPerCart`, mesmo `assertAddable`: produto publicado, oferta ativa, mínimo, passo, preço do site,
teto da linha RG-5 e o **teto do checkout** `getSellableStock` — kit pelas peças e encomenda, R-188). A única diferença é a conta da
quantidade final (`escolhida` em vez de `atual + escolhida`). Preço, desconto, cupom e frete continuam recalculados a cada leitura
(`getCart`, checkout, `placeOrder`). O carrinho continua **sem reserva**; a reserva nasce em `placeOrder`, como hoje.

### 3.3 Checkout com outros itens: aviso
A ação leva a `/checkout?via=comprar-agora`. Com mais de um item no carrinho, o checkout mostra no topo: *"Este pedido também inclui os
outros itens que já estavam no seu carrinho. Para comprar só este produto, volte ao carrinho e remova os outros."* (só texto; o parâmetro
não traz dado pessoal nem decide nada). Com um item só, nada aparece.

**Mesma opção já no carrinho com outra quantidade (M-1 da revisão r218):** a ação sabe a quantidade anterior; quando ela era maior que
zero e diferente da escolhida, o destino leva também `&item=<oferta>&antes=<N>` e o checkout avisa: *"Você já tinha 10 pacotes de X no
carrinho; agora são 1 pacote, a quantidade que você escolheu. Se quiser outra quantidade, ajuste no carrinho antes de pagar."* A
quantidade ATUAL do texto vem do carrinho (servidor); da URL vem só a anterior, validada (UUID de uma opção que está no carrinho, inteiro
de 1 ao teto da linha, diferente da atual) — qualquer parâmetro estranho apenas não mostra o aviso (`buyNowQuantityNotice`, unitário).

### 3.4 Tela
- Caixa de compra (desktop, tablet e celular): quantidade → **Comprar agora** (principal) → **Adicionar ao carrinho** (contorno), no mesmo
  formulário (o pack e a quantidade são os mesmos). Enquanto qualquer um dos dois envia, os **dois** ficam desativados.
- Erro (esgotou, quantidade acima do estoque, preço indisponível): a mesma mensagem de hoje, no mesmo lugar (`role="alert"`), e o cliente
  **não** sai da página.
- Só aparece onde "Adicionar ao carrinho" aparece hoje (`canBuy`): item esgotado, sob consulta, sem preço e página de exemplo continuam
  sem compra. Nada depende de hover.
- Barra fixa do celular: inalterada ("Comprar" rola até a caixa de compra; depois de passar dela, "Adicionar").

## 4. Cenários de falha

| Cenário | Resultado esperado | Teste |
|---|---|---|
| Clique duplo / dois envios iguais | uma linha com a quantidade escolhida (não o dobro) | `tests/db/buy-now.test.ts` (sequencial e concorrente) |
| Resposta perdida, cliente clica de novo | mesmo carrinho; vai ao checkout | idem (idempotência) |
| Duas abas, quantidades diferentes | as duas passam pela trava do carrinho; vale a última; o checkout mostra a final e o pedido compara com a revisão (`compareWithExpected`) | idem (concorrente) |
| Esgotou entre a página e o clique | recusa com a mensagem de estoque; nada gravado; fica na página | db + E2E |
| Quantidade acima do estoque (inclui a linha que já existia) | recusa; carrinho intacto | db |
| Sob encomenda (`allowBackorder`) | aceita; checkout com o prazo de despacho de hoje | db |
| Kit com peças (R-188), peça sem estoque | recusa pela regra da peça (mesma do checkout) | db |
| Pacote (pack) | quantidade em pacotes, total físico = pacotes × pack | db + E2E |
| Produto despublicado / oferta inativa / sem preço | recusa (mesmas mensagens do carrinho) | db |
| Carrinho cheio (`maxItemsPerCart`) | recusa linha nova; a mesma oferta já no carrinho continua aceita | db |
| Outro item do carrinho com problema | o checkout mostra "Revise seu carrinho" (comportamento de hoje) | existente |
| Visitante (sem conta) | carrinho do cookie; checkout de visitante (limite de reserva R-180 igual) | E2E |
| Cliente com conta | o mesmo carrinho do cookie; checkout já preenchido | E2E |
| Acesso de outra pessoa | o carrinho vem só do cookie `httpOnly`; o formulário manda só oferta e quantidade (oferta validada como UUID e existente) | db (sem token do cliente) |
| Preço mudou entre a página e o checkout | recalculado no checkout; a revisão e o pedido comparam (`CheckoutChangedError`) | existente |
| Provedor fora (pagamento/frete) | não há chamada externa nesta etapa | — |
| Sem JavaScript | o formulário com Server Action envia; o servidor redireciona ao checkout | — (Next) |

## 5. Ajustes do cabeçalho (R-212)

> **Atualização (Arq 46, 07/12/2026):** a regra "só quando nem o essencial cabe, alinha o fim da compra ao pé da tela" (top negativo) cortava o topo/título da caixa. Agora, quando o essencial não cabe, a caixa inteira rola normal e, assim que os botões dela deixam de aparecer inteiros por cima, aparece a versão compacta (nome, preço, escolha e os 2 botões) sob o cabeçalho; o topo nunca fica acima do cabeçalho. Ver [`CAIXA_FIXA_PRODUTO.md`](CAIXA_FIXA_PRODUTO.md).
1. **Topo da caixa fixa sob o cabeçalho (1440):** a caixa (PR B) colava pelo FIM da caixa inteira quando era mais alta que a tela, e o
   topo (rótulo "Preço") ficava atrás do cabeçalho. Agora a regra olha só o **trecho essencial** — do topo da caixa até os botões de compra,
   ou até a mensagem de erro quando há uma (marcador `data-caixa-essencial`): se ele cabe abaixo do cabeçalho, a caixa gruda **logo abaixo
   do cabeçalho** (título, preço, packs e botões à vista); o resto (estoque, dúvida, frete por CEP, devolução) fica abaixo e aparece quando
   a seção termina. Para caber em 1440×900 com 3 packs, a quantidade virou uma linha só (rótulo à esquerda, seletor à direita, como no
   protótipo aprovado; quebra em duas linhas na coluna estreita do tablet). Só se nem o essencial couber (tela baixa com muitos packs, ex. tablet deitado 1024×768) ela alinha o **fim da compra** ao pé
   da tela — os botões nunca somem; parte do título pode passar sob o cabeçalho (agora opaco), menos do que antes. Primeira tentativa
   descartada nas capturas: a caixa com altura máxima e rolagem por dentro escondia os botões no tablet. Teclado (r212 M-2 e r218 M-2):
   foco num item atrás do cabeçalho → a caixa cola pelo topo; foco num item abaixo da tela (frete por CEP, dúvida, devolução) → a caixa
   cola pelo FIM da caixa inteira até o foco voltar para cima ou sair dela (E2E com Tab até o CEP). Celular: inalterado (a caixa não gruda).
   **Limitação para o "sim" do dono (B-2 da r218):** com o mouse, numa descrição longa, a parte de baixo da caixa ("Frete e prazo para o
   seu CEP", "Tire sua dúvida", devolução) só aparece quando a descrição termina — em troca, preço e botões ficam sempre à vista.
2. **Cabeçalho translúcido:** o fundo do cabeçalho (loja e checkout) passa a ser **opaco** (`bg-st-surface`, sem desfoque), então o
   texto da página não aparece por trás ao rolar.
3. **Texto do "Pagar com Mercado Pago"** (`checkout-pro-box.tsx`): conferido com a configuração real — `excludedPaymentTypes: ["ticket"]`
   e `acceptedCharges` = crédito, débito, saldo do Mercado Pago e Pix (CP-07, decisão do dono "A" de 26/10/2026, que **substituiu** a de
   "só Pix e crédito" da mesma data; `coordenacao/lista-aprovacoes.md`). O texto já diz exatamente isso, "conforme disponível", e não
   promete boleto. **Sem mudança.** (A linha 14 de `coordenacao/PENDENCIAS_POS_LANCAMENTO.md` ainda cita "só Pix e crédito": está
   desatualizada — avisado à coordenação.)

## 6. Impacto
- Arquivos: `cart.service.ts` (função nova, `addItem` reorganizado sem mudar o resultado), `carrinho/actions.ts` (ação nova),
  `buy-now.ts` (destino e avisos, funções puras), `purchase-panel.tsx` (botão), `checkout/page.tsx` (avisos), `sticky-box.tsx`,
  `site-header.tsx` (classes).
- **Sem migration, sem dado novo, sem configuração.** O checkout, `placeOrder`, reserva, frete, pagamento e webhook **não mudam**.
- O cálculo de preço das listas/cartões (`publicOfferPrice` e afins) não é tocado (Arq 29 em paralelo).
- Analítico: "Comprar agora" grava `add_to_cart` só quando a quantidade da linha **aumenta** (com o aumento), para o funil não contar em
  dobro o clique repetido.

## 7. Rollback
Só código. Reverter o commit do PR (ou instalar a versão anterior do servidor: `infinity-atualizar <sha anterior>`) tira o botão, o aviso
e os ajustes do cabeçalho. Os carrinhos gravados pelo "Comprar agora" são linhas comuns (mesma tabela, mesmo significado): continuam
válidos na versão antiga. Nada a desfazer no banco.

## 8. Testes
- Antes (falha no código atual): `tests/db/buy-now.test.ts` — `setItemForBuyNow` não existe; a soma do `addItem` dobra a quantidade
  no clique duplo. Prova em `docs/evidence/r210-comprar-agora/before.log`.
- Depois: db (`buy-now.test.ts`), unitário do aviso, E2E `tests/e2e/comprar-agora.spec.ts` (visitante, com conta, pack, esgotado,
  outro item no carrinho, cabeçalho opaco e caixa abaixo do cabeçalho em 1440). Prova em `after.log`.
- Revisão r218 (APROVADO COM RESSALVAS 0/0/2/5): M-1 (aviso de quantidade trocada: unitário + E2E), M-2 (teclado na parte de baixo:
  E2E com Tab até o CEP — falhava no build anterior, `r218-before.log`; o E2E do M-1 falhava lá antes de chegar ao aviso, porque o
  seletor novo `adicionar-carrinho` não existia — o unitário prova o aviso), B-1 (§6), B-2 (limitação acima), B-4 (erro antigo some
  durante o novo envio), B-5 (seletor estável no E2E). Depois: `r218-after.log`.
