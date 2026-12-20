# SEO técnico — a loja pronta para o Google

> **Diagnóstico da loja no ar e plano de melhorias (31/10/2026):** [`SEO_PLANO.md`](SEO_PLANO.md). Este arquivo descreve o que o código já faz; o plano diz o que falta e em que ordem.

Código: `src/modules/seo/` (`seo.service.ts`, `seo.public-repo.ts`), `src/app/robots.ts`, `src/app/sitemap.ts`. Testes:
`src/modules/seo/__tests__/seo.service.test.ts` (sem banco) e `tests/db/seo.test.ts` (com banco).

## 1. Regra de ouro: loja FECHADA continua fechada

Hoje a loja está no ar **fechada** (senha da porta + `noindex` no nginx). Isso **não mudou**. O app ganhou uma 2ª trava:

| Situação | `<meta robots>` de toda página | `/robots.txt` |
|---|---|---|
| `SEARCH_INDEXING` ausente ou `off` (**padrão**) | `noindex, nofollow` | `Disallow: /` (sem sitemap anunciado) |
| domínio provisório (`localhost`) | `noindex, nofollow` | `Disallow: /` |
| domínio real em https **e** `SEARCH_INDEXING=on` | só as páginas públicas pedem `index` | libera o catálogo, bloqueia o resto |

- Antes desta mudança, o app só fechava com domínio provisório; com o domínio real ele já liberava (quem segurava era só o nginx).
  E o `robots` de cada página **sobrescrevia** o `noindex` do layout, então produto/categoria saíam `index` mesmo "fechados".
  Agora tudo passa por `robotsMeta()`, que obedece à chave.
- O layout raiz nasce `noindex`. Página nova ou esquecida **nunca** vira indexável: precisa pedir `robotsMeta(true)` de propósito.
- Qualquer valor diferente de `on` (inclusive `ON`, `true`, vazio) mantém fechado — sem derrubar o app. Para abrir também é preciso `NEXT_PUBLIC_SITE_URL` em **https** com domínio real (IP, `http://` ou `localhost` ficam fechados).

**Impacto e rollback deste PR.** Só muda o que vai no `<head>`, o `robots.txt` e o `sitemap.xml`; nada de dinheiro, estoque, pedido, acesso ou dado pessoal, e nenhuma mudança de tela ou de banco (sem migration). Risco principal = abrir sem querer: por isso o padrão é fechado, a chave só aceita o valor exato `on`, e há testes para "domínio real sem a chave", "localhost com a chave" e "valor estranho". Rollback do PR: reverter o commit (volta ao comportamento anterior, em que só o nginx segura a loja) ou, sem reverter, manter `SEARCH_INDEXING` ausente/`off`.

- **Sitemap fechado = vazio.** Com a chave `off` (ou domínio provisório/http) `/sitemap.xml` responde um `<urlset>` sem nenhuma URL; o catálogo só aparece quando a loja abre.
- **Primeiro deploy (conferência obrigatória):** com a senha da porta, abrir `/robots.txt` (deve ter só `Disallow: /`), `/sitemap.xml` (vazio) e olhar o código-fonte da Home (`<meta name="robots" content="noindex, nofollow">`). Se algo sair aberto, a trava não está valendo.

## 2. O que a loja entrega ao Google (quando aberta)

- **Título e descrição únicos** por página: início, catálogo, categorias, produtos, institucionais, manutenção, orçamento. Produto
  sem descrição no cadastro ganha uma frase montada só com fatos estáveis do cadastro (nome, marca, categoria) — nunca adjetivo
  inventado e **nunca preço** (o Google guarda o trecho por semanas; o preço vai só no JSON-LD, que ele atualiza). Categoria sem descrição: com marcas reais publicadas nela, "Nome para painéis de LED (Marca1, Marca2): veja modelos e disponibilidade na loja" (até 3 marcas, ordem alfabética; marca em revisão/placeholder fica fora); sem marca, "Nome: produtos para painéis de LED na loja".
