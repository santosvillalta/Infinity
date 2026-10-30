# R-10 — foto de produto: tipo pelo conteúdo e sem EXIF/GPS

Escrito **antes** da correção (regra "Segurança e dinheiro vêm antes de prazo" do `CLAUDE.md`). Achado de passagem pelo
Arquiteto 10 ao desenhar a tela Trabalhos (`docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md` §7); o risco já estava
registrado como R-10 no `RISK_REGISTER.md` (MEDIUM, Fase 3).

## Problema

`uploadImageAction` (`src/app/(admin)/admin/produtos/actions.ts`) aceitava a foto de PRODUTO pelo `file.type` declarado pelo
navegador (`ALLOWED_IMAGE_TYPES` em `src/modules/storage/storage.service.ts`):

1. **Conteúdo não conferido.** Um HTML, SVG com script ou PDF renomeado para `.jpg` (ou enviado com `Content-Type: image/jpeg`
   forjado) era gravado e publicado na loja. Hoje a rota `/uploads/...` responde com o tipo pela extensão e `nosniff`, e o S3/R2
   recebe o tipo da lista fechada, então o navegador não executa o HTML; mas a loja passa a hospedar um arquivo que não é imagem
   (sabotagem da vitrine, arquivo arbitrário no domínio da Infinity, quebra de `next/image` e do e-mail com foto).
2. **Metadados públicos.** EXIF (inclui **GPS** de quem fotografou — o dono, em casa ou na obra), XMP, IPTC e comentários iam
   junto, públicos para qualquer visitante. É dado pessoal (LGPD, R-08).
3. **Extensão e tipo pelo navegador.** A chave (`products/<id>/<uuid>.<ext>`) e o Content-Type seguiam o tipo declarado, não o real.

Os anexos de clientes (manutenção, pós-venda, atendimento) já passavam por `sanitizeImage`
(`src/modules/quotes/image-sanitize.ts`); só a foto de produto ficou de fora.

## Correção

`uploadImageAction` passa a usar a **mesma** `sanitizeImage` (nada de regra nova nem segunda fonte de verdade):

- `products.write` e o `$id` (UUID) conferidos antes de tudo (acrescentado depois da revisão independente, achado 2);
- tamanho conferido primeiro (5 MB por foto, `MAX_IMAGE_BYTES`, como antes);
- cada arquivo passa por `sanitizeImage`: tipo pela assinatura (JPEG/PNG/WebP), estrutura percorrida (truncado ou malformado é
  recusado), EXIF/XMP/IPTC/comentários/textos removidos;
- **o lote inteiro é conferido antes de gravar qualquer arquivo** (uma foto falsa num lote de três não deixa duas gravadas);
- a chave usa a extensão do tipo **detectado** e o armazenamento recebe o Content-Type detectado;
- `ALLOWED_IMAGE_TYPES` sai de `storage.service.ts` (o único uso era este; o tipo agora vem de `sanitizeImage`).

## O que NÃO muda

- Permissão (`products.write`, conferida em `P.addImage`), registro na auditoria (`product.image.added`), o limite de 5 MB e a
  tela (`ImageDropzone`: a conferência no navegador continua sendo só conforto).
- Fotos já gravadas **não** são reprocessadas (ver "Resíduo").
- Rota `/uploads/...`, adapters S3/local e `sanitizeImage` em si.

## Cenários de falha

