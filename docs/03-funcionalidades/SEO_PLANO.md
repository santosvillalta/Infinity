# SEO — diagnóstico e plano para aparecer no Google (Arquiteto 20, 31/10/2026)

> Complementa [`SEO.md`](SEO.md) (o que o módulo `src/modules/seo` já faz, a trava `SEARCH_INDEXING`, rollback). Este documento é o
> **diagnóstico da loja no ar** (`https://infinityled.com.br`, aberta ao Google desde 26/10/2026) e a **ordem das melhorias**, da que dá mais
> resultado com menos risco para a que dá menos. Nada aqui muda preço, estoque, checkout, pedido, estorno ou acesso.
> Estado (2/11/2026): **plano aprovado pelo dono em 31/10/2026**; respostas do §5 em §5.1. **Etapa 2 em andamento — já na `main`:** PR-A (#194: títulos ≤ 60 únicos, descrições, fotos no sitemap),
> PR-M (#195: descrição da Manutenção, cache dos títulos) e PR-C (#202: feed do Merchant Center `/feeds/google-merchant.xml`, R-189, com o JSON-LD do produto alinhado ao feed). Em revisão: #203 (textos de SEO da
> Manutenção numa fonte só + guia do dono). **Guia clique a clique do Merchant Center: [`GUIA_MERCHANT_CENTER.md`](GUIA_MERCHANT_CENTER.md)** (o §7-B abaixo é o resumo original).
> Ainda **aguardando o dono:** cidade/UF, frete abaixo de R$ 150, nome da loja como marca dos 4 produtos sem marca, atendimento presencial (preventiva/avulso) e o "sim" para encurtar o título da Manutenção.

## 0. Resumo em linguagem simples

**O que já está bom** (conferido no site real, não só no código): a loja abre para o Google; `robots.txt` e `sitemap.xml` certos (21 endereços,
todos com data de alteração); cada página tem título, descrição, endereço canônico e Open Graph próprios; cada produto tem dados estruturados
com preço em reais, disponibilidade e marca; "migalhas de pão" (BreadcrumbList); endereço errado dá 404 de verdade; `www` e `http` redirecionam
(301) para `https://infinityled.com.br`; slug antigo redireciona (308, PR #187); as fotos são do tamanho reservado (sem "pulo" na tela) e ficam em cache por 1 ano; o
servidor responde em ~0,1–0,3 s.

**O que mais pesa para o dono (em ordem):**

1. **Google Merchant Center (listagens gratuitas).** Hoje a loja não aparece na aba *Shopping* nem nos carrosséis de produto do Google. Para peças com código
   ("MRV412", "DH7512-S", "C8455QP") isso costuma trazer mais cliente do que qualquer ajuste de texto. Falta um *feed* de produtos (eu faço, PR-C) e o
   dono criar a conta (guia no §7). **Nenhum dos 9 produtos tem GTIN/EAN cadastrado** e 4 não têm marca: isso precisa ser decidido (§5, perguntas 3 e 4).
2. **Perfil da Empresa no Google + Search Console** (só o dono pode fazer; guia no §7). Sem eles, nem a gente nem o Google sabe se a loja está indexada.
3. **Textos de categoria e de produto.** As 3 categorias com produto têm só o nome e uma frase genérica ("Placas receptoras: produtos para painéis de LED na Infinity
   Technology") e **nenhum texto de ajuda** na página. Quem escreve é o dono (ou escrevo uma proposta e ele aprova): sem texto útil, a categoria não ganha de concorrente.
4. **Títulos longos demais.** 7 dos 9 produtos têm título de 86–96 caracteres; o Google corta perto de 60. O modelo (ex.: "MRV412") fica no começo, então o corte
   é pouco perigoso, mas dá para melhorar sem inventar nada (PR-A).
5. **Dados da empresa incompletos no Google:** o endereço público tem só a rua ("Estrada Antiga Do Mar"), sem cidade nem CEP; sem links oficiais (Instagram, Mercado Livre).
   Por isso a loja sai como `Organization` e não como `LocalBusiness`. Depende de respostas do dono (§5, perguntas 1, 2 e 6).

**Realismo:** com 9 produtos num domínio com 5 dias de vida, "ficar no topo" para buscas genéricas ("painel de LED") não depende de código — depende de
tempo, conteúdo e links. Para buscas **específicas** (modelo, código da peça, "kit manutenção P3.9") dá para disputar o topo já, e é aí que o
Merchant Center e os títulos fazem diferença. Nada abaixo promete posição: o Google decide.

## 1. O que foi medido (31/10/2026, site real, só leitura)

Método: `curl` e o navegador do app em `https://infinityled.com.br`; nenhum dado de cliente, nada gravado. Sitemap lido, as 21 páginas baixadas e conferidas.

| Item | Resultado |
|---|---|
| `robots.txt` | `Allow: /`; bloqueia admin, api, carrinho, checkout, pedidos, orçamento, conta, login, dev e qualquer URL com `?`; aponta o sitemap. Correto. |
| `sitemap.xml` | 21 URLs (home, `/c`, `/manutencao`, 3 categorias, 9 produtos, 6 institucionais), `lastmod` real, **sem imagens**. `changefreq`/`priority` o Google ignora. |
| Meta `robots` | `index, follow` em todas as 21; privadas ficam `noindex` (layout raiz fechado por padrão). |
| Canonical | em todas; home sem barra final (`https://infinityled.com.br`) — equivalente, ok. `?pagina=2` mantém canonical limpo. |
| Códigos HTTP | `http→https` 301; `www→raiz` 301; `/c/` → `/c` 308; produto/categoria inexistente 404; `/P/…` (maiúscula) 404 (ok). |
| Títulos | home 60, `/c` 62, produtos **35–96** (7 de 9 acima de 60), categorias 39–43, `/manutencao` 99. |
| Descrições | 33–157 caracteres; produtos 71–115 (aproveitam pouco os ~155 que o Google mostra); categorias 71–75, todas no formato genérico. |
| Dados estruturados | `Organization` + `WebSite` em toda página; `Product` (preço, BRL, disponibilidade, condição "novo", marca, categoria, 2–4 fotos, SKU) + `BreadcrumbList` nos produtos; `BreadcrumbList` nas categorias; `Service`/FAQ na manutenção. Sem `AggregateRating` (avaliações desligadas — certo). JSON-LD válido (parse ok). |
| `Product` — o que falta | `gtin` (0 de 9), `mpn`, `seller`, política de devolução (`hasMerchantReturnPolicy`) e frete (`shippingDetails`); marca ausente em 4 de 9; **marca possivelmente errada** em 2 (ver §3.4). |
| `Organization` | `legalName`, CNPJ (`taxID`), e-mail, telefone (+55 11…), logo; endereço = só `streetAddress`; sem cidade, sem `sameAs`, sem `areaServed`. |
| Imagens | `alt` presente em todas as fotos de produto (o do cadastro ou o nome); miniaturas da galeria com `alt=""` (decorativas, ok); primeira foto do produto `fetchPriority=high` + preload; demais `lazy`; WebP quase todas; **tamanho real 540×407 px** (a tela mostra 341 px no celular). `Cache-Control: public, max-age=31536000, immutable` e Cloudflare `HIT`. Sem `width`/`height` no HTML (o espaço é reservado por CSS `aspect-ratio`). |
| Velocidade (computador do dono, rede boa) | produto: resposta 102 ms, HTML 126 KB (22 KB comprimido, `br`), DOM pronto 205 ms, carga completa 286 ms, **CLS 0,000**, 17 requisições. A medição de **celular com rede lenta** (PageSpeed Insights) **não saiu**: a cota gratuita do Google estava esgotada (HTTP 429). Fica para a Etapa 2 com Lighthouse local fora do repositório, ou o dono roda em `pagespeed.web.dev` (§7-F). |
| Peso do HTML | home 243 KB (147 KB só de dados internos do React/Next embutidos), `/c` 130 KB, categoria 100 KB, produto 125 KB, **manutenção 464 KB** (261 KB de dados do React). Comprimido cabe, mas é grande para o que mostra — ver §3.8. |
| Cache de página | HTML com `no-store` (a loja lê cookies em todo layout). Nada de mal para SEO; só impede cache de borda. |
| Texto por página | home 531 palavras; categorias ~220–250; produtos 560–1160; institucionais 180–1950. |

## 2. Plano priorizado (maior resultado com menor risco primeiro)

Legenda de esforço/risco: **B** baixo, **M** médio, **A** alto. "Dono" = precisa de decisão, texto ou ação do dono. Os números `SEO-n` são só rótulos deste plano (não são IDs de risco).

| # | O quê | Ganho esperado | Risco | Quem | Entrega |
|---|---|---|---|---|---|
| SEO-1 | **Search Console**: conferir propriedade, enviar `sitemap.xml`, pedir indexação das páginas principais, ler Cobertura | Fundamental: sem isso é "no escuro" | B | **Dono** (guia §7-A) | — |
| SEO-2 | **Perfil da Empresa no Google** (Meu Negócio) | Alto (busca local, "perto de mim", avaliações) | B | **Dono** (guia §7-C) | — |
| SEO-3 | **Feed para Merchant Center** + política de frete/devolução + conta MC | Alto (Shopping/carrossel grátis; busca por código de peça) | M | Eu (PR-C) + **Dono** (conta, frete, GTIN) | PR-C |
| SEO-4 | **Títulos ≤ 60 caracteres e descrições mais completas** nos produtos/categorias, sem inventar nada | Médio, imediato | B | Eu (PR-A) + **Dono** aprova os títulos sugeridos (§4) | PR-A |
| SEO-5 | **Sitemap com imagens** (`<image:image>`) | Médio p/ Google Imagens | B | Eu | PR-A |
| SEO-6 | **Dados do produto** mais completos: `gtin`/`mpn` quando existirem, `seller`, devolução e frete (só com o que o dono confirmar), preço do `Offer` igual ao da tela | Médio (elegibilidade a rich results de "merchant listings") | M (preço tem que bater com a tela) | Eu (PR-B) | PR-B |
| SEO-7 | **Texto útil nas categorias** (para quê serve, como escolher P2.5/P3.9/indoor/outdoor) e **guias de compra** | Alto no médio prazo | B (conteúdo) | **Dono** escreve/aprova; eu monto a tela | PR-D |
| SEO-8 | **Dados da empresa** (cidade, UF, CEP, cidades atendidas, links oficiais, logo): campos na tela Empresa | Médio (LocalBusiness, Knowledge Panel) | M (mudança de tela + `sameAs` é dado sensível) | Eu, **com captura para o "sim"** | PR-E |
| SEO-9 | **Peso do HTML** e imagens maiores/`srcset` | Médio p/ celular | M (toca vitrine do Arq 18) | Eu depois que o Arq 18 fechar | PR-F |
| SEO-10 | **Páginas de marca** (`/marca/novastar`) e links internos "Veja também" | Médio | M (toca catálogo) | Eu depois do Arq 18 | PR-G |
| SEO-11 | **Avaliações reais** (liga o `AggregateRating` sozinho quando houver) | Alto, mas depende de clientes e do #171/#175 | B | Já pronto; dono liga quando quiser | — |
| SEO-12 | **Frente própria: Manutenção de painel de LED** (título/descrição da `/manutencao`, guias por sintoma, links dos produtos e categorias para a manutenção, Perfil da Empresa como serviço com área de atendimento) | Alto: é o serviço que mais se parece com o que o cliente digita | B | Eu (PR-M e PR-D) + **Dono** aprova textos | PR-M, PR-D |
| SEO-13 | **Mapa palavra-chave → página** (§3.14): cada busca relevante tem uma página que a responde | Alto, organiza tudo | B | Eu; revisado todo mês com os dados reais do Search Console | §3.14 |

## 3. Detalhe por tema

### 3.1 Metadados por página (title e description)
- **Hoje:** produto usa `seoTitle` do cadastro ou o nome; descrição = `seoDescription` → `shortDescription` → frase montada. O layout acrescenta " | Infinity Technology".
  Nenhum dos 9 produtos tem `seoTitle` preenchido. Resultado: 86–96 caracteres em 7 produtos; "Ci Ic C8455qp | Infinity Technology" (35) é curto e **não diz que é um driver de LED**.
- **Regra proposta (PR-A):** quando não houver `seoTitle`, o `<title>` = nome do produto cortado em palavra inteira até 60 caracteres, **sem** o sufixo da loja se não couber (a marca já aparece no nome do site que o Google mostra). `<h1>`, nome do pedido e JSON-LD `name` continuam com o nome completo.
  Sem preço no título/descrição (regra já existente: o Google guarda o trecho por semanas; CDC art. 30). Descrição: usar até ~155 caracteres com fatos do cadastro (marca, tipo, característica) quando a curta for menor que ~110.
- **Melhor que qualquer automação:** o dono aprovar um título por produto (campo "Título SEO" do painel). Sugestões no §4 — são **propostas**, nada é gravado no banco por mim.
- **Categoria:** "Placas receptoras | Infinity Technology" é bom como título; a descrição vira, sem inventar: "Placas receptoras para painéis de LED (NovaStar, …): veja modelos, preços e disponibilidade na Infinity Technology." — com as marcas **reais** dos produtos publicados da categoria. Texto de verdade (`description` da categoria) vem do dono (SEO-7).

### 3.2 Canonical, sitemap, robots
- Canonical, robots e sitemap estão corretos. Melhorias: imagens no sitemap (PR-A). `changefreq`/`priority` são ignorados pelo Google (inofensivos; não vale mexer).
- `lastmod` honesto: nenhuma trigger de estoque mexe em `updated_at`; só edição real do produto/categoria muda a data. Manter.
- `Disallow: /*?*` bloqueia páginas com `?`, inclusive links com `utm_`/`gclid`; para o usuário nada muda, e o canonical já aponta para a versão limpa. Manter.
- Observação para o PR-C: o robots libera `/uploads` e o resto do catálogo; o crawler do Merchant Center (Storebot) precisa de `/p/…` e das fotos — ok.

### 3.3 Dados estruturados
- **Product/Offer:** presente com `price`, `priceCurrency=BRL`, `availability` (faixa, nunca quantidade), `itemCondition`. Para o Google tratar como "listagem de comerciante" faltam: devolução e frete (podem vir do Merchant Center, mas o ideal é também no site), `gtin`/`mpn` ou ausência declarada, `seller`.
- **Cuidado de preço (verificar no PR-B com teste):** `productJsonLd` usa o **menor** preço unitário entre as ofertas; se um produto tiver pacote mais barato por unidade, o preço do schema pode não ser o que a página mostra como preço principal. O Google exige que sejam o mesmo valor (senão, "preço divergente" e perda de elegibilidade). Pelo que o site mostra hoje, cada produto exibe um preço só (a confirmar no teste); o PR-B passa a usar a **mesma função** que a tela usa e cobre com teste.
- **BreadcrumbList:** ok em produto e categoria. **Organization/LocalBusiness:** ver §3.10. **AggregateRating/Review:** já implementado e **só emitido com avaliações reais publicadas e o interruptor ligado** (`reviewsForJsonLd`) — nada a fazer; não ligar antes de haver avaliação verdadeira (política do Google: nada de avaliação falsa/própria).
- **FAQ:** a `/manutencao` já emite `FAQPage`. O Google só mostra FAQ rico para sites de governo/saúde desde 2023; não é ganho de ranking, só de clareza. Não expandir.

### 3.4 Dados de produto que o Google exige e o cadastro ainda não tem
Conferido nas páginas públicas (31/10): **GTIN: 0/9. Marca: 4/9 sem marca.**
- `kit-10-receiving-cards`, `ci-ic-c8455qp-…`, `kit-manutencao-p3-9`, `pixel-led-p3-9-indoor`: **sem marca**.
- `pcb-modulo-led-p2-9` ("Pcb Circuit Paper Led P2.9…") e `kit-pcb-p3-9-manutencao` estão com marca **Novastar**: parece estranho para folha de reparo de circuito e kit com pixels. **Pergunta ao dono** — marca errada no schema pode derrubar a listagem do Merchant Center. Não vou alterar o cadastro; só o dono corrige no painel (campo Marca).
- Sem GTIN, o Merchant Center aceita `identifier_exists = no` quando o produto realmente não tem código de barras (peça avulsa, produto próprio/kit montado pela loja). Para NovaStar, o fabricante tem MPN (ex.: MRV412) — usar como `mpn` junto da marca. Nada de inventar EAN.

### 3.5 Páginas de categoria e de marca
- Categorias: ver §3.1 e SEO-7. Estrutura da página já tem H1, filtros, contagem e migalhas; falta **texto** e links "veja também" (categorias irmãs aparecem só no filtro).
- Marca: **não existe página**; só filtro `?marca=` (noindex). Uma página `/marca/novastar` com texto real e produtos teria valor para "placa receptora novastar". Toca catálogo → PR-G depois do Arq 18.
- Categorias da home sem produto (pixels-lampadas, modulos-pcb, controladoras, fontes, cabos, conectores) **não** entram no sitemap (correto, não há o que mostrar); entram sozinhas quando tiverem produto publicado.

### 3.6 Links internos, URLs, 404 e 301
- URLs limpas e em português (`/p/<slug>`, `/c/<slug>`). Os slugs de alguns produtos são longos ("ci-ic-c8455qp-driver-led-chipfountain-reposicao-modulo-painel-led"): ok, mas não mude slug publicado sem usar o painel — o #187 agora cria o 308 do antigo.
- O rodapé liga `Sobre`, que hoje é "em elaboração" (noindex): link para página vazia. Escrever o texto "Sobre" (política `policies.about_html`) é uma pendência do dono e também ajuda confiança (Google avalia "quem é o responsável pela loja").
- A home tem 4 links de busca pronta (`/buscar?q=…`), que ficam fora do índice; não perde nada, mas o rastreador gasta visita. Poderiam apontar para produto/categoria (mudança visual, Arq 18/home → só se o dono quiser).
- 404 devolve status 404 com página útil. Sem "soft 404" detectado.

### 3.7 Imagens
- `alt` ok; WebP; lazy fora da primeira foto; cache imutável. **Pontos fracos:** fotos de 540×407 px (Google recomenda ≥ 800 px para listagens e imagens grandes); sem `srcset` (celular com tela 2× recebe imagem borrada e pesada no desktop). Sem `width`/`height` no HTML — o espaço é reservado por CSS, então não há CLS (medido 0,000).
- Ação: orientar o dono a subir fotos **reais, ≥ 1000 px de largura**, ≤ 300 KB (já em `SEO.md` §8); `srcset` exige gerar variantes de tamanho no servidor — PR-F, só depois de medir.

### 3.8 Core Web Vitals e celular
- Medido no PC do dono: CLS 0,000; resposta 100–300 ms; carga 286 ms. **Falta medir celular em rede lenta** (PageSpeed ou Lighthouse com limitação de CPU/rede).
- Candidatos a melhorar (PR-F, a medir antes): (1) **dados do React embutidos no HTML** — home 147 KB, manutenção 261 KB; vêm de componentes cliente que recebem objetos grandes por props (a home inteira tem 531 palavras visíveis); reduzir é seguro, mas toca arquivos da vitrine que o Arq 18 está mudando; (2) 56–68 `<script>` por página; (3) imagens maiores que o necessário no desktop e menores no celular 2×.
- Fontes são as do sistema (nada para baixar) — bom para LCP.

### 3.9 Conteúdo duplicado
- Produtos quase iguais — `kit-manutencao-p3-9` ("1.000 pixels SMD 1921 outdoor"), `kit-pcb-p3-9-manutencao` ("100 pixels SMD 1921 5V") e os dois kits de pixel — competem entre si. Resolver com **títulos e descrições que digam a diferença (quantidade, SMD, indoor/outdoor)** — parte do §4.
- Listagens filtradas/paginadas: `noindex` com canonical limpo (ok). `/` e `/c` têm conteúdo parecido, mas objetivos diferentes (vitrine × catálogo); manter.
- Descrições do fabricante copiadas de outros sites não ajudam: texto próprio do dono (ou revisado por ele) vence.

### 3.10 Dados da empresa (LocalBusiness) — o que falta
- O schema só vira `LocalBusiness` com **endereço + cidade**. Hoje: rua sem número/cidade/CEP, nada de cidades atendidas, nada de `sameAs`. As chaves `seo.locality`, `seo.region`, `seo.postal_code`, `seo.areas_served`, `seo.same_as`, `seo.logo_url` já são lidas, mas **não existem no banco nem na tela Empresa** (`SEO.md` §4).
- **Privacidade:** o dono é MEI e o endereço pode ser a casa dele. Se for, o caminho é **loja online + serviço no local do cliente / sem endereço público** (Perfil da Empresa permite esconder o endereço). Só publicar o que o dono autorizar (pergunta 1).
- PR-E cria os campos na tela Empresa **com captura para o "sim"**, tratando `seo.same_as` como dado sensível (alerta por e-mail e reautenticação, igual a CNPJ/endereço, conforme `SEO.md` §4).

### 3.11 Google Merchant Center / listagens gratuitas — o maior ganho
- **O que é:** conta gratuita que envia a lista de produtos ao Google. Com ela a loja pode aparecer na aba Shopping, em "Produtos" nos resultados, no Google Imagens e no Lens, **sem pagar anúncio**.
- **O que o site precisa entregar (eu):** `GET /feeds/google-merchant.xml` (RSS 2.0, `g:`), regenerado a cada leitura a partir do **mesmo catálogo público** da loja (`publicWhere`), com: `id` (SKU), `title`, `description`, `link`, `image_link` (+ `additional_image_link`), `availability` (`in_stock`/`out_of_stock`/`backorder`, nunca quantidade), `price` (BRL, o mesmo da página), `brand`, `gtin` ou `mpn`, `condition=new`, `identifier_exists=no` só quando não há GTIN **nem** marca+MPN, `product_type` (categoria), `shipping_weight` quando houver. **Nunca** custo, margem, estoque numérico, fornecedor. Produto sem preço público (só orçamento), inativo, rascunho ou excluído **fica fora**. Cabeçalho `X-Robots-Tag: noindex` no arquivo (não é página para o Google indexar como site).
- **O que só o dono faz:** abrir a conta, verificar e reivindicar o site, definir **frete** e **devolução** na conta, e confirmar dados de empresa (guia §7-B).
- **Cuidado:** feed é dinheiro (preço/disponibilidade que vão a terceiro). Pede os testes e a revisão financeira da regra do projeto (§6): o preço do feed tem que ser **igual** ao da página (mesma função), produto indisponível sai como `out_of_stock`, e preço alterado reaparece no feed na próxima leitura.

### 3.12 Search Console: cobertura, sitemap, erros
- Não consigo ver a conta do dono (e não vou pedir senha). O que se sabe de fora: o sitemap responde 200 com 21 URLs; todas as 21 são indexáveis (sem `noindex` por engano, sem bloqueio no robots).
- O dono confere em *Páginas* quantas estão "Indexadas" e os motivos das "Não indexadas" (guia §7-A). Se aparecer "Rastreada, mas não indexada" em produto: costuma ser conteúdo curto/parecido ou site novo — o §3.9 e SEO-7 são a resposta.

### 3.13 Manutenção de painel de LED — frente própria de SEO

**Regra de ouro (2 linhas para o dono):** "aparecer em tudo" no Google se consegue com **uma página útil para cada coisa que a pessoa procura** — não com truque. Página repetida por cidade, texto escondido, palavra repetida à força ou avaliação falsa fazem o Google **derrubar** o site inteiro.

**O que já existe (conferido em 31/10):** `/manutencao` com 1.263 palavras, `Service` + `FAQPage` em JSON-LD, formulário guiado, 3 pacotes preventivos, relatório técnico assinado, 90 dias de garantia (texto confirmado pelo dono em `config/maintenance-page.ts`). `areaServed` = Brasil (todas as cidades, conforme a agenda). Título de 99 caracteres (o Google corta).

**O que a pesquisa de termos mostrou** (sugestões de preenchimento automático do Google Brasil, lidas em 1/11/2026 — **não são volumes de busca**; os números reais virão do Search Console em 2–4 semanas):
- Existem buscas como "manutenção painel de led", "manutenção em painel de led outdoor", "**kit manutenção painel de led**", "**kit reparo painel de led**", "conserto de **módulo** de painel de led", "painel de led **piscando** como resolver", "fonte painel de led", "receiving card novastar mrv412 / mrv208-n / dh7512-s / dh7508".
- **Cuidado — "painel de LED" também é a luminária de teto** ("painel de led embutir", "…piscando quando liga o chuveiro"). Para não atrair quem procura luminária, os textos devem dizer **"tela/painel de LED RGB, telão, módulo P3.9, receiving card"**; as buscas de luminária **não** são alvo.
- Há buscas por **curso** de conserto de painel de LED (a loja não vende curso: ignorar) e por **manual/firmware** do receiving card (só vale se o dono tiver o que oferecer; ver guias).
- Sem sugestão automática (volume baixo ou muito específico): "telão de led", "módulo de led queimado", "perto de mim", "são paulo", "C8455QP", "circuit paper". Não significa que ninguém procura: são buscas de **cauda longa**, que a página do produto/serviço ganha por ter o nome certo no título e no texto.

**O que fazer (os M-n são rótulos deste plano):**
- **M-1 (PR-M, código pequeno).** `<title>` da `/manutencao` ≤ 60: "Manutenção de painel de LED com 90 dias de garantia" (fatos já confirmados); descrição de ~150 com relatório técnico assinado + atendimento no Brasil; `BreadcrumbList` na página; bloco fixo "Precisa de ajuda para instalar ou consertar?" nas páginas de **produto** e **categoria**, apontando para `/manutencao` e para o guia certo (link real, não texto escondido). Os blocos nos produtos tocam `product-view`: só depois de combinar com o Arq 18.
- **M-2 (PR-D, com captura para o "sim").** Um **guia curto por sintoma** (os mesmos do formulário: pontos/partes apagadas, cores erradas, áreas pretas, linhas/imagem piscando): "o que costuma causar", "o que você mesmo pode checar com segurança", "quando chamar a assistência", link para o orçamento e para as peças do catálogo que se aplicam. São 4 páginas de **intenções diferentes** (nada de "porta"). O conteúdo técnico geral é escrito por mim e **revisado pelo dono** (ele é o técnico).
- **M-3 (PR-D).** Guias de **compra**: "como escolher a placa receptora (receiving card)", "qual pitch P escolher (P2.5, P3.9…)", "kit de manutenção: o que vem e quando usar", "pixel LED SMD 1921/2121". Cada guia liga às categorias/produtos reais e à `/manutencao`.
- **M-4 (depende do dono).** `/manutencao/sao-paulo` **só se** o dono confirmar fatos locais reais (como funciona o atendimento presencial no polo, prazos, região atendida). É **uma** página para o polo, não uma por cidade. Se fosse só o mesmo texto com outro nome de cidade, **não faço**.
- **M-5 (dono, guia §7-C).** Perfil da Empresa como **negócio de área de atendimento** (sem mostrar a rua): serviços "Manutenção de painel de LED", "Reparo de módulo", "Manutenção preventiva", "Venda de receiving card e peças"; área "São Paulo" + "Brasil"; descrição e fotos reais; posts com antes/depois quando houver.
- **M-6 (dados estruturados).** `Service` já existe; **não** criar `LocalBusiness` (não há endereço público, e o Google o exige). `FAQPage`: manter só com perguntas **reais** que chegam no WhatsApp (já é a regra). Guias podem levar `Article` com a empresa como autora (opcional, sem ganho de posição garantido).

**Conflito a resolver com o dono:** o texto da página diz que o atendimento **no local** vale para a manutenção **preventiva** e **não** cita visita no reparo avulso (`config/maintenance-page.ts`: "NÃO entra… atendimento no local no REPARO avulso"). O dono respondeu agora que "atende presencialmente em qualquer cidade do Brasil". Antes de publicar "atendemos no local", ele precisa confirmar **em quais casos** (preventiva, reparo avulso, ou os dois) e a **condição** (agenda, deslocamento cobrado?). Enquanto isso o texto não muda.

### 3.14 Mapa de palavras-chave → página

Cada grupo de busca tem **uma** página-alvo. Se não há página que responda bem, o mapa diz qual criar — e **onde não criar** (página vazia ou repetida só piora). Revisar todo mês com *Search Console → Desempenho → Consultas*.

| Grupo de busca (intenção) | Exemplos de termos | Página que responde | Situação |
|---|---|---|---|
| **Contratar manutenção** | manutenção/conserto/reparo de painel de LED, assistência técnica de painel de LED, manutenção de telão/painel outdoor, manutenção preventiva | `/manutencao` | existe; título/descrição no PR-M |
| **Manutenção + região** | … em São Paulo; conserto de painel de LED perto de mim | `/manutencao/sao-paulo` (condicionada, M-4) + **Perfil da Empresa** | pendente do dono |
| **Sintoma** (a pessoa descreve o problema) | painel de LED apagado, piscando, cores erradas, linhas, área preta, módulo queimado | **4 guias por sintoma** (M-2) → orçamento | a criar (PR-D) |
| **Peça com modelo/código** | novastar mrv412, receiving card dh7512-s, mrv208-n, dh7508-s, driver c8455qp | **página do produto** | existe; título/descrição melhorados no PR-A; GTIN/MPN no PR-B/C |
| **Tipo de peça** | placa receptora para painel de LED, receiving card, pixel LED p3.9, módulo LED p2.5/p2.9, fonte para painel de LED | **categoria** com texto (placas e kits já têm produto; pixels/módulos/fonte só quando houver produto) | texto no PR-D; **não** criar categoria vazia |
| **Kit/reparo** | kit manutenção painel de led, kit reparo painel de led, circuit paper led | `/c/kits-manutencao` + produtos kit | existe; texto no PR-D |
| **Como escolher / comparar** | qual receiving card comprar, diferença entre P2.5 e P3.9, qual pixel SMD usar | **guias de compra** (M-3) | a criar (PR-D) |
| **Marca** | novastar | página de marca (PR-G, depois do Arq 18) | a criar |
| **Aprender** | curso de conserto de painel de led | — | fora do escopo (a loja não vende curso) |
| **Luminária** | painel de led embutir/sobrepor | — | **não é o nosso público**; evitar termos ambíguos |
| **Marketplace** | mercado livre … | loja no ML + link no `sameAs` | Instagram/ML entram no PR-E |

**Regras para tudo isso** (diretrizes do Google): conteúdo útil e próprio; um assunto por página; nada de página "porta" (várias páginas quase iguais para pegar variações de busca ou de cidade); nada de texto escondido, palavra repetida à força ou avaliação falsa; afirmações só com o que o dono confirmou.

## 4. Sugestões de título e descrição (para o dono aprovar — **não gravadas em lugar nenhum**)

Regras: fato do cadastro, até ~60 caracteres no título, sem preço, sem adjetivo inventado, modelo no começo. O dono edita em Painel → Produtos → *SEO* (campos Título/Descrição SEO).
Confirme também se a **marca** de cada um está correta antes (§3.4).

| Produto (slug) | Título hoje | Título sugerido | Descrição (≈150) sugerida |
|---|---|---|---|
| `receiving-card-novastar-mrv412` | Receiving Card Novastar Mrv412 Placa Receptora Painel Led 12 Hub75e | Placa Receptora NovaStar MRV412 (Receiving Card) – 12 HUB75E | Placa receptora (receiving card) NovaStar MRV412 para painel de LED: até 512×512 px, 12 portas HUB75E, 24 grupos RGB, Gigabit. Compre na Infinity Technology. |
| `receiving-card-dh7512` | Receiving Card Novastar Dh7512-S … | Placa Receptora NovaStar DH7512-S (Receiving Card) – 12 HUB75E | Receiving card NovaStar DH7512-S para painel de LED: até 512×512 px, 12 portas HUB75E, 24 grupos RGB, Gigabit. Compre na Infinity Technology. |
| `receiving-card-novastar-mrv208-n` | Receiving Card Novastar Mrv208-n … | Placa Receptora NovaStar MRV208-N (Receiving Card) – HUB75E | Receiving card NovaStar MRV208-N para painel de LED: até 256×256 px, 8 portas HUB75E, Ethernet Gigabit. Compre na Infinity Technology. |
| `kit-10-receiving-cards` | Kit 10 receiving cards DH7508-S | Kit com 10 Placas Receptoras NovaStar DH7508-S | Kit com 10 placas receptoras (receiving cards) NovaStar DH7508-S: 256×256 px por placa, 8 portas HUB75E, 2 portas Gigabit. |
| `ci-ic-c8455qp-…` | Ci Ic C8455qp | Driver de LED C8455QP (CI/IC) para reposição em módulo | Circuito integrado (IC driver) C8455QP para reposição em módulos de painel de LED. Peça para manutenção. |
| `pixel-led-p3-9-indoor` | Kit 1.000 Pixels Led P3.9 Indoor Smd #2121 Rgb … | Kit 1.000 Pixels LED P3.9 Indoor SMD 2121 RGB | Kit com 1.000 pixels LED SMD 2121 RGB para reposição em módulos P3.9 indoor. |
| `kit-manutencao-p3-9` | Kit Manutenção Led P3.9 Circuit Paper Pcb + 1.000 Pixel Smd 1921 Outdoor | Kit Manutenção LED P3.9: Circuit Paper + 1.000 Pixels SMD 1921 | Kit de manutenção P3.9: folha de reparo de circuito (circuit paper) indoor/outdoor + 1.000 pixels SMD 1921 outdoor. |
| `kit-pcb-p3-9-manutencao` | Kit Circuit Paper Pcb P3.9 Indoor/outdoor + 100 Pixels Smd 1921 5v | Kit Circuit Paper P3.9 + 100 Pixels SMD 1921 5 V | Kit de manutenção P3.9: folha de reparo de circuito (circuit paper) + 100 pixels SMD 1921 outdoor, 5 V. |
| `pcb-modulo-led-p2-9` | Pcb Circuit Paper Led P2.9 Indoor/outdoor Reparo De Trilha E Pad | Circuit Paper PCB LED P2.9 – Reparo de Trilha e Pad | Circuit paper (folha de reparo de circuito) para módulos de LED P2.9 indoor e outdoor: reparo de trilha e pad. |

Texto de categoria (proposta para o dono editar/confirmar; só afirmações que a loja pode comprovar — o "como escolher" abaixo é conhecimento técnico geral e precisa da conferência dele):
- **Placas receptoras:** "A placa receptora (receiving card) fica dentro do gabinete e recebe o vídeo da controladora para acionar os módulos de LED. Escolha pelo número de portas HUB75E, pela resolução que ela suporta por placa e pela compatibilidade com a sua controladora/software. Se tiver dúvida, informe o modelo do painel e a gente confirma antes de você comprar."
- **Kits de manutenção** e **Insumos de manutenção:** a pedir ao dono (o que cada kit repara; qual passo a passo a loja recomenda).

## 5. Perguntas ao dono (responda em sim/não ou com o dado)

1. **Endereço:** posso mostrar ao público a **cidade e a UF** da empresa? E o endereço completo (rua e número) é um **ponto aberto ao cliente** ou é a sua casa/escritório (não mostrar)?
2. A Infinity **atende presencialmente** (cliente vai até você ou você vai até o cliente)? Quais cidades/regiões?
3. Os produtos têm **código de barras (GTIN/EAN)** na embalagem ou no anúncio do Mercado Livre? Se sim, qual é o de cada um (se não, usamos "sem GTIN", que é aceito).
4. **Marca dos produtos:** confirma que "Pcb Circuit Paper P2.9" e "Kit Circuit Paper P3.9 + 100 pixels" são marca **NovaStar**? Os 4 sem marca (kit de 10 placas, driver C8455QP, kit P3.9 e pixels P3.9) são de qual marca ou "sem marca"?
5. **Devolução e frete:** o prazo de devolução é só os 7 dias por lei (arrependimento, CDC art. 49) ou a loja dá mais? Quem paga o frete da devolução? O **frete** é por tabela/Correios (calculado no carrinho) — no Merchant Center preciso de uma regra simples (ex.: "frete grátis acima de R$ X" ou "tabela por região"). Qual?
6. **Links oficiais** que posso listar no Google: Instagram, Facebook, YouTube, Mercado Livre (loja), Google Meu Negócio.
7. Posso **escrever textos** de categoria e dois ou três **guias** ("como escolher placa receptora", "qual pitch P escolher") para você revisar antes de publicar? (Tudo com captura para o seu "sim".)
8. Topa **pedir avaliação** aos clientes depois da entrega (já existe o convite automático, hoje desligado) para ligar as estrelas no Google quando houver avaliações reais?

### 5.1 Respostas do dono (31/10 e 1/11/2026) e o que mudam

| # | Resposta (resumo) | Consequência no plano |
|---|---|---|
| 1 | Pode mostrar **cidade e UF**. O endereço da rua **é a casa do dono**. | **Não** publicar a rua no Perfil da Empresa (negócio sem local aberto ao público, com área de atendimento). No site, o endereço do CNPJ no rodapé fica: o Decreto 7.962/2013 (comércio eletrônico) pede endereço físico do fornecedor — se o dono quiser tirá-lo, a saída é usar um endereço comercial/correspondência no cadastro, decisão dele. No schema (PR-E): sem rua, só cidade/UF e `areaServed`; segue `Organization` (nunca `LocalBusiness`). **Falta:** qual cidade/UF (a do CNPJ). |
| 2 | Atende **presencialmente em qualquer cidade do Brasil** para manutenção; **polo principal: São Paulo**. | `areaServed` = Brasil (a `/manutencao` já diz isso); texto "polo em São Paulo" só depois de ele confirmar a frase (PR-D). Perfil da Empresa: área de atendimento "São Paulo" + Brasil. Nada de página por cidade (§8). |
| 3 | Produtos **sem código de barras**. | Feed: `identifier_exists = no` (GTIN nunca inventado). |
| 4 | NovaStar **confirmada** nos 2 produtos; os 4 sem marca **não têm marca**. "Dá um jeito se for útil." | Útil: o Merchant Center pede `brand`. No feed (PR-C), produto sem marca sai com o **nome da loja** como marca (regra do Google para item próprio/kit montado), **sem** mexer no cadastro e **sem** inventar marca de fabricante; o JSON-LD da página continua sem `brand`. Conferir no Diagnóstico do Merchant Center; se reclamar, ajusto. |
| 5 | Devolução **7 dias** (lei). **Frete grátis acima de R$ 150**. | Merchant Center: política de 7 dias, link `/institucional/trocas`; frete grátis ≥ R$ 150,00. **Falta:** o valor do frete abaixo de R$ 150 (o checkout calcula por CEP; o Merchant Center pede um valor fixo ou tabela). No schema (PR-B): `hasMerchantReturnPolicy` com 7 dias e `shippingDetails` com a regra de R$ 150. |
| 6 | Instagram `https://www.instagram.com/led_infinity` (guardado **sem** os parâmetros de rastreio do link recebido) e lista do Mercado Livre `https://lista.mercadolivre.com.br/_CustId_2966784249`. | Entram em `seo.same_as` no PR-E (tela Empresa, com captura e alerta de e-mail, por serem dado sensível). |
| 7 | **Sim**, posso escrever textos de categoria e guias. | PR-D: proposta de textos com captura para o "sim" dele antes de publicar; nada vai ao ar sem aprovação. |

### 5.2 Segunda rodada de respostas do dono (2/11/2026)
- Frete grátis a partir de R$ 150: o dono **vai configurar no painel** (`/admin/frete`). Atenção: só vale com a tabela própria; com cotação do Melhor Envio (o que a página de Envio descreve) não há frete grátis.
- Frete abaixo de R$ 150: **varia por região** → tabela por região no Google (guia, passo 5; valores a preencher pelo dono).
- **Marca dos 4 produtos sem marca = nome da loja** no feed (`brandFallback = store`, PR #204).
- Devolução: a página `/institucional/trocas` já diz 7 dias corridos, postagem paga pela loja, valor integral com frete → o Google repete isso.
- Cidade/UF: **São Paulo / SP** (só será aplicada depois que o dono decidir se o endereço completo, que é a casa dele e hoje aparece nas páginas de Trocas e de Envio como local de retirada, continua público).
- **Sim** para encurtar o título da Manutenção (PR #204).
- Ainda sem resposta: atendimento presencial (só preventiva, também reparo avulso, ou ambos), endereço público, prazos de manuseio/entrega no Google (a página de Envio diz: posta em até 1 dia útil após o pagamento aprovado).

## 6. Etapa 2 — PRs pequenos (só depois do "sim" do dono)

Todos a partir do `origin/main`, um assunto por PR, sem migration (nenhum precisa de tabela nova), sem tocar em preço, estoque, checkout, pedido, pagamento ou acesso. Em todo PR: testes antes da correção, impacto e rollback no documento, autorrevisão, revisão independente pela coordenação. Se alguma conta de risco for aberta, número **só com reserva da coordenação** (o próximo livre informado: R-189).

| PR | Conteúdo | Arquivos principais | Conflito possível | Testes |
|---|---|---|---|---|
| **A** | Título ≤ 60 sem inventar; descrição de categoria com marcas reais; descrição de produto mais completa; **imagens no sitemap** | `seo.service.ts`, `seo.public-repo.ts`, testes de SEO | nenhum (módulo SEO) | unidade (títulos de 35/60/96 chars, produto sem marca/categoria), sitemap com imagens (URL absoluta; sem imagem = sem campo), loja fechada continua vazia |
| **B** | `Product` JSON-LD: `gtin`/`mpn`/`seller`; devolução e frete **só se o dono confirmar**; preço do `Offer` = preço mostrado | `seo.service.ts`, `p/[slug]/page.tsx` (só a chamada) | **Arq 15 (pricing)**: só leio a função de preço, não mudo | teste de igualdade tela × schema com 1 e várias ofertas; sem preço = sem `offers`; indisponível = `OutOfStock` |
| **C** | **Feed do Google Merchant Center** `/feeds/google-merchant.xml` | `src/app/feeds/google-merchant.xml/route.ts` (novo), `seo.service.ts` (montagem) | Arq 18 (catálogo): uso `publicWhere` e `productPageView` sem editar | preço e disponibilidade = página; vazamento zero (sem custo/estoque); produto inativo/rascunho/orçamento fora; XML válido e escapado; loja fechada = feed vazio; **revisão financeira** |
| **D** | Texto de categoria/guias: tela do painel e página `Guias` | admin de categorias, nova rota pública | Arq 18 (vitrine) → só depois | captura para o "sim" |
| **E** | Campos de cidade/UF/CEP/cidades atendidas/links oficiais/logo na tela **Empresa** | admin Empresa, `security-alerts` | — | `sameAs` só https; alerta ao dono; captura |
| **F** | Peso do HTML (dados do React), `srcset` de imagens | vitrine/produto | **Arq 18** → só depois de ele fechar | medição antes/depois (Lighthouse) |
| **G** | Páginas de marca + "veja também" | catálogo | **Arq 18** | canonical, noindex de filtros |
| **M** | Manutenção (M-1): título/descrição ≤ 60/155, `BreadcrumbList`; bloco "precisa de ajuda?" nas páginas de produto/categoria (só depois do Arq 18) | `manutencao/page.tsx` (metadata), `seo.service.ts` | `product-view`/vitrine = **Arq 18** | título ≤ 60; breadcrumb; links reais |

Ordem recomendada: **A → M (só título/descrição/breadcrumb) → C (com B junto, se der) → E → D (textos de categoria e guias de sintoma/compra, com captura) → F → G**. A e C não dependem de nada do dono além das respostas 3–5.

### Impacto e rollback (valem para A–C; D–G ganham seção própria no PR)
- **Impacto:** muda só o que sai no `<head>`, no sitemap, no JSON-LD e um arquivo novo `/feeds/google-merchant.xml`. Nada grava no banco. O risco real é **dado errado na frente do Google** (preço/disponibilidade/marca) e **expor dado interno**; mitigação: mesma função de preço da tela, testes de igualdade e de ausência de campos internos, loja fechada = tudo vazio.
- **Falha de feed:** se o feed vier errado, o Merchant Center mostra "reprovado" e não publica; o pior caso é o Google ler um preço velho por até 1 dia (refrescado a cada leitura agendada). Como o preço vem da mesma função do carrinho/página, divergência do carrinho ≠ feed só acontece por cache — o feed não usa cache.
- **Rollback:** reverter o commit do PR (volta ao estado de hoje), ou, no feed, devolver lista vazia com `SEARCH_INDEXING=off`. No Merchant Center, "Pausar" os produtos. Sem migration, nada a desfazer no banco.

## 7. Guia clique a clique (para o dono) — **nunca envie senha, código de verificação ou chave no chat**

Use sempre a **mesma conta Google da empresa** nos três serviços (de preferência uma conta só da loja, não a pessoal). Os nomes dos menus podem mudar de lugar; se algo estiver diferente, mande uma captura (sem dados pessoais) que eu ajusto o passo.

### A. Google Search Console (diz ao Google que o site existe e mostra o que ele achou)
1. Abra `search.google.com/search-console` e entre com a conta da empresa.
2. Se já aparecer `infinityled.com.br` na lista (canto superior esquerdo), pule para o passo 6. Se não: *Adicionar propriedade* → **Domínio** → digite `infinityled.com.br` → Continuar.
3. O Google mostra um texto `google-site-verification=…`. Clique em **Copiar**.
4. Em outra aba, entre no **Cloudflare** → clique no domínio → *DNS* → *Registros* → **Adicionar registro**: Tipo `TXT`, Nome `@`, Conteúdo = o texto copiado → *Salvar*.
5. Volte ao Search Console e clique **Verificar** (se disser que não achou, espere 10 minutos e tente de novo).
6. Menu esquerdo → **Sitemaps** → em "Adicionar um novo sitemap" digite `sitemap.xml` → *Enviar*. A linha deve ficar "Sucesso" e mostrar o número de páginas descobertas (hoje devem ser **21**).
7. Menu → **Inspeção de URL** → cole `https://infinityled.com.br/` → Enter → se aparecer "O URL não está no Google", clique em **Solicitar indexação**. Repita com `https://infinityled.com.br/c`, `/manutencao` e um produto (`/p/receiving-card-novastar-mrv412`). (Limite diário pequeno: não precisa pedir todos.)
8. Daqui a 3–7 dias: menu **Páginas** → veja *Indexadas* × *Não indexadas*. Clique em cada motivo e me mande uma **captura** (ou o texto do motivo).
9. Menu **Experiência → Core Web Vitals** e **Produtos** (quando houver): me mande a captura se aparecer erro vermelho. Em **Desempenho** você vê as buscas que levaram gente à loja — em 2–4 semanas dá para saber quais códigos de peça trazem cliente.
10. Menu **Configurações → Usuários e permissões**: confira que só você (e quem você confia) está na lista. **Não** adicione ninguém por pedido de e-mail estranho.

### B. Google Merchant Center (anúncios gratuitos de produtos)
> **O guia atualizado, passo a passo e com o que fazer com cada aviso do diagnóstico, é o [`GUIA_MERCHANT_CENTER.md`](GUIA_MERCHANT_CENTER.md).** O feed já está na `main` (PR-C, #202); falta o deploy e as suas respostas (frete abaixo de R$ 150, marca). O resumo original segue abaixo.
1. Abra `merchants.google.com` com a conta da empresa → *Começar* / *Criar conta*.
2. **Informações da empresa:** nome *Infinity Technology*; país **Brasil**; endereço comercial (o que for usado em nota fiscal; o Google pode não mostrá-lo ao público); contato.
3. **Site:** em *Configurações → Informações da empresa → Site*, informe `https://infinityled.com.br`, depois **Verificar e reivindicar**. O jeito mais simples: *Usar o Search Console* (já verificado no §7-A) → *Reivindicar*.
4. **Programas:** *Crescimento → Gerenciar programas → Listagens sem custo* → ativar (aceitar os termos é decisão sua; leia os termos).
5. **Frete:** *Configurações → Frete e devoluções → Frete* → criar serviço para **Brasil**: use a regra que você definir na pergunta 5 (valor fixo ou grátis acima de X). Prazo de entrega em dias úteis.
6. **Devolução:** mesma tela → política de devolução: prazo em dias (mínimo 7), custo da devolução, e o link `https://infinityled.com.br/institucional/trocas`.
7. **Produtos:** *Produtos → Feeds / Fontes de dados → Adicionar produtos → Adicionar produtos de uma fonte → Arquivo de produtos (Arquivo)* → nome "Infinity — site"; idioma *Português*; país *Brasil* → escolher **Busca programada** → URL do arquivo `https://infinityled.com.br/feeds/google-merchant.xml`, frequência *Diária*, fuso Brasília. (O endereço só existirá depois do PR-C.)
8. Na tela *Diagnóstico* (Produtos): leia os avisos. Os mais comuns: *GTIN ausente* (se o produto realmente não tem, declarar "sem GTIN" no feed — eu cuido), *imagem pequena demais*, *política de devolução ausente* (passo 6). Me mande a captura.
9. A primeira análise do Google leva de 3 a 5 dias úteis. Enquanto "Em análise", nada aparece.
10. Para pausar tudo: *Produtos → Todos os produtos* → selecionar → *Pausar* (ou desativar *Listagens sem custo* em *Programas*).

### C. Perfil da Empresa no Google (Google Meu Negócio)
1. Abra `business.google.com` → *Adicionar sua empresa* (ou procure primeiro se já existe uma ficha com o nome: Google às vezes cria sozinho — nesse caso, *Reivindicar*).
2. Nome: **exatamente** como na loja (*Infinity Technology*). Categoria principal sugerida (você escolhe): *Loja de componentes eletrônicos* ou *Serviço de reparo de eletrônicos*; adicione a outra como secundária.
3. **Pergunta "Você quer adicionar um local que os clientes podem visitar?":** se o cliente **não vai** ao endereço (ou é sua casa), responda **Não** e depois informe as **áreas de atendimento** (cidades/estado/Brasil) — o endereço fica escondido. Se sim, informe o endereço completo.
4. Telefone/WhatsApp (o mesmo do site), site `https://infinityled.com.br`, horário de atendimento (só o real).
5. Descrição (até 750 caracteres) e serviços (manutenção de painel de LED, reposição de módulo/pixel, placa receptora…): só o que a loja faz.
6. **Fotos reais** (bancada, trabalhos, produtos, logo). Evite foto de banco de imagens.
7. **Verificação:** o Google pede vídeo, ligação, SMS ou código por carta. Siga o método que oferecer. O **código chega só para você** — não cole em nenhum chat. Sem verificar, a ficha não aparece.
8. Depois de verificada: *Produtos* (opcional) e peça avaliações: botão *Pedir avaliações* gera um link curto para o WhatsApp. **Nunca** compre avaliação nem avalie você mesmo (viola as regras e derruba a ficha).

### D. Bing Webmaster Tools (opcional, 5 minutos)
`bing.com/webmasters` → *Importar do Google Search Console* → autorizar → pronto (traz o sitemap sozinho).

### E. Hábitos (15 minutos por semana)
Produto novo com **nome claro, foto real ≥ 1000 px, descrição própria (o que é, para que serve, compatibilidade), marca e código (MPN/GTIN)**. Nunca apagar produto vendido — desativar. Mudou o endereço (slug)? Use o painel: o #187 cria o redirecionamento.

### F. Medir a velocidade no celular (3 minutos)
`pagespeed.web.dev` → cole `https://infinityled.com.br/` → *Analisar* → aba **Dispositivos móveis**. Me mande a captura das notas (Desempenho, Acessibilidade, Práticas recomendadas, SEO). Repita para `/p/receiving-card-novastar-mrv412`.

## 8. O que NÃO vamos fazer (viola as regras do Google ou da lei)
Texto escondido ou da cor do fundo; repetir palavra-chave em excesso (keyword stuffing); avaliação, nota ou "vendidos" falsos; marcar como `Product` o que não é produto; `AggregateRating` sem avaliação real publicada; preço no schema diferente do da tela; páginas só para o Google ("doorway") por cidade onde a loja não atende; comprar links; copiar texto de fabricante/concorrente; trocar marca de produto só para parecer maior; cloaking (mostrar uma coisa ao Google e outra ao cliente).

## 9. Registro de decisões desta sessão
- Nenhum código nem dado foi alterado na Etapa 1: só este documento e as referências (`docs/README.md`, `SEO.md`, `CURRENT_STATE.md`).
- Dados reais lidos do site público (sem login); nenhum dado pessoal de cliente. Scripts e HTMLs de apoio ficaram fora do repositório (pasta temporária da sessão).
- Pendente de medição: Lighthouse/PageSpeed **no celular** (cota gratuita do Google esgotada em 31/10/2026; repetir).