- **Título do produto ≤ 60 caracteres (PR-A, Arq 20).** Título escrito no painel (`seoTitle`) é do dono e nunca é cortado. Sem ele, o NOME é encurtado (`fitTitle`), sem inventar palavra:
  (1) cabendo em 60, fica; (2) senão corta o fim em palavra inteira (sem reticências, sem sobra solta) **se o que sai é só enfeite**; (3) se o fim cortado tem modelo, número, marca ou
  ambiente ("1921 Outdoor", "12 Hub75e", "Indoor"), tira em vez disso as palavras de menor valor (genéricas — de, para, painel, módulo, reposição — e depois as comuns, da direita para a esquerda,
  `led` por último), mantendo a ordem; a marca do cadastro e tudo com número ficam. **Unicidade:** se o título curto sair IGUAL ao de outro produto publicado, ganha o SKU entre
  parênteses (o SKU é único), então dois produtos nunca repetem `<title>`. O sufixo " | Nome da loja" usa o mesmo `storeDefaults.name` do modelo de título do layout ("Infinity LED" desde 11/11: +15 caracteres, cabe em título de até 45; `NOME_DA_LOJA_E_TERMOS.md`). `<h1>`, JSON-LD e pedido
  continuam com o nome inteiro. O melhor título continua sendo o escrito pelo dono no painel (sugestões em `SEO_PLANO.md` §4).
- **Descrição do produto:** a de SEO escrita no painel nunca muda. A descrição CURTA do cadastro, se tiver menos de 110 caracteres, ganha no fim a frase fixa
  "<Loja>: peças e manutenção para painéis de LED." (com ponto final no texto do dono, se faltar) — só se o total couber em **155** (o texto do dono nunca é cortado para isso).
- **Canonical** em páginas públicas; listagem com filtro/busca/paginação aponta para a versão limpa e fica `noindex, follow`.
  Sem canonical global no layout (antes todas as páginas sem canonical próprio apontavam para a Home).
- **Open Graph e Twitter** em todas as páginas públicas; imagem principal do produto quando houver (`summary_large_image`). Desde o Arq 50 (19/12/2026) a do produto é a versão leve JPEG 1200×630 (≤ 300 KB, `/fotos/v1/og/...`) com `og:image:width/height/type`, para a prévia do WhatsApp aparecer: [`FOTO_NO_COMPARTILHAMENTO.md`](FOTO_NO_COMPARTILHAMENTO.md).
- `lang="pt-BR"`, um `h1` por página, `alt` nas fotos de produto (o do cadastro; sem ele, o nome do produto). Conferido à mão nas páginas da loja; não há teste automático para isso.
- **JSON-LD**: `Product` (preço, moeda e disponibilidade em faixa — nunca a quantidade; marca/GTIN só se cadastrados; sem
  avaliações), `BreadcrumbList` (Início › Produtos › Categoria › Produto), `WebSite` e
  `Organization` — ou `LocalBusiness` quando houver endereço **e** cidade. Campo vazio ou `[CONFIGURAR_…]` **não é emitido**.
- **Canonical seguro:** o `canonicalUrl` digitado no cadastro do produto só vale se for **https e do mesmo endereço da loja**; qualquer outro (outro site, http, lixo) cai no canonical padrão `/p/slug`. URLs de foto que já são absolutas (S3/CDN) passam inteiras.
- **Sitemap** (`/sitemap.xml`): início, catálogo, manutenção, categorias com produto publicado, produtos ativos e páginas
  institucionais **que já têm texto real**. `lastModified` só onde a data é conhecida (produto, categoria, texto da política).
  Cada produto leva até 6 fotos (`<image:image>`, principal primeiro) para o Google Imagens; produto sem foto não leva o campo. **A URL da foto só entra em https, com espaço/acento codificados e `& < > " '` em entidade XML** (o Next grava o texto sem escapar; uma URL com `&` quebraria o sitemap inteiro); foto em http ou inválida fica de fora (`sitemapImageUrl`).
  Nunca: painel, conta, carrinho, checkout, pedido, orçamento, busca, dev, api.
- **robots.txt** (aberto): bloqueia `/admin`, `/api`, conta e login, carrinho, checkout, pedidos, `/orcamento`, `/buscar`, `/dev` e
  qualquer URL com `?`. Imagens (`/uploads`) e `/_next` ficam liberados.
- Páginas institucionais **sem texto real** (hoje: todas, menos "Contato") mostram "em elaboração" ao cliente → ficam `noindex` e
  fora do sitemap até o texto ser preenchido no painel. "Sobre" e "Termos" ainda não têm onde guardar o texto.

## 3. Roteiro de abertura ao Google (junto com a fase 3, `IMPLANTACAO_SERVIDOR.md` §10 e o gate G-SEO de `LAUNCH_READINESS.md`)

