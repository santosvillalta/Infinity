# Arquiteto 29 — "loja mais rápida": preço, custo e estoque em lote, sem mudar nenhum valor

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **Arq. 29 — consultas em lote**

Arquiteto 29, 06/11/2026. Pedido da coordenação a partir das revisões #159 (M-2, M-3), #166 (baixas), #169 (B-4) e r169. Toca o que o
painel e a loja MOSTRAM de preço, custo, margem e estoque (nunca o que é cobrado, reservado ou gravado no pedido): segue o rito do
`CLAUDE.md` (teste antes, falhas, impacto, rollback, revisão independente).

## 1. O que a investigação achou (leia primeiro)

A lista de pendências (`PENDENCIAS_POS_LANCAMENTO.md`, seção B) estava **defasada**: a maior parte já tinha sido feita por PRs anteriores.

| Item do pedido | Situação em `main` (0ae90d44) | O que este PR faz |
|---|---|---|
| 1. Preço dos cartões em lote | **Já feito** (Arq. 13-c: `publicOfferPriceMany`, mesma regra `pickUnitPrice`; Arq. 13-d: `admin/precos` e `productListOverview`) | Prova nova: cartão em lote = conta item a item, num catálogo com promoção, pacote, kit, encomenda, esgotado, sob consulta e sem preço (`arq29-vitrine-lote-equivalencia`) |
| 1b. N+1 de preço no painel | `admin/precos` e `products.service` **já feitos**. **Sobravam** a prévia de promoção e a tela **Custos** (as duas ainda por oferta) | **Corrigido** (ver §2) |
| 2. Estoque dos cartões em lote | **Já feito** (Arq. 13-b: `getStockMany`, `publicAvailabilityMany`) | Coberto pelo mesmo teste de equivalência. Sobrava a tela de devolução (pós-venda): corrigida |
| 3. `revalidatePath("/", "layout")` por ação de produto | **Já feito** (Arq. 13-b/c: `revalidateStore()` só nas páginas da loja, só no sucesso). Resta `"/", "layout"` só em **Empresa** (nome, contato e rodapé aparecem no site todo: correto) | **Faltava** renovar a loja depois de **aplicar/desfazer planilha** e de **importar vendas do Mercado Livre** (mudam preço, custo e estoque em massa): corrigido |
| 4. Texto "docs/…/05-DADOS-PENDENTES.md A8" no Estoque | **Já corrigido** no Arq. 15 (e51fa194: "Nenhum movimento ainda. Faça uma entrada para informar o estoque.") | Achei e corrigi outra tela com texto interno: o **histórico do Estoque** mostrava `in_`, `return_`, `inventory_count` e `stock_reservation` (§4) |
| 5. Teste instável r72 | Real: "0800" era procurado no JSON com UUIDs | **Corrigido** (§5) |

## 2. N+1 que sobrava: prévia de promoção e tela Custos (medido)

Contagem de comandos SQL que chegam ao Postgres (`tests/db/helpers/query-counter.ts`; banco de teste, seed + ofertas criadas pelo teste).

| Tela | Antes | Depois |
|---|---|---|
| Promoções → prévia "loja inteira" | 7 ofertas = **117** consultas · 37 ofertas = **417** (≈ 10 por oferta) | 7 ofertas = **22** · 37 ofertas = **22** (fixo) |
| Custos | 16 opções = **141** consultas · 46 opções = **561** (≈ 14 por opção, mais o custo de cada produto) | 17 opções = **19** · 47 opções (com 12 kits novos) = **19** (fixo) |
| Vitrine (cartões, 9 produtos) | já em lote: **22** consultas (a mesma conta item a item, pela página de cada produto, dá **188**) | sem mudança de código; o teste novo trava a conta |
| Devolução (pós-venda) | 1 leitura de estoque por produto da devolução | 1 leitura para todos |

Com o catálogo cheio (centenas de ofertas) a prévia de "loja inteira" e a tela Custos faziam milhares de idas ao banco a cada abertura.

### Como
- **`costAtMany` / `saleUnitCostAtMany`** (`costs.service.ts`): o custo de todos os produtos numa consulta (kits: `bundleCostAtMany`, composições e custo das peças de todos os kits de uma vez, mesma conta de `bundleCostAt`), chamando a MESMA função SQL
  `product_cost_at`; kit continua `bundleCostAt` (uma vez por kit).
- **`estimateMarginMany`** (`pricing.service.ts`): a margem de várias ofertas do site, cada uma na sua quantidade mínima, com preço pela
  vitrine em lote (`publicOfferPriceMany`), custo em lote e imposto/taxa/margem mínima lidos uma vez. **A conta foi extraída para uma
  função só (`marginFrom`)**, usada por `estimateMargin` (que mantém o comportamento) e por `estimateMarginMany`: não há regra paralela.
