# Foto do produto na prévia do WhatsApp (Arquiteto 50)

> [Índice da documentação](../README.md) › **Funcionalidades** · relacionado: [FOTOS_LEVES.md](FOTOS_LEVES.md), [SEO.md](SEO.md)

Pedido do dono, 19/12/2026: "na hora de compartilhar o link dos produtos em específico eu queria que a imagem do próprio produto ficasse, por exemplo compartilhar por whats".

**Estado (20/12/2026): no ar** (#249, produção `9fff0877`, desde 14h46 BRT). As 81 fotos já foram preparadas (81 variantes `og`, 0 falhas), e 3 produtos foram conferidos de fora: JPEG 1200×630 com menos de 300 KB, mais o opengraph.xyz. **Ainda não conferido:** o envio real no WhatsApp (usar um link ainda não compartilhado, porque os já enviados guardam a prévia antiga) e o Depurador do Facebook, que pede login.

## Diagnóstico
A página `/p/<slug>` já tinha `og:image`/`twitter:image` com a foto do produto, mas era o **ORIGINAL** (`/uploads/products/<id>/<uuid>.png`), um PNG de até **1,87 MB**. O WhatsApp só mostra a imagem da prévia
quando ela é leve (limite prático ~300 KB); com a foto pesada, a prévia saía sem foto. Facebook, Telegram e X também preferem ~1200×630.

## O que muda
- `og:image` e `twitter:image` do **produto** passam a apontar para uma versão **JPEG 1200×630 (≤ 300 KB)** da foto principal: `https://<loja>/fotos/v1/og/products/<id>/<arquivo>` (URL absoluta, pública, sem cookie, `Cache-Control: public, max-age=31536000, immutable`).
  `og:image:width`=1200, `og:image:height`=630, `og:image:type`=`image/jpeg` (valores fixos, porque a imagem sempre sai 1200×630).
- **Mesma rota e mesmo pipeline das fotos leves** (`/fotos/<versão>/<largura>/…`): a "largura" `og` é um tamanho a mais da lista fixa (`config/photo-variants.ts` → `share`). Mesmas travas: caminho validado (`paths.ts`), `realpath`, 1 conversão por vez, 8 s de teto, escrita atômica, `sharp` carregado só na hora; erro/lentidão = o ORIGINAL (status quo: nunca imagem quebrada).
- A foto inteira cabe na caixa 1200×630 (`fit: contain`) sobre **fundo branco**: o produto nunca é cortado. JPEG (o WebP tem suporte irregular nas prévias do WhatsApp). Qualidade desce em degraus (82→32) até caber em **300.000 bytes**; se nem a mais baixa couber (foto absurda), devolve o original (como hoje) e registra `[fotos] foto de compartilhamento acima do limite`.
- Cache em disco: `<UPLOAD_DIR>/_variantes/v1/og/products/<id>/<arquivo>.jpg` (regenerável, como as outras variantes).
- **Sem foto própria** (ou foto fora do armazenamento local, ex.: URL de CDN, ou interruptor `photoVariants.enabled=false`): continua o comportamento anterior (original / `DEFAULT_OG_IMAGE` = `/brand/og-infinity.png`, 33 KB, já abaixo de 300 KB).
- **NÃO mudam**: feed do Google, JSON-LD (campo `image` continuava o original; desde 01/01/2027 ele JSON-LD do produto e as imagens do mapa do site levam, EM PRIMEIRO, a foto quadrada `/fotos/v1/sq/…` (as originais seguem depois): ver [`FOTO_QUADRADA_NO_GOOGLE.md`](FOTO_QUADRADA_NO_GOOGLE.md). Feed do Google e `og:image` não mudaram.), sitemap, a página, `product_images.url`, os arquivos originais e o upload. Categoria, home e institucionais seguem com `og-infinity.png`.
- Sem migration, sem banco, sem variável de ambiente nova.

## Análise de impacto
| Item | Impacto |
|---|---|
| Dinheiro, pedido, estoque, acesso, dados pessoais | **Nenhum.** Rota pública já existente, sem login, só leitura de foto pública. |
| Disco | 1 JPEG (~50–250 KB) por foto, em `_variantes` (apagável a qualquer hora). |
| CPU (KVM 2) | 1ª visita de cada foto: ~0,2–0,6 s de CPU na fila única (a mesma de `/fotos`). Crawlers que chegam juntos dividem UMA conversão. |
| SEO | Só o `og:image`/`twitter:image` muda; JSON-LD, feed e sitemap intocados (testes garantem). |
| Merchant Center | Nada muda no feed nem no JSON-LD. |

## Cenários de falha
Conversão lenta, fila cheia ou erro → ORIGINAL com `max-age=60` (não fica preso 1 ano no Cloudflare). Foto corrompida → original. Foto que não cabe em 300 KB → original. Duas pessoas compartilhando ao mesmo tempo → uma só conversão. Pasta `_variantes` apagada → regenera. Original trocado → refaz (mtime). Caminho com `..`, `_variantes`, SVG, URL externa → 404 (mesma validação). Bot sem cookie → 200 (não há middleware em `/fotos`).
**Atenção (WhatsApp guarda a prévia):** se a 1ª visita do robô caísse no fallback (original pesado), o WhatsApp lembra "sem foto" para aquele link por um bom tempo. Por isso o aquecimento (`photo-variants-warmup.ts`, agora inclui `og`) deve rodar logo após o deploy, antes do dono compartilhar.

## Rollback
1. `photoVariants.enabled = false` em `config/photo-variants.ts` + deploy: `og:image` volta ao original (e a rota devolve o original).
2. Ou reverter o PR (só código e docs). `rm -rf <uploads>/_variantes/v1/og` é opcional. Nenhum dado a desfazer.

## Passo a passo para o Arq 35 (depois da instalação, só com autorização do dono)
1. `curl -sI https://infinityled.com.br/fotos/v1/og/products/<id>/<arquivo>` → `200`, `content-type: image/jpeg`, `cache-control: public, max-age=31536000, immutable`, `content-length` ≤ 300000. 2º `curl -sI`: `cf-cache-status: HIT`.
2. Aquecer (ensaio sem `--run`, depois com `--run`; repetir depois de cadastrar vários produtos novos, r249 B5): `… worker pnpm exec tsx scripts/ops/photo-variants-warmup.ts --width og --run` (comandos completos em FOTOS_LEVES.md, runbook, passo 3).
3. Conferir o HTML: `curl -s https://infinityled.com.br/p/<slug> | grep -o '<meta[^>]*image[^>]*>'` → as metas (`og:image`, `og:image:width` 1200, `og:image:height` 630, `og:image:type` image/jpeg) e `twitter:image` com a mesma URL `/fotos/v1/og/...`.
4. Validadores públicos (colar a URL do produto): opengraph.xyz e o Depurador de Compartilhamento do Facebook (developers.facebook.com/tools/debug → "Buscar novamente"). Deve aparecer a foto do produto com 1200×630. No WhatsApp: mandar o link a si mesmo (um link novo; links já compartilhados antes ficam em cache no aparelho).
5. Atenção: se `SEARCH_INDEXING` estiver desligado, o `robots.txt` diz `Disallow: /`; o WhatsApp ignora, mas o Facebook/Telegram podem respeitar. Isso é da abertura aos buscadores, fora deste PR.

## Testes
`src/modules/photo-variants/__tests__/{paths,service,route,share}.test.ts` (JPEG ≤ 300 KB, 1200×630, sem cortar, foto pequena/transparente/ruidosa, cache, fallback, interruptor), `src/modules/seo/__tests__/seo.service.test.ts` (URL, dimensões, tipo; JSON-LD no original), `src/components/store/__tests__/photo-srcset.test.ts` (feed/JSON-LD/sitemap continuam sem variantes).
Evidência de "teste antes": `docs/evidence/arq50-foto-compartilhar/before.txt` (falha no código antigo) e `after.txt` (passa); 3 fotos reais em `evidencia-3-produtos.json`.

## Pendências anotadas (revisão r249, BAIXA — não bloqueiam o merge)
- **B3:** falha de conversão não fica em cache, então cada pedido tenta de novo. Para o `og`, o pior caso são 6 codificações. Sugestão (pós-lançamento): cache negativo curto por `spec:rel`.
- **B4:** a URL `og` termina em `.png` e a resposta é JPEG. No fallback, as metas declaram JPEG 1200×630 sobre o original. Ao subir para `v2`, considerar o sufixo `.jpg`.
- **B5:** foto cadastrada depois do aquecimento depende da conversão no 1º acesso do robô. Depois de cadastrar vários produtos, rodar o aquecimento `--width og --run`; no pós-lançamento, gerar o `og` no upload.
- **B9:** as metas `og:image:width/height/type` são testadas no objeto `Metadata`, não no HTML renderizado. O passo 3 do roteiro confere em produção.