Só depois de tudo pronto para abrir ao público (senha da porta removida, mTLS, Mercado Pago homologado, textos legais publicados):

1. No `.env.production` do servidor: `SEARCH_INDEXING=on` (o domínio real já está em `NEXT_PUBLIC_SITE_URL`).
2. Recriar só o app: `infinity-compose up -d --no-build --force-recreate app`. Não precisa de novo build.
3. Remover o bloco "FASE 0" do nginx (`X-Robots-Tag` e `/robots.txt` fixo) e rodar `05-proxy.sh`.
4. Conferir: `curl -s https://DOMINIO/robots.txt` mostra `Allow: /` e o `Sitemap:`; `curl -s https://DOMINIO/` tem `<meta name="robots" content="index, follow">`; `/carrinho` tem `noindex`; o cabeçalho `x-robots-tag` **não** aparece.
5. No Google Search Console: verificar o domínio (registro DNS no Cloudflare), enviar `https://DOMINIO/sitemap.xml`, pedir a inspeção da Home.
6. **Voltar atrás** (rollback): `SEARCH_INDEXING=off` e recriar o app. As páginas voltam `noindex` na hora; o que o Google já guardou some conforme ele recrawleia (acelerar: "Remoções" no Search Console).

## 4. Ganchos para os dados do dono (nada inventado)

O que existe lê de **Empresa** (`store.name`, `store.legal_name`, `store.cnpj`, `store.address`, `store.email`, `store.whatsapp_number`).
Estas configurações opcionais já são lidas, mas **ainda não têm campo na tela Empresa** (mexer na tela é mudança visual → fica para
um PR à parte, com o "sim" do dono). Até lá, vazias, não aparecem em lugar nenhum:

| Chave | O que é | Vira no Google |
|---|---|---|
| `seo.locality`, `seo.region`, `seo.postal_code` | cidade, UF, CEP | `address` (e `LocalBusiness` se houver endereço) |
| `seo.areas_served` | cidades atendidas (**uma por linha**; vírgula faz parte do nome: "Campinas, SP" é uma cidade) | `areaServed` |
| `seo.same_as` | links oficiais https (Instagram, Google Meu Negócio…) | `sameAs` |
| `seo.logo_url` | logo (caminho `/…` do site ou link https) | `logo` |
| `policies.*_html` | texto das políticas | página institucional entra no índice e no sitemap |

**Atenção quando estas chaves ganharem tela:** `seo.same_as` com um perfil falso seria golpe em nome da Infinity. Ao criar o campo, tratar como dado sensível da Empresa (alerta ao dono por e-mail e reautenticação, como `store.cnpj`/`store.address` em `config/security-alerts.ts`). Hoje as chaves nem existem no banco (`updateSetting` recusa chave sem linha), então nada pode ser gravado.

## 5. O que o dono ainda precisa responder

1. **Cidade** (e estado) da empresa; o endereço da loja pode ser mostrado ao público? Atende **presencialmente** ou só online?
2. **Cidades/regiões atendidas** (manutenção no local? envio para todo o Brasil?).
3. **Tipos de painel** que a Infinity atende (indoor, outdoor, P2.5, P3.9, P4… ; marcas de painel).
4. **Serviços** oferecidos (manutenção, instalação, reposição de módulo, orçamento de projeto…) e o que **não** faz.
5. **Peças** que quer destacar para quem busca no Google (nomes como o cliente digita: "módulo P3.91", "fonte 5V 40A"…).
6. **Contato**: WhatsApp, e-mail e telefone oficiais e o horário de atendimento.
7. **Diferenciais** reais (prazo, garantia, suporte técnico, tempo de mercado) — só os que podem ser comprovados.
8. **Concorrentes** que o dono admira ou quer superar (para pensar em palavras-chave e conteúdo).
9. **Links oficiais**: Instagram, Facebook, YouTube, Google Meu Negócio, Mercado Livre (vão em `sameAs`).
10. **Fotos**: logo em boa resolução, fotos reais de trabalhos/instalações e dos produtos (com `alt` descritivo), e uma imagem para
    compartilhar no WhatsApp/redes (1200×630).
11. **Textos legais**: privacidade, trocas, envio, garantia, termos e "Sobre a empresa" (hoje "em elaboração" — sem eles essas páginas
    não entram no Google).

## 6. Passo a passo do dono, DEPOIS da abertura

Todos os serviços abaixo são grátis. Faça na ordem; o técnico ajuda nos passos de DNS.