| Cenário | Comportamento |
|---|---|
| HTML/SVG/PDF/executável renomeado para `.jpg`, `.png` ou `.webp` | recusado com "não é uma imagem JPG, PNG ou WebP válida"; nada gravado, nada registrado |
| Foto válida + arquivo falso no mesmo envio | o lote inteiro é recusado antes de gravar |
| JPEG truncado / PNG sem `IEND` / WebP sem imagem | recusado (estrutura percorrida) |
| PNG enviado como `image/jpeg` (ou tipo vazio) | aceito pelo conteúdo; gravado como `.png` / `image/png` |
| Foto com GPS no EXIF | gravada sem EXIF/GPS/comentário |
| Clique duplo / reenvio | igual a antes: cada envio grava as fotos de novo (fotos duplicadas, sem efeito em dinheiro, estoque ou acesso; removíveis na aba Fotos) |
| Armazenamento fora do ar no meio do lote | igual a antes: fotos já gravadas ficam registradas; a que falhou devolve "Erro inesperado" e não é registrada |
| Outra pessoa | sessão do painel e `products.write` conferidas **antes** de ler ou gravar qualquer arquivo (antes desta mudança a permissão só era conferida depois de o arquivo estar gravado — achado 2 da revisão) |
| `$id` forjado (`../`, outro prefixo) | recusado: precisa ser um UUID |
| JPEG com dados depois do `EOI` (2ª imagem, Motion Photo) | gravado só até o `EOI` (achado 1 da revisão) |
| Foto de mais de 1 MB | **não chega à ação** — ver a próxima seção |

## Limite de 1 MB das Server Actions (conferido)

**Bate, sim.** O `next.config.ts` não define `serverActions.bodySizeLimit`, e o Next 15.5.25 limita o corpo de toda Server
Action a **1 MB** (`node_modules/next/dist/server/app-render/action-handler.js`: `defaultBodySizeLimit = '1 MB'` e o
`sizeLimitTransform`, que interrompe a leitura com `ApiError(413, "Body exceeded 1 MB limit")`; na ação chamada pelo
formulário isso volta ao navegador como erro 500 genérico). O próprio repositório já registra isso em
`src/app/api/pos-venda/fotos/route.ts` ("Rota própria porque Server Actions limitam o corpo a 1 MB").

Consequência: o limite anunciado de **5 MB** por foto é falso — qualquer envio cujo corpo total passe de ~1 MB (uma foto
comum de celular, ou várias pequenas juntas) falha antes de a ação rodar, com a tela de erro genérica e sem mensagem útil.
**Não é falha de segurança** (falha fechada: nada é gravado), é falha de uso. **Resolvido pelo Arquiteto 13 (29/10/2026):** rota própria
`POST /api/painel/produtos/[id]/fotos`, uma foto por envio — `docs/03-funcionalidades/ARQ13_FOTO_GRANDE_E_VITRINE.md`. O proxy (`scripts/deploy/05-proxy.sh`) aceita
até 30 MB, então quem corta é o Next.

**Saída proposta (fora deste PR, que fica pequeno):** mover o envio de fotos de produto para uma **rota própria**, no mesmo
molde de `src/app/api/pos-venda/fotos/route.ts`:

1. `POST /api/admin/produtos/[id]/fotos` — mesma origem (CSRF) → sessão do painel (`currentUser`, com a sessão do servidor) →
   `multipart/form-data` → `Content-Length` declarado ≤ teto (ex.: 5 fotos × 5 MB + margem, abaixo dos 30 MB do proxy) →
   nº e tamanho de arquivos → um service do módulo de produtos (ex.: `addProductImages(user, productId, files)`) com a mesma
   `sanitizeImage` desta correção, `products.write` e auditoria;
2. o `ImageDropzone` envia por `fetch` para a rota e mostra a mensagem de erro dela;
3. a rota entra no `config/admin-action-impact.ts`/painel de impacto como a ação de hoje.

**Não recomendado:** subir `experimental.serverActions.bodySizeLimit` no `next.config.ts`. Vale para **todas** as Server Actions,
inclusive as públicas da loja (orçamento, checkout), e o corpo é lido **antes** de qualquer sessão ou permissão: aumentaria a
superfície de abuso de recurso (§2.2 do `infinity-security-review`, "derrubar o site") para ganhar só uma tela do painel.

Paliativo até a rota: avisar no `ImageDropzone` que cada envio aceita até ~1 MB (mudança de tela → exige captura e "sim" do dono;
não feito aqui).

## Análise de impacto

