# Vídeo na página do produto (Arq 52, PR 2 — 22/12/2026)

> [Índice da documentação](../README.md) › Funcionalidades › **Vídeo no produto**

**O que é.** O dono pode subir de **1 a 3 vídeos** por produto no painel (aba **Fotos → Vídeos**). Na loja, o vídeo entra **na galeria, depois de todas as fotos**: aparece como miniatura com ▶ e, quando a pessoa a escolhe, **toca sozinho e sem som** pelas mesmas regras do componente `ScrollVideo` ([GUIA_VIDEO_AO_ROLAR.md](GUIA_VIDEO_AO_ROLAR.md)): 1 por vez no celular, só a capa + ▶ com internet fraca/economia de dados/"reduzir movimento"/iPhone em Baixa energia, 3 repetições, botão **Pausar**.

**Regras que não mudam (pedido da coordenação, brief `videos-produto.md`).** Preço, JSON-LD de preço, feed do Google (Merchant Center em análise), LCP da 1ª foto e checkout ficam **idênticos**. O vídeo **nunca é a 1ª mídia nem o LCP**: a 1ª foto continua sendo a mostrada e a que tem `fetchpriority=high`; o `<video>` nem entra na página até alguém escolher a miniatura.

## 1. Desenho (por que uma tabela nova)
`product_images` só tem `url/alt/ordem` e é lida por ~10 lugares (feed do Google, JSON-LD, vitrines, OG, Mercado Livre…). Se o vídeo entrasse ali, **entraria em todos**. Por isso:

- **Tabela nova `product_videos`** (migration `20261222120000_product_videos`, **só aditiva**: `CREATE TABLE`; nada existente é lido, apagado ou reescrito). Molde: `portfolio_media`.
- **Arquivo e capa no armazenamento PRIVADO** (`product-videos/<produto>/<uuid>.mp4|jpg|png|webp`, chave gerada no servidor, a tela nunca vê a chave). **Mesma raiz do disco privado dos Projetos**, portanto o mesmo backup/volume (R-04) já cobre.
- **Rota pública** `GET /produto-video/<id>` (e `?v=capa&c=<rev>`): só devolve se o **produto está publicado** (`status=active` e não excluído — a mesma regra da página). Responde com `Range` (206; o Safari do iPhone só toca assim), `nosniff`, `Content-Security-Policy ... sandbox`. Cache do **arquivo de vídeo: 1 dia** (o id é novo a cada envio; mesma decisão de 21/12 dos Projetos, vigilância `V-video-cache`); **capa: 1 hora**.
- **Rota de envio** `POST /api/painel/produtos/<id>/videos`, **fora de `/admin/*`** (o middleware do painel corta o corpo em 10 MB). Defesas na ordem: mesma origem (CSRF) → tamanho declarado → `products.write` → multipart → limite por pessoa (30 / 10 min) → produto existe → tamanho real → tipo pelo CONTEÚDO e limpeza → serviço (trava, tetos, nada órfão).
- **Validação = a mesma dos Projetos** (`validatePortfolioFile` via `validateProductVideo`): MP4/H.264 **não fragmentado**, sem som, sem metadados/GPS, até **20 MB e 60 s**, capa obrigatória (foto JPG/PNG/WebP até 2 MB). Foto enviada como vídeo é recusada ("para foto use a área de fotos"). Nenhuma regra foi copiada.
- **Painel:** aba Fotos → seção **Vídeos** (prévia com a capa, descrição, ↑/↓, Remover, envio por botão ou arrastando). A capa sai sozinha (`autoPoster`); se o navegador não conseguir, o dono escolhe o quadro (`PosterPicker`) antes de enviar. Ações (`removeVideoAction`, `moveVideoAction`, `updateVideoAltAction`) em `produtos/actions.ts` (regra B14: só ali), classificadas como apresentação no `ACTION_IMPACT`.
- **Galeria** (`product-gallery.tsx`): `videos` entram **depois** das fotos; miniatura = capa com ▶ e nome acessível "Vídeo 1 de 2: <descrição>"; ao escolher, monta o `ScrollVideo` (`fit="contain"`) no lugar da foto; **sem botão de ampliar por cima**, e a ampliação (`PhotoViewer`) só vê fotos. Sem nenhuma foto, o vídeo **não aparece**.
- **Leitura da página:** `publicProductVideos(slug)` em `product-videos.public-repo.ts`, chamada **à parte** em `p/[slug]/page.tsx` (`.catch(() => [])`: se falhar, a galeria fica só com fotos). `productPageView`, `catalog.service`, SEO, feed e JSON-LD **não foram tocados**.
- **Sem JSON-LD `VideoObject`** (de propósito: JSON-LD idêntico).