**A. Google Search Console** (diz ao Google que o site existe e mostra o que ele achou)
1. Entre em search.google.com/search-console com a conta Google da empresa → *Adicionar propriedade* → **Domínio** → digite `infinityled.com.br`.
2. O Google mostra um texto `google-site-verification=…`. No Cloudflare: *DNS → Registros → Adicionar registro* → tipo **TXT**, nome `@`, conteúdo = o texto copiado → Salvar. Volte ao Search Console e clique **Verificar** (pode levar alguns minutos).
3. Menu *Sitemaps* → digite `sitemap.xml` → Enviar. Deve ficar "Sucesso".
4. Menu *Inspeção de URL* → cole `https://infinityled.com.br/` → *Solicitar indexação*. Repita para `/c` e `/manutencao`.
5. Volte depois de 1–2 semanas em *Páginas*: as indexadas aparecem em verde; as que não, com o motivo.

**B. Bing Webmaster Tools** (Bing e o buscador do Windows/Copilot): em bing.com/webmasters → *Importar do Google Search Console* (1 clique) → confirmar o sitemap.

**C. Perfil da Empresa no Google (Google Meu Negócio)** — é o que faz a loja aparecer no mapa e em "perto de mim":
1. business.google.com → *Adicionar empresa*. Nome exatamente como na loja; categoria principal sugerida: *Loja de componentes eletrônicos* ou *Serviço de reparo de eletrônicos* (o dono escolhe).
2. Se atende em endereço fixo: informe o endereço. Se vai até o cliente: marque *"Atendo clientes no local do cliente"* e liste as **cidades atendidas**. Se não quiser mostrar o endereço, dá para esconder.
3. Telefone/WhatsApp, horário, site (`https://infinityled.com.br`), fotos reais (fachada, bancada, trabalhos), serviços com descrição.
4. Verificação: o Google manda um código por vídeo/ligação/correio. Sem verificar, o perfil não aparece.
5. Peça avaliações a cada cliente satisfeito (link curto do perfil). Responda todas.

**D. Hábitos que fazem diferença** (15 min por semana): cadastrar produto com **nome claro, foto real e descrição** (a descrição vira o texto do Google); nunca apagar produto vendido — desativar; **não mudar o endereço (slug) de um produto/categoria já publicado** (hoje a loja não faz redirecionamento automático; ver §7).

## 7. Conteúdo de busca local — lista priorizada (depende das respostas da §5)

Ordem do que mais traz cliente para menos esforço. Os textos só entram no site depois que o dono confirmar os fatos (cidade, serviços, prazos):

1. **Página de cada serviço**: "conserto/manutenção de painel de LED em *<cidade>*", "troca de módulo de LED", "reposição de pixel/lâmpada", "fonte e placa receptora". Uma página por serviço, com sintomas que o cliente descreve ("painel com linhas apagadas", "cores erradas"), o que a loja faz, prazo e como pedir avaliação (`/manutencao` já é a base).
2. **Texto de cada categoria** (campo *Descrição* da categoria no painel): 2–3 parágrafos reais — para que serve, como escolher (P2.5, P3.9, indoor/outdoor), compatibilidade. Já sai no site e vira o `description` do Google.
3. **Descrição de cada produto** (campos *Descrição curta/SEO* no painel): modelo, pitch, ambiente, compatibilidade; as pessoas buscam pelo código ("MRV208", "P3.91").
4. **Páginas por cidade atendida**, só onde a loja realmente atende: "manutenção de painel de LED em *<cidade>*", com prazo e como é feito o atendimento.
5. **Perguntas frequentes reais** (as que chegam no WhatsApp): "quanto custa consertar um painel de LED?", "como saber qual módulo comprar?".
6. **Casos reais / portfólio** com fotos (hoje não existe fonte no sistema; precisa de PR próprio) e **textos legais** (§5 item 11).
7. **Links e menções**: perfil em diretórios do setor, Instagram/YouTube com link para o site, Mercado Livre apontando para a loja.

## 8. Desempenho (Core Web Vitals) — o que foi verificado

