# Fotos leves: a loja serve versões WebP reduzidas das fotos de produto (Arquiteto 42)

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono, 20/11/2026: "sim, pode otimizar as fotos". Motivo: as fotos reais dos produtos são PNG de 1,4 a 2,8 MB servidos inteiros; no celular 390 o site no ar
baixava **4,9 MB de imagens na 1ª tela da home, 25,2 MB no catálogo e 3,5 MB na página de um produto** (`coordenacao\portfolio\2026-11-20-fotos-leves\antes\`).
Decisões (coordenação, 20/11): Opção C; `sharp` 0.35.4 como dependência direta (mesma versão que já estava no lockfile via Next); só WebP; OG, JSON-LD, feed e sitemap
continuam no original (**mudou em 01/01/2027**: Desde 01/01/2027 (Arq 43, pedido do dono) o JSON-LD do produto e as imagens do mapa do site levam, EM PRIMEIRO, a foto quadrada `/fotos/v1/sq/…` (as originais seguem depois): ver [`FOTO_QUADRADA_NO_GOOGLE.md`](FOTO_QUADRADA_NO_GOOGLE.md). Feed do Google e `og:image` não mudaram.). **Sem migration, sem mudar dado cadastrado, sem tocar no upload.**
**Exceção (Arq 50, 19/12/2026):** o Open Graph/Twitter do **produto** (prévia do WhatsApp) passou a usar o tamanho `og` desta mesma rota (JPEG 1200×630, ≤ 300 KB): ver [`FOTO_NO_COMPARTILHAMENTO.md`](FOTO_NO_COMPARTILHAMENTO.md). Feed continua no original; JSON-LD e mapa do site (01/01/2027) levam a foto quadrada em primeiro: [`FOTO_QUADRADA_NO_GOOGLE.md`](FOTO_QUADRADA_NO_GOOGLE.md).

## Como funciona
- Nova rota pública `GET /fotos/<versão>/<largura>/products/<produtoId>/<arquivo>` (ex.: `/fotos/v1/480/products/…`) (`src/app/fotos/[v]/[w]/[...path]/route.ts`). Na 1ª visita converte o ORIGINAL para WebP na largura pedida
  (`src/modules/photo-variants/service.ts`, sharp), grava em `<UPLOAD_DIR>/_variantes/v1/<largura>/products/<produtoId>/<arquivo>.webp` (volume `uploads` da VPS) e responde; da 2ª em diante só lê o arquivo.
- A loja exibe com `srcset`/`sizes` (`src/components/store/photo-srcset.ts`): cartão de produto (home, catálogo, relacionados, busca: 320/480/640), foto principal da página do produto (480–1280),
  ampliar (1280 só enquanto NÃO está aproximado; ao aproximar volta o ORIGINAL, para não perder o detalhe das marcações — r239 M2), miniaturas e sugestões da busca (320). O `src` continua sendo o ORIGINAL: se a variante falhar, o `SafeImg` tenta o original antes de mostrar a ilustração.
- Larguras fixas em `config/photo-variants.ts`: 320, 480, 640, 960, 1280 (qualquer outra = 404). **Versão na URL** (`v1`, r239 B2): ao mudar `quality`, as larguras, as opções ou a versão do sharp, suba `photoVariants.version` (v2): as URLs novas furam o cache de 1 ano do navegador e do Cloudflare e a pasta antiga pode ser apagada. Versão diferente da atual = 404. Não use query string (o robots bloqueia `/*?*`). **Interruptor `photoVariants.enabled`** (mesmo arquivo): `false` = a loja volta a exibir só os originais
  (o `srcset` some e a rota passa a devolver o original, sem converter).
- Os originais e `product_images.url` NUNCA mudam. Feed do Google (`merchant-feed.ts`) lê o original; JSON-LD e sitemap (`seo.service.ts`) leem o original e, desde 01/01/2027, põem a quadrada `sq` em primeiro (teste estático em `photo-srcset.test.ts` garante que não
  importam as variantes; o `seo.service.ts` só pode usar `share-image` e só no `productMetadata`). Importante enquanto o Merchant está em nova análise ("Deturpação", até cerca de 25/11).

## Segurança (rota pública que lê do disco)
Tudo recusa por padrão (`paths.ts`, `service.ts`; testes `paths.test.ts`, `service.test.ts`, `route.test.ts`):
- caminho só `products/<pasta>/<arquivo>.png|jpg|jpeg|webp` (ou `partners/<pasta>/<arquivo>…`, a logo do parceiro — Arq 51 PR 2, LINK_PARCEIRO.md §14; nenhuma outra pasta) com letras, números, `.`, `-`, `_`; nunca `..`, `%2e%2e`, barra invertida, caminho absoluto, `C:`, NUL, espaço, segmento que comece com `.` ou `_`;
- `_variantes` não pode ser lido como original e nunca gera variante de variante (segmento com `_` é recusado; o resolvido nunca cai dentro da pasta de variantes);
- `realpath` do original: atalho (symlink ou junction) para fora da pasta de uploads ou para dentro de `_variantes` = 404; só arquivo comum;
- largura só da lista; nunca URL externa (sem SSRF); SVG não existe (extensão fora da lista);
- **1** conversão por vez (a KVM 2 tem 2 vCPU; a outra fica para o Next e o Postgres; `sharp.concurrency(1)`), espera + conversão limitadas a 8 s (depois disso, o original, com log `[fotos] tempo esgotado`); original acima de 20 MB ou de 40 milhões de pixels não é convertido (devolve o original);
- escrita atômica no cache (arquivo temporário + `rename`): dois pedidos iguais ao mesmo tempo (ou dois processos) nunca deixam arquivo pela metade; pedidos iguais no mesmo processo dividem UMA conversão;
- erro de conversão/disco = o original (nunca imagem quebrada), com log só do código/nome do erro (ENOSPC, EACCES…; sem caminho nem conteúdo);
- **sharp carregado só na hora de converter** (r239 M1): se o binário nativo faltar/for incompatível, o `import` falha DENTRO da conversão → a rota responde o original (200, `max-age=60`), nunca 500; o aviso `[fotos] sharp indisponível` aparece nos logs e a rota não tenta de novo até reiniciar (teste `sharp-ausente.test.ts`). O smoke da imagem Docker (`scripts/ci/docker-image-smoke.sh`) agora também confere que o sharp carrega e converte na imagem `app`.

## Cache-Control (Cloudflare na frente)
- Variante pronta: `public, max-age=31536000, immutable` (a URL deriva do arquivo original, que tem nome único e nunca é reescrito) — o Cloudflare guarda por padrão (URL termina em `.png/.jpg/.webp`).
- Fallback (original devolvido sob a URL da variante) e interruptor desligado: `public, max-age=60`, para o Cloudflare NÃO prender o original por 1 ano sob essa URL.
- 404: `no-store`. Sem `Vary` (o formato é sempre WebP). Não precisa de regra no Cloudflare. Para trocar as variantes (qualidade, larguras, sharp) suba `photoVariants.version`; se algum dia o original de um arquivo for reescrito com o mesmo nome (não acontece hoje), apagar `_variantes/<versão>` e dar purge nas URLs `/fotos/*`. **Depois do deploy**, no 2º `curl -sI` da mesma URL conferir `cf-cache-status: HIT`; se vier `DYNAMIC`/`BYPASS` o Cloudflare não está guardando (ex.: *Cache Deception Armor* exige que a extensão `.png` combine com o `content-type` `image/webp`) — só custa desempenho (a resposta continua certa); a saída é terminar a URL em `.webp` (pendência abaixo).

## Falhas consideradas
Conversão lenta/erro/foto corrompida (original); fila cheia (quem espera mais de 8 s recebe o original); disco cheio ou sem permissão (original, sem arquivo temporário sobrando); dois pedidos iguais ao mesmo tempo
(uma conversão; no cruzamento de processos, `rename` atômico); original trocado depois (mtime mais novo que a variante: refaz); pasta `_variantes` apagada (regenera sozinha); URL de CDN/S3 (não usa variante); sem JavaScript (tudo é
HTML: `srcset` funciona sem JS); navegador sem `srcset` (usa o `src` original); interruptor desligado (volta ao original).

## Resultado medido
Medido em **build de produção** (`next build` + `next start`), celular 390×844, com 11 fotos reais de produto (as mesmas do site no ar) num banco de teste. "Antes" = o mesmo
servidor e o mesmo HTML, com as chamadas `/fotos/v1/<largura>/…` redirecionadas para o original (o que o navegador baixava antes); "depois" = as variantes. Sem limitar a rede:

| Página (celular 390) | Imagens antes | Imagens depois | Redução |
|---|---|---|---|
| Home | 13,1 MB | 0,24 MB | −98% |
| Catálogo | 13,1 MB | 0,24 MB | −98% |
| Produto | 4,8 MB | 0,08 MB | −98% |

(O site no ar, com as 17 fotos reais, baixava 4,9 MB na 1ª tela da home, 25,2 MB no catálogo e 3,5 MB no produto: `antes/peso-site-no-ar-390.json`; os 13,1 MB do teste local são as 11 fotos usadas aqui.)
Com 4G lento (1,6 Mbps, 150 ms) e CPU 4× mais lenta, 2 rodadas: **LCP 1,0 a 1,8 s depois** contra 1,7 a 2,5 s antes (home/catálogo; o elemento do LCP é texto nos dois casos); com os originais, as fotos de
2 MB não terminavam de baixar em 40 s nessa rede (por isso o "antes" com essa rede subestima o peso: use a tabela acima, sem limite de rede). **1ª visita de uma variante** (conversão no servidor, nesta máquina):
LCP igual ao das visitas seguintes (1,3 a 2,6 s nas três páginas); a pasta `_variantes` ficou com **268 KB** para essas 11 fotos em 2 larguras. Números em `coordenacao\portfolio\2026-11-20-fotos-leves\{antes,depois}\*.json`.

**Imagem Docker de produção (checagem do item (d)):** `docker build --target app` a partir deste PR gerou a imagem; dentro dela (linux x64) `require('sharp')` carrega a versão **0.35.4** (libvips 8.18.6), converte para WebP e
`/app/node_modules/.pnpm` traz `@img/sharp-linux-x64@0.35.4` e `@img/sharp-libvips-linux-x64`; a rota `/fotos` está no `.next/server/app` da imagem. O `pnpm install --frozen-lockfile` aceitou o lockfile alterado (só 4 linhas: `sharp` direto).

## Runbook para o Arq 35 (só com autorização ESCRITA do dono)
1. **Deploy normal** (sem migration). A imagem de produção precisa do binário do sharp para linux: o `pnpm install --frozen-lockfile` do Dockerfile instala `@img/sharp-linux-x64` (+ `@img/sharp-libvips-linux-x64`) e o
   `next build` (standalone) copia `sharp` para `.next/standalone/node_modules`. **Conferir na imagem pronta**, antes de trocar o tráfego:
   `docker run --rm --entrypoint node <imagem-app> -e "const s=require('sharp');console.log(s.versions.sharp)"` deve imprimir `0.35.4`. Se der erro de módulo/binário, NÃO fazer o deploy (a rota `/fotos` devolveria o original, mas o aviso aparece nos logs).
2. Depois do deploy: `curl -sI https://infinityled.com.br/fotos/v1/480/<caminho de uma foto real>` deve dar `200`, `content-type: image/webp`, `cache-control: public, max-age=31536000, immutable`; o mesmo com `/fotos/v1/481/...`
   ou `/fotos/v2/480/...` dá `404`. Repetir o `curl -sI` e conferir `cf-cache-status: HIT` no 2º pedido (se vier `DYNAMIC`/`BYPASS`, ver "Cache-Control"). Se o 1º `curl` vier `content-type: image/png` com `max-age=60`, a rota caiu no ORIGINAL (olhe os logs `[fotos]`).
3. **Aquecimento opcional** (adianta a 1ª visita; sem ele tudo funciona igual; inclui o tamanho `og` da prévia do WhatsApp — esse vale rodar logo após o deploy, ver FOTO_NO_COMPARTILHAMENTO.md). O estágio `app` (standalone) NÃO tem `tsx` nem `scripts/`; use o estágio `tools` (serviço `worker`), que NÃO monta o volume `uploads` — monte-o à mão e defina `UPLOAD_DIR`
   (o script recusa rodar sem `UPLOAD_DIR` ou se `<UPLOAD_DIR>/products` não existir; nunca imprime "0 fotos" por engano):
   - achar o nome real do volume: `docker volume ls | grep uploads` (costuma ser `<pasta-do-projeto>_uploads`);
   - conferir que o dono dos arquivos é o mesmo usuário nos dois estágios: `docker compose -f docker-compose.prod.yml exec -T app id -u` e `docker compose -f docker-compose.prod.yml run --rm --no-deps worker id -u` (iguais; se não forem, acrescente `--user <uid do app>` ao comando abaixo);
   - **ensaio** (só conta): `docker compose -f docker-compose.prod.yml run --rm --no-deps -e UPLOAD_DIR=/data/uploads -v <nome_do_volume>:/data/uploads worker pnpm exec tsx scripts/ops/photo-variants-warmup.ts`
   - **gerar** (só com a autorização do dono): o mesmo comando com `--run` no fim (pode usar `--width 480` para só uma largura). Sai com código 2 se alguma foto caiu no original (conversão falhou ou foi lenta).
4. **Disco**: conferir `du -sh <volume uploads>/_variantes` (esperado: poucos MB para o catálogo de hoje; cerca de 2 a 4 MB para 17 fotos) e `df -h`. Variantes podem ser apagadas a qualquer hora.
5. **Backup**: `_variantes` é regenerável; se o backup incluir a pasta de uploads inteira, pode excluí-la para não gastar espaço (decisão do Arq 35/dono).
6. **Rollback**: `photoVariants.enabled = false` em `config/photo-variants.ts` + deploy (volta aos originais na hora); ou reverter o PR; `rm -rf <uploads>/_variantes` é opcional.
7. **CPU**: a 1ª visita de cada variante gasta cerca de 0,15 a 0,5 s de CPU na KVM 2 (1 conversão por vez). Se houver pico de anúncio logo depois do deploy, rodar o aquecimento antes.

## Testes
`src/modules/photo-variants/__tests__/{paths,service,route,sharp-ausente}.test.ts` (matriz de travessia, símbolos, extensão falsa, largura, versão, variante de variante, fila, tempo, atomicidade, cabeçalhos, interruptor, sharp ausente = original),
`src/components/store/__tests__/photo-srcset.test.ts` (URL e srcset, cartão, feed/JSON-LD/OG intocados).

## Pendências anotadas (revisão r239, BAIXA — não bloqueiam o merge)
- **B1** (`service.ts`): (a) quando a corrida de 8 s estoura, a chave sai de `inflight` e a conversão continua na fila; um pedido novo da mesma chave converte de novo, e quem estava na fila não confere o cache de novo ao ganhar a vaga; (b) original que sempre falha (corrompido, acima de 40 MP) é reconvertido a cada pedido (sem cache negativo; cada tentativa é barata); (c) original com mtime "no futuro" (relógio adiantado, `cp -p`) refaz a variante a cada pedido até o relógio alcançar. Sugestões: manter a chave em `inflight` até a conversão terminar, conferir o cache dentro do `limiter.run`, guardar "falhou" em memória por chave+mtime (~10 min) e comparar com `utimes(cache, mtime do original)`.
- **B3** (`src/app/uploads/[...path]/route.ts`): o `/uploads` também serve `/uploads/_variantes/...` (200 `image/webp`), porque só bloqueia segmento que começa com `.`. Não piora a exposição (o original continua público em `/uploads`), mas as variantes de foto removida ficam no disco para sempre. Sugestão: recusar segmento que comece com `_` no `/uploads` (com teste) e fazer uma limpeza de órfãos (variante sem original), junto com a dos originais removidos, que já falta hoje.
- **B6**: a URL termina em `.png`/`.jpg` e a resposta é `image/webp`. Conferir `cf-cache-status` depois do deploy (passo 2 do runbook); se o Cloudflare não guardar (Cache Deception Armor) ou se "Salvar imagem como" incomodar, terminar a URL em `.webp` (ex.: `/fotos/v1/480/products/<id>/<arq>.png.webp`, tirando o `.webp` na rota).
- Risco novo no registro (dependência nativa sharp/libvips: acompanhar CVEs e a imagem Docker): só com número reservado pela coordenação.