## 2. Análise de impacto (alto risco: banco novo + arquivos)
| Pergunta | Resposta |
|---|---|
| **FK `product_id`** | `ON DELETE RESTRICT`. O app **nunca apaga produto** (só arquiva: `status`/`deletedAt`); um `DELETE` manual com vídeo **falha alto** em vez de largar arquivo para trás (testado). Arquivar tira o vídeo da loja **na hora** (a leitura exige `publicWhere`). |
| **Arquivos órfãos** | Gravar: arquivo primeiro, linha depois, sob trava; se o banco recusar, o arquivo sai (testado). Remover: **primeiro o banco** (linha + auditoria `product.video.remove` com as chaves, na mesma transação; falhou = nada muda, testado); **só depois do commit** os arquivos saem do disco (3 tentativas cada). O que sobrar vira auditoria `product.video.file_pending` com a chave para limpeza manual + aviso no painel (testado). (r257 V-2) |
| **Limites** | **3 vídeos por produto** (serviço) e **1 GB** no total de vídeos de produto (serviço); 20 MB/60 s/capa 2 MB também **no banco** (CHECK, 2ª barreira, testado). Chave fora do molde, `alt` vazio e duração 0 são recusados pelo banco. |
| **Concorrência** | Trava `FOR UPDATE` na linha do produto + fila (`pg_advisory_xact_lock`) para o teto de espaço; dois envios juntos não passam do teto. |
| **Permissão** | `products.write` no serviço, na rota de envio e na rota de prévia do painel; a rota pública não usa sessão. |
| **Auditoria** | `product.video.add / remove / update / reorder / file_pending` (entidade `product`). |
| **Cache** | Vídeo: `public, max-age=86400` (1 dia). Arquivar o produto: some da origem na hora; some do navegador de quem já viu em até 1 dia (a mesma regra aceita para os Projetos; não vira R-xx). |
| **Privacidade** | O vídeo é do dono (produto, não pessoa). O guia diz: sem rosto de cliente, sem preço/"frete grátis"/telefone no vídeo. Sem a confirmação de privacidade dos Projetos (não há dado de cliente aqui). |

### 2.1 Prova de que feed, JSON-LD, OG, preço, vitrines e Mercado Livre ficam idênticos
1. **Teste de banco** (`tests/db/product-videos.test.ts`, "PROVA DE IDENTIDADE"): para um produto publicado com preço, estoque e foto, compara **byte a byte** (JSON) o **feed do Google (XML)**, o **JSON-LD** (`productJsonLd` com a oferta e as avaliações), os **metadados/OG** (`productMetadata`), o **DTO da página** (`productPageView`, que inclui preço e `images`), a **listagem do catálogo** (`browseCatalog`), o **início** (`homeData`) e os **relacionados** — **antes**, **com 3 vídeos** e **depois de remover**. Os três instantâneos são iguais (passa).
2. **Teste de isolamento** (`src/modules/product-videos/__tests__/isolation.test.ts`): só 12 arquivos conhecidos importam o módulo ou usam a tabela; **nenhum** arquivo de `modules/{seo,catalog,pricing,cart,orders,checkout,payments,search,inventory,shipping}` nem de `integrations/` (onde mora o Mercado Livre) a menciona. Se alguém ligar isso um dia, o teste quebra e a mudança passa por revisão.
3. O Mercado Livre e o sitemap não leem `product_videos`: não há importação nem consulta (item 2).

## 3. Como preparar o arquivo
Igual ao dos Projetos: [GUIA_VIDEO_AO_ROLAR.md](GUIA_VIDEO_AO_ROLAR.md) (MP4/H.264, 540 px, ~1 Mbps, 6–15 s, sem som, faststart). O servidor **não converte** (sem ffmpeg na VPS).

## 4. Testes
- `tests/db/product-videos.test.ts` (16): serviço (enviar, permissão, teto por produto e total, nada órfão, descrição/ordem, remover com falha de disco e de banco, FK RESTRICT, CHECKs), leitura pública (ativo/rascunho/arquivado, slug estranho), rota pública (206, cache, cabeçalhos), rota de envio (defesas e recusas) e a **prova de identidade**.
- `src/components/store/product/__tests__/product-gallery-video.test.ts` (4): ordem fotos → vídeos, 1ª foto continua principal, sem foto não há vídeo, garantias do código.
- `src/modules/product-videos/__tests__/isolation.test.ts` (4).
- **Não testado:** iPhone real (Baixa energia), rede lenta real, vídeo real convertido no HandBrake, E2E do Playwright em CI (o que rodei localmente está no corpo do PR).

## 5. Rollback
1. **Esconder tudo agora, sem tocar no banco:** remover os vídeos no painel (cada um) ou reverter o PR (o app antigo ignora a tabela).
2. **Voltar o código a um commit anterior à migration:** `docs/rollback/20261222120000_product_videos.down.sql` (`DROP TABLE product_videos` + apaga a linha em `_prisma_migrations`; só mexe na tabela nova, nenhum dado antigo muda; ida, volta e ida ensaiadas em `docs/evidence/arq52-video-produto/rollback.txt`, r257 V-1). Os **arquivos** (`product-videos/...` no disco privado) **não** são apagados por esse arquivo: ficam sem uso; apague à mão depois de conferir. Passo a passo no cabeçalho do `.down.sql`.
3. Nenhum preço, estoque, pedido ou foto é tocado em nenhum dos dois caminhos.

## 6. O que fica de fora (de propósito)
`VideoObject` no JSON-LD; vídeo no feed do Google; vídeo na vitrine/cartão do produto; trocar a capa de um vídeo já enviado (remover e enviar de novo); conversão de vídeo no servidor.