Sem mudar a aparência, só o que se pode afirmar do código:
- Fontes: a loja usa as **fontes do sistema** (nenhum arquivo de fonte para baixar) → não atrasa a primeira imagem/texto.
- Imagem principal do produto: `fetchPriority="high"` e `decoding="async"`; demais fotos da galeria e dos cards: `loading="lazy"`. Cards e galeria têm a proporção da foto reservada (`aspect-[4/3]`): sem pulo de layout enquanto a foto carrega.
- **Fica para depois (de propósito):** trocar `<img>` por `next/image` (redimensionamento/WebP) mexe no carregamento das fotos e precisa de medição real com a loja aberta e fotos reais (Lighthouse/PageSpeed no celular); a ferramenta é `pagespeed.web.dev` com a URL de produção. Fotos enviadas no painel devem ter no máximo ~1600 px de largura e ficar abaixo de 300 KB.

## 9. Mudança de endereço (slug) e redirecionamento 301

Hoje o painel permite mudar o *slug* de um produto, mas **não existe tabela de endereços antigos nem redirecionamento 301**: o endereço antigo passaria a dar 404 e o Google perderia a página. Como resolver bem exige uma tabela nova no banco (migration, com análise de impacto e revisão), **ficou fora deste PR** e vira tarefa própria: guardar o slug anterior de produtos e categorias e responder `301` para o endereço novo. Enquanto isso: **não mudar slug de produto/categoria já publicado**.

## 10. Fora deste PR (de propósito)

- Campos novos na tela **Empresa** para os ganchos da §4 e "texto Sobre/Termos" no painel (mudança visual).
- Redirecionamento 301 de slug antigo (§9) e `next/image` (§8).
- Imagem padrão de compartilhamento (não existe arquivo de marca no repositório; não foi inventada).
- `Review`/`AggregateRating` (não há avaliações reais), `FAQ`, conteúdo editorial/blog e páginas por cidade (dependem das respostas da §5).
- Lighthouse e o *Rich Results Test* (só com a loja aberta e acessível ao Google).

## 11. PR-A (Arq 20) — título, descrição e imagens no sitemap: impacto e rollback