- **`previewPromotion`**: preço atual por `publicOfferPriceMany`; faixas, atacado e preço manual por UMA consulta (`channelPrice` com
  faixas, só quando a estratégia é `strict_precedence`, como antes); custo por `saleUnitCostAtMany`.
- **`listCostOverview`**: usa os dois acima.

## 3. Análise de impacto

- **Valores mostrados:** nenhum muda. Prova: (a) cada linha da prévia é comparada com `resolveUnitPrice` (a regra do carrinho) oferta a
  oferta; (b) avisos de faixa/atacado/preço manual e valores de promoção escritos à mão; (c) cada opção da tela Custos é comparada com
  `estimateMargin` + `costAt`/`bundleCostAt` (o caminho antigo, que continua existindo); (d) `estimateMarginMany` = `estimateMargin` em
  toda oferta ativa do catálogo de teste, inclusive as sem preço; (e) a **impressão digital** da prévia (que o "Publicar" confere) sai das
  mesmas linhas e é estável (duas prévias iguais dão a mesma).
- **O que NÃO muda:** carrinho, checkout, reserva, preço gravado no pedido, orçamento, página do produto, cabeçalho. `resolveUnitPrice`
  e `estimateMargin` seguem como estavam (a segunda só trocou o miolo aritmético por `marginFrom`).
- **Permissões:** `estimateMarginMany` exige `costs.read` (como `estimateMargin`); a prévia só calcula custo para quem tem `costs.read`
  (teste: sem a permissão, nenhuma consulta de custo é feita e nenhuma linha traz custo/lucro/margem).
- **Dinheiro / dado pessoal / acesso:** nada novo. Só leitura. Sem migration, sem mudança de schema, sem dependência nova.

## 4. Textos técnicos visíveis ao dono

**Corrigido:** Estoque → produto → histórico (e Produtos → aba Estoque): o tipo aparecia como `in_`, `out`, `return_`, `inventory_count`…
e a coluna "Ref." como `stock_reservation`/`movement_reversal`/`return_decision`. Agora: "Entrada", "Saída", "Devolução", "Contagem"… e a coluna
"Origem": "Reserva de pedido", "Estorno de movimento", "Decisão de devolução" (origem que a tela não conhece vira "Outra origem", com o valor no `title`; sem origem fica em branco). Os textos moram em `config/labels.ts` (`movementTypeLabels`, `movementOriginLabels`) e um teste garante que todo tipo do banco tem
texto. Esta é a **única mudança de tela** do PR (peça o "sim" visual do dono). Junto: a tabela do histórico ganhou espaço entre as colunas e passou a rolar **dentro do cartão** no celular (antes alargava a página inteira: 443 px num celular de 375 px, com o botão "estornar" cortado). Capturas antes/depois, desktop e celular, em `coordenacaoportfolio6-11-06-desempenho` (dados de teste, banco descartável).

**Achados que NÃO mexi (decisão de quem manda):**
1. **Status da loja → "Configuração técnica"**: duas linhas citam arquivos (`docs/08-historico/HANDOFF_26C.md` e `docs/04-pagamentos/CHECKOUT_PRO.md §5`,
   em `src/modules/ops/readiness.ts`). É a seção técnica (quem tem acesso ao servidor), mas o caminho do arquivo não ajuda o dono. Trocar
   mexe em texto que testes de prontidão comparam: proposta de PR pequeno à parte.
2. **Observações do histórico de estoque** gravadas com id interno ("estorno de `<uuid>`: …", "cancelamento do pedido `<uuid>`"): o texto
   já está no banco; mudar o formato dos novos mexe em quem grava estoque. Fica como melhoria futura.
3. **Integrações → "Outras integrações"**: a coluna "Serviço" mostra o código do provedor (`mercadopago`…) em fonte de código: aceitável, mas dá
   para trocar por nome amigável.
4. **Pedido → bloco do pagamento**: linha "ref … · preferência … · conferência … · falha: código" é diagnóstico para o suporte.

## 5. Teste instável `tests/db/r72-quote-pending-view`

A procura por "0800" (telefone plantado) corria no JSON inteiro; um UUID sorteado como `…-0800-…` ou um horário `…T08:00:…` reprovava sem
vazamento nenhum. Agora ids e horários saem do texto ANTES da procura; o texto plantado e o "0800" de verdade continuam sendo pegos (teste novo na própria suíte
prova os dois lados).

## 6. Renovar a loja depois de planilha e importação (M-3)