- **Código:** `uploadImageAction`, a remoção de `ALLOWED_IMAGE_TYPES` (sem outro uso no `src`) e, depois da revisão (§"Revisão
  independente"), o corte no `EOI` em `sanitizeImage`. Nenhuma migration, nenhum dado alterado, nenhuma mudança de tela.
- **Anexos de clientes** (manutenção, pós-venda, atendimento) usam a mesma `sanitizeImage`: passam a perder também o que vem
  depois do `EOI` e a recusar JPEG **sem** `EOI` (truncado). Uma foto de celular cortada no meio do envio passa a ser recusada com a
  mensagem de "imagem inválida" em vez de gravada pela metade — lado seguro; as fixtures das suítes desses anexos terminam em `EOI`.
- **Dinheiro, pedido, estoque, acesso:** não tocados.
- **Dados pessoais:** passam a sair (EXIF/GPS) das fotos **novas** de produto.
- **Desempenho:** `sanitizeImage` percorre o arquivo uma vez (≤ 5 MB, hoje na prática ≤ 1 MB); desprezível.
- **Compatibilidade:** foto real JPEG/PNG/WebP continua aceita. Muda só que arquivos que **não** são imagem deixam de passar, e
  que uma imagem real com tipo declarado errado ou vazio passa a ser aceita pelo conteúdo.

## Rollback

Reverter o commit da correção (`git revert`). Sem migration, sem dado novo e sem configuração: volta exatamente ao
comportamento anterior. As fotos gravadas pela versão nova continuam válidas na versão antiga (são JPEG/PNG/WebP comuns).

## Resíduo

- **Fotos já publicadas** antes da correção podem ter EXIF/GPS. Antes da abertura ao público, conferir as fotos existentes (a
  loja está no ar fechada) e reenviar as que tiverem GPS; um script de reprocessamento em lote é possível, mas mexe em arquivos
  de produção e fica para decisão da coordenação.
- JPEG: os segmentos APP2–APP11, APP14, APP15 (inclui ICC e o índice MPF) continuam; no WebP, chunks desconhecidos continuam.
  ICC não costuma ter dado pessoal; o MPF passa a apontar para imagens que já não estão no arquivo (os leitores ignoram).
- No S3/R2 os arquivos são servidos sem `nosniff` (a rota local tem). Com o Content-Type sempre `image/*` e do tipo detectado, um
  arquivo montado para enganar não vira página; reforço opcional, fora deste PR.

## Revisão independente (antes do push)

Revisão por agente separado do autor, seguindo `infinity-reviewer` + `infinity-security-review`, sobre `5e73a7d8`: veredito
"correção obrigatória antes de avançar". Achados e destino:

1. **Alta — dados depois do `EOI` ficavam** (`image-sanitize.ts`): ao achar o `SOS`, a função copiava o arquivo até o fim. Fotos de
   celular trazem depois do `EOI` imagens secundárias (MPF, gain map), o vídeo do Motion Photo e trailers do fabricante, que podem
   ter EXIF/GPS próprios — e a foto de produto é pública. **Corrigido:** os dados comprimidos são percorridos (`FF00` e `RST0–7`
   fazem parte deles; o JPEG progressivo tem vários `SOS`) e o arquivo termina no `EOI`; sem `EOI` é recusado. Testes novos em
   `image-sanitize.test.ts` e na regressão do R-10 (falham antes: `before-revisao.log`).
2. **Média, já existia — o arquivo era gravado antes da permissão**: `runAdminAction` só confere a sessão; `products.write` era
   conferida dentro de `P.addImage`, **depois** de o arquivo estar no ar. Uma sessão sem a permissão (ex.: financeiro) chamando a
   ação direto deixava fotos públicas sem dono, sem limite; e o `$id` virava prefixo da chave sem validação. **Corrigido:**
   `requirePermission(u, "products.write")` e `$id` validado como UUID no início da ação, antes de ler qualquer arquivo. Testes
   novos (falham antes).
3. **Baixa — metadados em outros segmentos** e 4. **baixa — S3 sem `nosniff`**: registrados acima em "Resíduo".

## Ressalvas da revisão do #126 (coordenação, sobre `a0100e21`)

Veredito "aprovado com ressalvas" ([comentário no PR](https://github.com/santosvillalta/Infinity/pull/126#issuecomment-6385759731)).

- **MÉDIA — a orientação se perdia.** Descartar o APP1 inteiro levava junto a tag EXIF *Orientation*: a foto de celular tirada em
  pé aparecia deitada na loja (o dono vai cadastrar produtos com fotos de celular). **Corrigido:** do 1º APP1 EXIF lê-se só a
  tag 0x0112 do IFD0 (Intel ou Motorola, valor 2–8) e grava-se no lugar dele um APP1 **novo e mínimo** (36 bytes: TIFF Intel com
  uma entrada) — nenhum byte do EXIF original é copiado, então GPS, data, aparelho, nome e miniatura continuam saindo.
  Orientation 1 (normal), ausente, inválida ou EXIF ilegível → nenhum EXIF (a foto segue aceita). Testes: Orientation 6/8/3 em
  II e MM continua igual e o GPS, o texto e o nome somem.
- **Baixa — dimensões.** Recusa de 0 px e de mais de `MAX_IMAGE_SIDE` = 12000 px por lado (imagem vazia ou "bomba" de pixels para
  o `next/image`, que decodifica a foto): PNG pelo IHDR (que passa a ser exigido como 1º chunk, como manda o formato), JPEG por
  **todo** SOF presente e WebP pelo VP8X, VP8 e VP8L. A mensagem diz o motivo ("de 1 a 12000 px por lado"); a ação do painel passa
  a mostrar a mensagem da `InvalidImageError` depois do nome do arquivo. Foto de celular comum fica bem abaixo (≈ 4000–8000 px); o
  modo de 200 MP (≈ 16000 px) seria recusado, mas já passa dos 5 MB.
  - **Limitação aceita:** JPEG **sem** SOF não é recusado (as fixtures das suítes com banco não têm SOF e não dá para rodá-las
    aqui sem banco). Sem SOF não há imagem para um decodificador abrir, então não há bomba; fica registrado.
- **Poliglotas em APPn e chunks desconhecidos do WebP:** só registrados (ver "Resíduo"), como pedido.
- Provas: `before-ressalva.log` (9 testes novos falham sobre `a0100e21`: a orientação some, as dimensões passam) e `after.log`
  (29/29, incluindo `attachment-validate`). Depois do `before-ressalva.log` só a folga de tamanho de um teste mudou (de 100 para
  80 bytes; o EXIF de teste tem 130 e o mínimo, 36) — a falha registrada é anterior a essa linha ("expected null to be 6").

## Testes

- `tests/regression/r10-product-image-upload.test.ts` — chama a Server Action como o Next chama (só `next/*`, a sessão, o banco,
  o service de produtos e o armazenamento substituídos): HTML renomeado para `.jpg` recusado; lote com um falso recusado
  inteiro; foto com GPS gravada sem EXIF/GPS/comentário; PNG declarado como JPEG gravado como `.png`/`image/png`; tipo vazio
  aceito pelo conteúdo; acima de 5 MB recusado; sessão sem `products.write` e `$id` inválido recusados sem gravar; JPEG com 2ª
  imagem e vídeo emendados depois do `EOI` gravado sem eles.
- `src/modules/quotes/__tests__/image-sanitize.test.ts` — JPEG sem `EOI` recusado; o que vem depois do `EOI` sai; dados com `FF00`,
  `RST` e vários `SOS` (progressivo) ficam inteiros.
- Provas: `docs/evidence/r10-foto-produto/before.log` (5 de 6 falham no código antigo pelo motivo certo; o de 5 MB é controle),
  `before-revisao.log` (os 5 testes dos achados 1 e 2 falham sobre `5e73a7d8`; o do progressivo é guarda) e `after.log` (15/15).