- **O que muda:** só o `<title>`/Open Graph do produto (≤ 60), a descrição curta do produto e a da categoria sem texto, e o `sitemap.xml` (campo de imagens). Sem migration, sem tela, sem banco gravado. Preço, estoque, checkout, pedido, pagamento e acesso não são tocados.
- **Leitura nova (só leitura):** `categoryBrandNames` (nomes de marca de produtos publicados da categoria) e as fotos públicas no `sitemapProducts`. Nada de custo, estoque, margem ou dado de cliente.
- **Falhas consideradas:** nomes que só diferem no fim (indoor × outdoor, 12 × 16 portas, 100 × 1.000 pixels) mantêm o diferencial e nunca repetem título (SKU em último caso); nome sem espaço (corta em 60); título do dono enorme (mantém, só perde o sufixo); descrição do dono perto de 160 (não ganha a frase); categoria sem marca (frase antiga); marca placeholder/`needsReview` (fora); produto sem foto (sem campo); loja fechada (sitemap continua vazio); foto do S3/CDN (URL passa inteira); foto com URL vazia (descartada).
- **Leitura extra por página de produto cortado:** `publishedProductTitleSources` (slug, SKU, nome, título do painel e marca dos produtos publicados — nada de preço, custo ou estoque), só quando o título foi encurtado. A lista fica **60 s em cache na memória do processo** (PR-M, M4 da revisão do #194): só leitura bem-sucedida entra, erro não é guardado; renomear um produto vale na checagem de título repetido em até 1 minuto (o título em si sempre sai do nome atual).
- **Risco:** o Google pode reescrever o título por conta própria (é normal) e a mudança só aparece depois do próximo rastreamento. Nada é irreversível.
- **Rollback:** reverter o commit do PR (volta ao título/descrição/sitemap de antes). Não há dado a desfazer.

## 12. PR-M (Arq 20) — página de Manutenção: descrição, cache de títulos e (retirada) migalha

- **O que muda:** descrição da `/manutencao` em até 155:
  "Manutenção de painel de LED em todas as cidades, conforme a agenda: diagnóstico em poucas horas depois que o painel chega e 90 dias de garantia no serviço." — só fatos que a própria página já afirma
  (`config/maintenance-page.ts`). **Não** diz "no local", "presencial", prazo de reparo, preço, "7 dias" nem certificado: o texto sobre atendimento presencial espera a resposta do dono (preventiva, reparo avulso ou os dois).
  A lista de títulos publicados ganha cache de 60 s (§11). ~~`BreadcrumbList` Início › Manutenção~~: **retirada** no PR seguinte (r195 M1): a página não desenha migalha e o Google pede que o dado estruturado reflita o que está visível; página de 1º nível não perde nada (o resultado já mostra `infinityled.com.br › manutencao`).
  Título e descrição ficam em `MAINTENANCE_SEO` (`config/maintenance-page.ts`), a mesma fonte da página e dos testes (que agora testam o resultado de `pageMetadata`, não o texto do código). A descrição passa a dizer "90 dias de garantia **no serviço**" (r195 B1), como a página.
- **Título encurtado com o "sim" do dono (01/11/2026):** de "Manutenção de painéis de LED — diagnóstico em horas depois que o painel chega" (**99 caracteres renderizados**: 77 + o sufixo " | Infinity Technology"; o Google corta) para **"Manutenção de LED: diagnóstico depois que o painel chega"** (**56, absoluto, sem sufixo**). Na primeira tentativa (66 caracteres) a revisão do #204 mostrou que o título renderizado ainda tinha 88; por isso o 56 e o teste agora mede o título final. "Painel de LED" por extenso fica na descrição e no restante da página. A frase "depois que o painel chega" é a decisão D-10 do dono e continua exigida por teste (`seo.service.test.ts` e `maintenance-jsonld.test.ts`).
- **Fora deste PR:** o bloco "Precisa de ajuda para instalar ou consertar?" nas páginas de produto e categoria (toca `product-view`/vitrine do Arq 18) e os guias (PR-D, com captura para o "sim").
- **Impacto e rollback:** só `<head>` e JSON-LD de uma página e uma leitura com cache; sem migration, sem tela, sem banco gravado. Reverter o commit volta ao título/descrição anteriores.

## 13. Dados da empresa no Google (Arq 20, PR-E1) — endereço, cidade/UF, onde atende e links oficiais

- **Decisões do dono (chat, 01/11/2026):** o endereço completo **pode ficar público** ("pode ser o endereço da minha casa mesmo" — o dono sabe que é residencial e aceitou); cidade/UF **São Paulo/SP**; manutenção presencial em todo o Brasil, polo em São Paulo; links oficiais: Instagram (`https://www.instagram.com/led_infinity`) e a lista da loja no Mercado Livre (`https://lista.mercadolivre.com.br/_CustId_2966784249`). (Antes disso, no mesmo dia, ele chegou a preferir tirar a rua; vale a última resposta, e a chave abaixo volta atrás em uma linha.)
- **O que muda:** `config/seo-business.ts` (revisado em PR, **sem tela**: um `sameAs` falso seria golpe em nome da loja). O JSON-LD `Organization` (rodapé de todas as páginas) passa a levar `addressLocality: São Paulo`, `addressRegion: SP`, `areaServed: Brasil` e `sameAs` com os dois links (https, sem rastreio). Com `publishStreetAddress: true` e cidade, a empresa passa a ser `LocalBusiness` com a rua do painel *Empresa* (`store.address`). As configurações `seo.*` do painel, se reais, valem mais.
- **Atenção (efeito de ser `LocalBusiness`):** o Google pode tratar a casa como "local de negócio" (mapa, Perfil da Empresa). No Perfil da Empresa o dono ainda pode **ocultar o endereço** e atender como "negócio com área de atendimento" (guia, `GUIA_MERCHANT_CENTER.md` passo 1). Dado pessoal: o endereço já é público na Receita (CNPJ) e nas páginas de políticas; este PR o repete no dado estruturado.
- **Impacto e falhas:** só `<head>`/JSON-LD; sem migration, sem tela, sem preço/estoque/acesso. Link `http`/`javascript:` na config não sai (filtro https). Painel com `seo.*` real sobrescreve a config. Sem endereço no painel ou sem cidade → `Organization`. Prova de que os testes falham antes: `docs/evidence/seo-negocio/before.vitest.log`.
- **Rollback:** reverter o commit, ou `publishStreetAddress: false` (volta a `Organization` sem a rua **e sem o CEP** do painel).
- **Risco aceito: R-192** (`RISK_REGISTER.md`): endereço residencial público, aceito pelo dono em 01/11/2026 ("pode ser o endereço da minha casa mesmo").
- **Ajustes da revisão r207:** `Organization` e o `provider` do `Service` da manutenção ganham o mesmo `@id` (`/#organization`); `sameAs` do painel só aceita https sem usuário/senha e perde `?` e `#`; teste de injeção `</script>` no `JsonLd`; fixtures com endereço fictício ("Rua Exemplo, 100"). O link do Mercado Livre é uma página de listagem do vendedor, não um perfil: funciona, mas é mais frágil (trocar quando houver o perfil).

## 14. SEO da página de Manutenção — título e descrição novos, /manutencao/trabalhos (Arq 41, 17/11/2026)

Aprovado pelo dono ("sim, pode aplicar", via Coordenação 10).
- **Título (absoluto, sem duplicar a marca):** "Manutenção e conserto de painel de LED com garantia | Infinity LED". **Descrição (149):** "Conserto e manutenção de painel e telão de LED: pontos apagados, cores erradas, linhas e módulos. Relatório técnico e 90 dias de garantia no serviço." Entram os termos que as pessoas buscam (conserto, telão de LED); os sintomas citados existem na página.
- **Dois desvios conscientes do texto proposto (verdade e regra do repositório):** (1) a descrição proposta tinha 158 caracteres (limite 155) e dizia "diagnóstico rápido" e "90 dias de garantia" soltos — o que o dono confirmou é "diagnóstico em poucas horas **depois que o painel chega**" e "90 dias de garantia **no serviço**" (§12, r195 B1); a descrição ficou com "relatório técnico e 90 dias de garantia no serviço" e o prazo do diagnóstico continua na página, nos passos e no JSON-LD (que perdeu o lugar no título, decisão D-10 do dono de 01/11). (2) O título tem **66** caracteres, 6 acima do `TITLE_MAX` (60) da loja (§12 lembra o corte do Google na revisão do #204): fica como o dono aprovou, travado por teste (≤ 66) para não crescer; se quiser caber em 60, "Conserto de painel de LED com garantia | Infinity LED" tem 52.
- **Texto da página e JSON-LD:** o rótulo acima do H1 passa a "Conserto e assistência técnica"; a descrição do `Service` (JSON-LD) passa a "Conserto e manutenção de painéis e telões de LED, com assistência técnica…". O H1, o `serviceType` e o resto não mudam.
- **`/manutencao/trabalhos`** (sem slug) era 404: agora redireciona **308 permanente** para `/trabalhos` (a lista pública, link do breadcrumb dos trabalhos). Fora do sitemap. Dado do painel (título "P3.9" com endereço "p5-0") não foi tocado: o endereço indexado fica.
- **Impacto e rollback:** só `<head>`, JSON-LD, um rótulo e uma rota de redirecionamento; sem migration, sem dado, sem dinheiro/acesso. Reverter o commit volta ao título anterior e ao 404.

## 15. Busca por manutenção: São Paulo, telão e o que é consertado (Arq 43, 29/11/2026)

Pedido do dono: aparecer também para quem busca **manutenção/conserto** de painel de LED. Proposta aprovada por ele em 29/11 ("sim aos ajustes, pode escrever São Paulo"). Medição de antes (site no ar): `/manutencao` não dizia "São Paulo" nem "telão" no texto; categorias de insumos/kits sem texto; título do trabalho de conserto sem "reparo"/"LED"; links para o serviço sem o nome do serviço. Antes/depois em `coordenacao\portfolio\2026-11-29-seo-manutencao`.

**Confirmado pelo dono (29/11, pela coordenação):** base em São Paulo; faz troca de **fonte**, troca e configuração de **receiving card**, **telão de evento**, **letreiro de LED** e painel **de outra marca ou comprado em outro lugar**; o trabalho da esfera foi no **Museu do Amanhã e no Rock in Rio**; pode citar Coca-Cola e Nestlé; já tem Perfil da Empresa no Google.

**2ª rodada do dono (29/11):** **vai até o local consertar** (não só na preventiva), na **cidade de São Paulo** (só a capital: nada de "Grande São Paulo" nem outras cidades); continua valendo o diagnóstico em poucas horas depois que o painel chega, o prazo do reparo no orçamento, os 90 dias de garantia no serviço, os 4 anos e a busca com frete do cliente. Na `/manutencao` entram: etiqueta e item do reparo avulso "Conserto no local na cidade de São Paulo", uma frase no passo "O painel chega" e em duas perguntas, e a descrição do `Service`. Preço da visita: não informado, nada publicado sobre ele.

**Textos do painel (o PR não grava no banco):** Sobre e Garantia dizem "visita no local" sem cidade; o texto pronto, com "na cidade de São Paulo", foi entregue ao dono para colar (Painel › Políticas). Os pacotes da preventiva ("Visita no local", Painel › Pacotes) não dizem cidade: a visita no local é só na capital (coordenação, 29/11), então o texto pronto dos pacotes também foi entregue ao dono.

**Consistência de nome e endereço (NAP) com o Perfil da Empresa confirmado no Google (29/11):** nome "Infinity Led" × site "Infinity LED" (só maiúsculas) e endereço iguais (muda só a pontuação). Telefone do perfil não foi informado: conferir. No JSON-LD, `streetAddress` repete bairro/cidade/CEP e não há `postalCode` separado (é o texto de `store.address`; não é divergência). Há um perfil duplicado marcado pelo Google como "Cópia". `sameAs` do perfil: só quando vier o link fixo.

**O que muda**
- `/manutencao`: título "Manutenção e conserto de painel de LED em São Paulo" (51; r240: sem " | Infinity LED", que levava a 66 e era cortado — teto travado em 60; "com garantia" saiu e **a garantia segue na descrição** e na página); descrição (139) com "telão" e "São Paulo"; rótulo, H1, primeira frase, etiqueta "Conserto no local na cidade de São Paulo" (a de "todas as cidades, conforme a agenda" fica como era); título da seção de sintomas; seção nova **"O que a gente conserta"**; 4 perguntas ajustadas/novas (a mesma lista vira o `FAQPage`).
- `Service` (JSON-LD): `areaServed` passa a ser a cidade da base (`seoBusiness.locality`) **e** Brasil; descrição cita São Paulo.
- Revisão r240 (aprovado com ressalvas 0/0/3/4), aplicada no mesmo PR: (M1) cartões de pixel/LED e de módulo **saíram** de "O que a gente conserta" — os cartões não existiam antes do PR (a troca de LEDs e módulos só aparecia nos pacotes da preventiva) e voltam com o "sim" do dono; (M2) FAQ, passo "O painel chega" e `Service` dizem que o conserto no local é **só** na cidade de São Paulo e que nas outras cidades o painel é enviado ou buscado (frete do cliente); (M3) a pergunta sobre vender a peça não lista mais o que a loja tem; (baixas) título ≤ 60, teto no título dos trabalhos e `areaServed` do `Service` pela mesma fonte do `Organization` (`businessLocality`: o painel vence). O texto do link para o serviço varia de propósito ("como funciona" × "em São Paulo" em `/trabalhos`).
- **30/11 (Arq 43b, PR seguinte ao #240):** o dono confirmou ("sim, troco LED, pixel e módulo no conserto"): os cartões "Pixels e LEDs apagados" e "Módulos" **voltaram** (5 cartões). Também a baixa da r240-b: comentário do `MAINTENANCE_SEO` e nome do teste de título/descrição não falam mais da visita como não confirmada. Só texto de uma seção; sem banco, sem risco novo; rollback = reverter o PR.
- Trabalhos: título do tipo Reparo/manutenção ganha "reparo/manutenção de painel de LED" (instalação continua "antes e depois"); descrição sem o "Reparo. Problema:" repetido; link "Manutenção de painel de LED" no caso, em `/trabalhos` e na página inicial.
- Categorias `insumos-manutencao` e `kits-manutencao`: texto curto **abaixo** dos produtos (não no topo: no celular o foco são os produtos, pedido do dono de 19/11) com link para o serviço, e descrição própria no Google. Se o banco tiver `description`/`seoDescription`, ela vence o padrão do código (`config/category-service.ts`); a frase com o link aparece de qualquer forma.

**Fora de propósito:** `BreadcrumbList` na `/manutencao` (a proposta citava; **não** entrou porque a página não desenha trilha — r195 M1, §12); página/JSON-LD/feed de **produto** (Merchant Center em análise); páginas por cidade; `sameAs` com o Perfil da Empresa (falta o link); medição de pedido de manutenção para anúncios.

**Impacto:** só texto, `<head>`, JSON-LD de serviço e links em páginas públicas. Sem migration, sem escrita no banco, sem preço, estoque, pedido, pagamento, acesso ou dado pessoal; sem risco novo. Textos de Sobre, Garantia e dos Trabalhos são do painel e **não** são alterados pelo PR (o texto do caso do globo é entregue pronto para o dono colar). O Google pode levar semanas para reler e pode reescrever título e resumo; posição não é garantida.

**Rollback:** `git revert` do merge e novo deploy; volta exatamente ao texto anterior. Nada para desfazer no banco.