`revalidateStore()` (já usada em preço, promoção, estoque, categoria, marca, produto e fotos) passa a rodar também após **aplicar/desfazer a
planilha de produtos** e **aplicar/desfazer a importação de vendas do Mercado Livre**, só se deu certo. Efeito: limpa o cache de 60 s da ordem
por preço/"só disponíveis" e renova `/`, `/c`, `/c/[slug]`, `/p/[slug]`. **Nunca** o layout raiz. Prévia não renova (nada mudou na loja).
Não renovei pedidos/pagamentos do painel: o cartão é calculado na hora (só a ordem guardada por até 60 s pode atrasar — escolha do R-186).

## 7. Cenários de falha

| Cenário | Comportamento |
|---|---|
| Oferta sem preço / inativa / produto excluído / preço final zerado | Fora da prévia e contada em "sem preço" (igual a antes: `PriceUnavailableError`); na tela Custos, preço e margem em branco |
| Produto sem custo | Lucro e margem em branco + aviso "sem custo"; **nunca zero** |
| Kit sem composição / peça sem custo | Custo do kit em branco (regra de `bundleCostAt`, intacta) |
| Duas ofertas do mesmo produto | O custo do produto é lido uma vez; cada oferta multiplica pelo seu pacote |
| Lista vazia | Nenhuma consulta |
| Quem não tem `costs.read` | Recusado (`ForbiddenError`); a prévia não traz custo |
| Erro no meio da planilha | `revalidateStore` não roda; a loja não é renovada |
| Concorrência / clique duplo | Só leitura: nada a travar. O "Publicar" segue conferindo a impressão digital e a versão |

## 8. Plano de rollback

Sem migration e sem dado: **reverter o commit do PR** (`git revert`) devolve o código anterior, que é idêntico em valores (só mais lento).
Se só a tela Custos ou a prévia der problema: reverter apenas `cost-overview.service.ts` / o bloco do `previewPromotion` — as funções
antigas (`estimateMargin`, `resolveUnitPrice`, `costAt`) continuam no código e funcionam. Nada precisa ser desfeito no banco.

## 9. Provas

`tests/db/arq29-promocao-previa-lote.test.ts`, `tests/db/arq29-custos-lote.test.ts`, `tests/db/arq29-vitrine-lote-equivalencia.test.ts`,
`tests/regression/arq29-store-revalidate-import.test.ts`, `config/__tests__/movement-labels.test.ts`, mais o ajuste em
`tests/db/r72-quote-pending-view.test.ts`. Os de contagem e de revalidação **falhavam antes** da mudança (117/417 e 141/561 consultas;
planilha e importação sem renovar a loja) e passam depois; os de valores passavam antes e depois (caracterização). Vitest local: as 16 suítes
relacionadas (promoções, preços, catálogo, arq13/18, financeiro, r72) = 136 testes verdes.

## 10. Fica para depois (não é deste PR)

- **Feed do Google Merchant** (`merchant-feed.ts`): monta cada produto pela página inteira (`getPublicProductPage`), um a um. Não é a loja:
  é a rota do feed (lotes de 5). Vale lote próprio se o catálogo passar de centenas.
- **Importação de planilha de produtos** (`catalog-import.service.ts`): `getStock`/`costAt` por linha na prévia e na aplicação. É operação rara e já
  paginada em 1 MB; só vira problema com milhares de linhas.
- **Página do produto**: um preço por oferta (poucas ofertas): fora de escopo aqui (o Arquiteto 28 trabalha nela).
- **Prévia busca custo de ofertas sem preço** (BAIXA, B-4 da revisão r217): consultas a mais, sem efeito em valor; filtrar exigiria esperar o preço antes do custo (troca paralelismo por menos trabalho). Pós-lançamento.
- **Tipo do produto em `saleUnitCostAtMany`** (B-5 da r217): agora `"simple" | "bundle"`, como em `saleUnitCostAt` (feito neste PR).
- Kits: **resolvido neste PR** (B-1 da r217): `bundleCostAtMany` — custo de todos os kits com número fixo de consultas (teste: +12 kits não aumentam a conta; igual a `bundleCostAt` em kit completo, sem composição e com peça sem custo).

## 11. Revisão
Autorrevisão por subagente Opus (06/11): nenhum achado BLOQUEIA/ALTA/MÉDIA; seis BAIXAS, nenhuma sobre dinheiro (a dos kits foi resolvida depois, junto com as BAIXAS da revisão independente r217: B-1, B-2, B-3 e B-5; B-4 fica pós-lançamento).
A **revisão independente** (Fable, por tocar preço/estoque) e o CI ficam com a coordenação. Nenhum risco novo foi aberto (R-213/R-214 não usados).
