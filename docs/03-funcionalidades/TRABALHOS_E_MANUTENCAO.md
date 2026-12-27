# Trabalhos (portfólio) e página de Manutenção — desenho, impacto e rollback

> [Índice da documentação](../README.md) › **Funcionalidades**

> Arquiteto 10, branch `claude/trabalhos-e-manutencao-ea81f8`, base `main` `e92c969` (24/10/2026). **FASE 1: só desenho, sem
> código.** Pedido do dono: "faz de um jeito que fique bonito e bem estruturado". Respostas do dono sobre a manutenção: arquivo
> `respostas-dono-manutencao.md` da coordenação (24/10, ~16h20). A loja está em *feature freeze* (PROJECT_CONTEXT §1); esta entrega
> é pedido direto do dono à coordenação.
>
> Este documento é o que a regra "Segurança e dinheiro vêm antes de prazo" exige **antes** de implementar: há migration nova
> (ALTO RISCO), permissão nova no painel e **upload** de arquivo. Não toca dinheiro, pedido, estoque, reserva, checkout nem webhook.

## 0. Resumo em uma tela

| | O quê |
|---|---|
| **A — Trabalhos** | Tela nova no painel `/admin/trabalhos`: o dono cadastra cada serviço feito (tipo de painel, modalidade, problema, solução, fotos e vídeos curtos de **antes** e **depois**, ordem) e **publica** ou **tira do ar**. Os publicados aparecem sozinhos em `/manutencao` e na seção "Trabalhos de manutenção" do início. |
| **B — /manutencao nova** | Página persuasiva e só com verdades: herói com prova curta, sintomas, para quem é, como funciona (relatório e garantia), duas modalidades (reparo avulso × **preventiva mensal**, destacada), antes e depois, formulário guiado (o atual), perguntas frequentes e chamada final. SEO com `Service` e `FAQPage`. |
| **Dados** | 2 tabelas novas (`portfolio_cases`, `portfolio_media`), 1 permissão nova (`portfolio.write`, só Administrador). Migration `20261029090000_portfolio` + `docs/rollback/20261029090000_portfolio.down.sql`. |
| **Arquivos** | Ficam no armazenamento **privado** que já existe (`PrivateFileStorage`, volume `private`, que já entra no backup R-04). A loja só lê por uma rota que confere "publicado" a cada pedido: tirar do ar some na hora; rascunho nunca fica na internet. |
| **PRs** | **PR 1**: dados + service + upload + painel (sem mudar a loja). **PR 2**: loja (cards, página de cada trabalho, `/manutencao` nova, SEO). Cada um com testes, autorrevisão Opus, capturas antes/depois (computador e celular, claro e escuro), sem merge. |

## 1. O que existe hoje (lido no código, 24/10)

- `/manutencao` (`src/app/(storefront)/manutencao/page.tsx`): herói → `MaintenanceWizard` (`#solicitar`) → "Como funciona" (4 passos) →
  portfólio → contato. Metadata via `pageMetadata` (indexável; quem manda é `searchIndexingOpen()`, isto é, `SEARCH_INDEXING=on` +
  domínio https real, do #114).
- Início (`src/app/(storefront)/page.tsx`) e `/manutencao` usam `REAL_CASES: PortfolioCase[] = []` + `pickSection(real, DEMO_CASES,
  DEMO_ENABLED)` (`src/components/store/home-content.ts`): exemplo só em `next dev`; em produção a seção some. `PortfolioCard`
  (`src/components/store/portfolio-card.tsx`) desenha antes/depois com **ilustração** (`LedPanelArt`) e "Detalhes em breve".
- Armazenamento: `FileStorage` (público: `LocalFileStorage` → rota `/uploads/[...path]`, ou S3/R2) e `PrivateFileStorage`
  (`LocalPrivateFileStorage`, `PRIVATE_UPLOAD_DIR`, chave só no formato `SAFE_KEY`, que **já aceita `.mp4`**; grava com `wx`, nunca
  sobrescreve; `remove()` diz "deleted"/"absent" e lança nos outros erros). Fábrica: `src/modules/storage/storage.service.ts`.
- Fotos de cliente (24A.4): `sanitizeImage` (`src/modules/quotes/image-sanitize.ts`) detecta JPEG/PNG/WebP **pelo conteúdo**, percorre a
  estrutura e tira EXIF/GPS/XMP/IPTC/comentários. Compressão no navegador: `compressPhoto` (≤ 1600 px, JPEG 0,85).
- Rotas de upload grandes fogem do limite de 1 MB das Server Actions com `route.ts` próprio (`/api/manutencao`, `/api/suporte`):
  mesma origem (CSRF) → `Content-Length` declarado com teto → limite por IP → `formData()` → validação no service.
- Servidor: nginx com `client_max_body_size 30m` (`scripts/deploy/05-proxy.sh`); volumes `uploads` e `private` no
  `docker-compose.prod.yml`; o serviço `backup` lê os dois **só leitura** e manda tudo, cifrado, para fora do servidor todo dia
  (R-04), conferindo antes se há espaço livre (banco + arquivos × 2).
- CSP (`config/security-headers.ts`): não tem `media-src`, então vale `default-src 'self'` (vídeo do próprio site já funciona);
  `img-src 'self' data: blob:` (+ S3 quando houver).
- Não há `ffmpeg` na imagem (`Dockerfile`): o servidor **não converte vídeo**. O desenho abaixo valida e limpa sem converter.

## 2. Modelo de dados (migration nova = ALTO RISCO)

Migration `prisma/migrations/20261029090000_portfolio/migration.sql` — data **depois** da última da `main` (`20261028220000`) e de
todo PR aberto (nenhum PR aberto em 24/10 tem migration), fora da faixa `20261023`–`20261027` reservada à Infinity AI. **Aditiva**:
nenhuma tabela existente muda.

Modelos `PortfolioCase` e `PortfolioMedia` em `prisma/schema.prisma` (fonte de verdade; resumo em
`docs/02-arquitetura/03-MODELO-DADOS.md` §7). Situação, modalidade e fase são **texto com CHECK** (padrão das migrations recentes, como a
`20261028220000_privacy_retention`), não enum do Postgres: a volta não precisa apagar tipos. `posterBytes` guarda o tamanho da capa (entra
no teto de espaço). `created_by`/`updated_by` sem chave estrangeira, como o `actor_id` da auditoria.

Regras no banco (2ª barreira; a 1ª é o service), em `CHECK`s da própria migration:

- `content_type IN ('image/jpeg','image/png','image/webp','video/mp4')`;
- vídeo ⇔ `poster_key IS NOT NULL AND duration_ms BETWEEN 1 AND 60000 AND bytes <= 20971520`; foto ⇔ `poster_key IS NULL AND
  duration_ms IS NULL AND bytes <= 8388608`;
- `published_at IS NOT NULL` quando `status = 'published'`; tamanhos de texto (`char_length`) iguais aos do service;
- FK `case_id` com **`ON DELETE RESTRICT`**: a linha do trabalho só sai depois que o service apagou os arquivos e as linhas de mídia
  (lição V-57: nunca apagar a linha e deixar o arquivo no disco e no backup).

Permissão nova, no mesmo arquivo (padrão do `20261028220000_privacy_retention`):
`INSERT INTO permissions (code) VALUES ('portfolio.write') ON CONFLICT DO NOTHING;` + `role_permissions` só para `admin`.
Em `config/roles.ts`, `portfolio.write` entra em `permissions` (o Administrador recebe tudo) e em nenhum outro papel.

### 2.1 Análise de impacto

| O quê | Impacto |
|---|---|
| Tabelas existentes | nenhuma muda; nada de dado comercial (produto, preço, estoque) é tocado |
| `permissions` / `role_permissions` | +1 linha cada (só `admin`); nenhum papel perde nada |
| Dinheiro, pedido, estoque, reserva, checkout, webhook, conta de cliente | não se aplica: nenhuma leitura nem escrita |
| Dado pessoal | o modelo **não tem** campo de cliente (nome, cidade, contato, data do serviço). O risco é a **foto**: rosto, placa de carro, nome da empresa do cliente, tela com conteúdo dele → confirmação obrigatória ao publicar (§4.4) e EXIF/GPS tirados (§4) |
| Disco do servidor | cresce com os arquivos; teto configurável (`config/portfolio.ts`, padrão **1 GB** no total) e recusa clara ao passar (§4.6) |
| Backup R-04 | o volume `private` já vai inteiro todo dia; cada 1 GB de trabalhos vira até ~34 GB no destino (14 diárias + 8 semanais + 12 mensais, padrão de `retentionFromEnv`) e ×2 de espaço livre na hora do backup (§4.6) |
| Lançamento | nada no `ops:readiness` muda; a seção da loja continua sumindo enquanto não houver trabalho publicado |

### 2.2 Plano de rollback

1. **Antes do merge:** fechar o PR. Nada foi aplicado.
2. **Depois do merge, sem trabalho cadastrado:** `git revert -m 1 <merge>` (deploy do código antigo) e **depois**
   `docs/rollback/20261029090000_portfolio.down.sql`. A ordem importa: código antigo não consulta as tabelas; código novo sem as
   tabelas quebraria `/manutencao` e o início.
3. **Depois do merge, com trabalhos cadastrados:** antes do passo 2, backup do dia confirmado (R-04) e cópia da pasta
   `portfolio/` do volume `private`. O `down.sql` **apaga** o que o dono cadastrou; os arquivos ficam no disco até alguém tirar a
   pasta (o script não apaga arquivo).
4. **Só a loja (PR 2) com problema:** `git revert -m 1 <merge do PR 2>`; os dados e o painel ficam; a loja volta à seção vazia.
5. **Só "tirar do ar" urgente** (foto errada publicada): no painel, "Tirar do ar" — a rota pública responde 404 na hora (§4.5).

`docs/rollback/20261029090000_portfolio.down.sql` (escrito no PR 1 e **ensaiado** num banco `_test` descartável, log em
`docs/evidence/trabalhos/rollback.log`):

O arquivo apaga a permissão, as duas tabelas e o registro da migration, numa transação; não apaga arquivo do disco.

Ensaio exigido: banco `_test` novo → `migrate deploy` → cadastra 1 trabalho com 2 mídias → `down.sql` → `migrate deploy` de novo
(volta limpa) → `prisma migrate diff` sem diferença.

## 3. Permissões (RBAC) e auditoria

- **Quem:** `portfolio.write` — ler e escrever na tela Trabalhos. Padrão: **só Administrador** (decisão D-1). Checada **no
  service** (`assertPermission`), não só escondida no menu; middleware do `/admin` continua exigindo sessão.
- **Menu (hoje, [`PAINEL_MENU.md`](PAINEL_MENU.md)):** linha "Páginas do site", aba "Projetos" (na época: grupo "Loja e empresa", item "Trabalhos") (`/admin/trabalhos`, "Serviços feitos: fotos e vídeos de antes e depois"),
  `config/admin-menu.ts` + ícone em `src/components/admin/shell.tsx` (o #123 mexe nesse arquivo: incorporo a `main` antes).
- **Auditoria** (`audit()` do `src/modules/audit`), uma linha por ação, com `before`/`after` só de texto e contagens (nunca bytes,
  nunca caminho do servidor): `portfolio.case.create`, `.update`, `.publish`, `.unpublish`, `.reorder`, `.delete`,
  `portfolio.media.add` (tipo, tamanho, fase), `portfolio.media.remove`, `portfolio.media.update` (texto alternativo, ordem).
- **Painel de impacto** (`config/admin-actions.ts` + `config/admin-action-impact.ts`, o teste falha se faltar):
  - publicar → "Aparece para todos na página de Manutenção e no início da loja. Dá para tirar do ar quando quiser.";
  - tirar do ar → "Some da loja na hora. Quem já abriu a foto pode ainda vê-la por até 1 hora (cache).";
  - excluir → **irreversível**: "Apaga o trabalho, as fotos e os vídeos do servidor. As cópias de backup somem com o tempo
    (até 12 meses).";
  - salvar texto, ordem, enviar/remover mídia de rascunho → `{ fora: "Só apresentação: …" }`.
  O #115 também acrescenta linhas nesses dois arquivos: incorporo a `main` antes.
- Sem reautenticação: não há dinheiro, acesso nem dado de cliente; o pior caso (foto errada publicada) é reversível em um clique.

## 4. Upload seguro

### 4.1 Caminho do arquivo

```
navegador do painel ──► POST /api/painel/trabalhos/[id]/midia  (fora do middleware do /admin; 1 arquivo por envio)
   foto: compressPhoto (≤1600 px, JPEG)        1. sessão + portfolio.write (service)     5. tipo pelo CONTEÚDO (assinatura)
   vídeo: capa tirada do 1º segundo (canvas)   2. mesma origem (CSRF)                    6. foto: sanitizeImage (sem EXIF/GPS)
                                               3. Content-Length declarado ≤ teto        7. vídeo: verificação MP4/H.264 (§4.3)
                                               4. limite por usuário (60 envios/10 min)  8. teto do trabalho e teto total (§4.6)
                                                                                         9. chave aleatória → PrivateFileStorage.put
                                                                                        10. linha no banco; falhou → apaga o arquivo
```

- **Um arquivo por envio** (barra de progresso por arquivo; no celular, se a rede cair, só aquele arquivo se perde). Corpo máximo
  24 MB (vídeo + capa + folga do multipart; abaixo dos 30 MB do nginx); o teto é conferido no `Content-Length` declarado (sem ele, recusa) e de novo no tamanho do
  arquivo lido.
- **Chave sempre gerada no servidor:** `portfolio/<caseId>/<uuid>.<ext>` com a extensão do tipo **detectado**. O nome original do
  arquivo nunca é usado (nem para exibir).
- Recusados sempre: SVG, HTML, GIF, HEIC, PDF, qualquer coisa que não seja JPEG/PNG/WebP ou MP4/H.264, extensão ou tipo declarado
  que não bate com o conteúdo (mesma regra do `validateSupportFile`).

### 4.2 Fotos

- Até **8 MB** cada no servidor (o navegador já manda ≤ 1600 px, normalmente < 1 MB). `sanitizeImage` reaproveitado: estrutura
  percorrida, arquivo truncado recusado, EXIF/GPS/XMP/IPTC/comentários removidos.
- Largura e altura lidas do cabeçalho (JPEG SOF, PNG IHDR, WebP VP8/VP8L/VP8X — função pura nova, testada) e guardadas, para a loja
  reservar o espaço certo (sem a página "pular").

### 4.3 Vídeos (sem converter no servidor)

- Até **20 MB** e **60 s** cada (o painel recomenda 10 a 30 s). Só **MP4 com vídeo H.264** (`avc1`/`avc3`), também aceito quando
  vem no invólucro do iPhone (`.MOV` com H.264, que é a mesma estrutura); guardado e servido como `video/mp4`. HEVC/H.265 (padrão do
  iPhone em "Alta eficiência") é recusado com uma dica: "Grave em 'Mais compatível' ou mande o vídeo para você mesmo no WhatsApp e
  salve de volta".
- Verificação pura em TypeScript (sem dependência nova), caixa por caixa do MP4: `ftyp` no início com marca conhecida; `moov` com
  `mvhd` (duração ≤ 60 s), ao menos 1 trilha de vídeo `avc1`/`avc3`; tamanhos de caixa coerentes com o arquivo (truncado = recusado);
  vídeo fragmentado (`moof`/`mvex`) recusado.
- **Sem localização, sem som e sem data:** as caixas de metadados (`udta`, `meta`, `uuid`/XMP — é onde o celular grava o GPS) e as
  trilhas que não são de vídeo (som, telemetria com GPS de câmera de ação) viram caixas `free` **do mesmo tamanho, zeradas**; os
  **bytes** dessas trilhas no `mdat` também são zerados, pelas tabelas de amostras (`stsz` + `stsc` + `stco`/`co64`); data e hora
  da gravação (`mvhd`, `tkhd`, `mdhd`) zeradas. Como nada muda de posição, o vídeo continua válido (revisão do PR 1, achado 4).
- **Capa (poster):** o navegador do painel tira a imagem do 1º segundo (canvas → JPEG) e manda junto; o servidor a trata como foto
  (`sanitizeImage`). Se o navegador não conseguir, o painel pede uma foto para capa.

### 4.4 Publicar exige

- ao menos 1 mídia de **antes** e 1 de **depois**; tipo de painel, problema e solução preenchidos;
- caixa marcada: "Conferi: não aparece rosto, placa de carro, endereço nem dado do cliente, ou o cliente autorizou; e não aparece a
  oficina" (o dono pediu para não mostrar a oficina — fotos de bancada mostram o fundo). Decisão D-3.
- clique duplo e duas abas: publicar o que já está publicado não faz nada; salvar com `version` antiga devolve "Este trabalho foi
  alterado em outra aba. Recarregue." (nada é sobrescrito).

### 4.5 Como a loja recebe o arquivo

- Rota pública `GET /manutencao/trabalhos/midia/[id]` (e `.../[id]/capa`). A cada pedido, o `portfolio.public-repo.ts` confere que
  a mídia é de um trabalho **publicado**; senão, 404. A tela nunca vê a chave do arquivo, só o id da mídia.
- Cabeçalhos: `Content-Type` do tipo **guardado no banco** (nunca pela extensão), `X-Content-Type-Options: nosniff`,
  `Content-Disposition: inline`, `Content-Security-Policy: default-src 'none'; img-src 'self'; media-src 'self'; sandbox`,
  `Cache-Control: public, max-age=3600` (1 hora — não o "1 ano, imutável" das fotos de produto, para "tirar do ar" valer logo
  também no Cloudflare).
- **Vídeo com `Range` (resposta 206):** o Safari do iPhone só toca vídeo se o servidor entregar pedaços. A rota lê só o pedaço pedido
  (porta privada ganha `size(key)` e `readRange(key, início, fim)` OPCIONAIS — os armazenamentos falsos dos testes caem no `get()` inteiro —, no adapter local), nunca o arquivo inteiro na memória.
- Painel: rota irmã `/admin/trabalhos/midia/[id]` (com `portfolio.write`, sem conferir "publicado", `no-store`) para ver o rascunho.
- CSP da loja (`config/security-headers.ts`): acrescentar `media-src 'self'` explícito (hoje já vale pelo `default-src`; fica escrito
  e testado). `img-src` não muda.
- `<video>` na loja: `muted loop playsinline preload="metadata"` + `poster`, **sem autoplay** (toca quando o cliente toca — decisão
  D-5), botão de pausar visível (WCAG 2.2.2) e respeito a `prefers-reduced-motion`. Nos cards, só a capa (`preload="none"`).

### 4.6 Disco, backup e Cloudflare

- **Tetos** (`config/portfolio.ts`): por trabalho, até 10 fotos e 4 vídeos; total de todos os trabalhos **1 GB** (D-6). Passou →
  "O espaço para trabalhos acabou. Apague vídeos antigos ou fale com o suporte." Com fotos de ~0,5 MB e 2 vídeos de 15 MB, 1 GB ≈ 30
  trabalhos.
- **VPS KVM 2:** conferir `df -h` no servidor antes do merge do PR 1 (tarefa da coordenação, que tem o acesso ao servidor; o resultado vai para a evidência). O backup diário já recusa rodar sem
  espaço livre (banco + arquivos × 2).
- **Backup R-04:** o volume `private` já vai todo dia. Cada 1 GB de trabalhos vira até ~34 GB no destino (14 diárias + 8 semanais +
  12 mensais). Conferir o espaço do destino (Google Drive ou S3) antes de subir muitos vídeos.
- **Cloudflare:** os termos do plano grátis restringem servir **muito** vídeo pelo CDN. Com poucos vídeos curtos, que só tocam quando
  o cliente toca, o volume é pequeno; se crescer, a saída é guardar os vídeos no R2/Stream (fora, §7). Fica anotado para a checagem
  de produção.

### 4.7 Cenários de falha

| Cenário | O que acontece | Teste |
|---|---|---|
| Arquivo SVG/HTML/EXE renomeado para `.jpg`/`.mp4` | recusado pelo conteúdo | unitário (assinaturas) |
| Foto com GPS | sai sem EXIF/GPS | unitário (reaproveita os do `sanitizeImage`) |
| Vídeo com GPS (`©xyz` em `udta`/`meta`) e com som | caixas zeradas; vídeo continua válido (duração e trilha conferidas de novo) | unitário com MP4 de teste mínimo gerado no teste |
| MP4 truncado, fragmentado, HEVC, > 60 s, > 20 MB | recusado com a mensagem certa | unitário |
| `Content-Length` ausente ou mentiroso | recusado antes de ler / ao passar do teto | rota (Vitest) |
| Outra origem (CSRF) | 403 | rota |
| Papel sem `portfolio.write` (Estoque, Atendimento) chamando a rota ou a action direto | `ForbiddenError` / 404 | `tests/db/portfolio.test.ts` |
| Resposta perdida / clique duplo no envio | duas mídias iguais no rascunho (o dono remove uma); nada vai para a loja sem publicar | banco |
| Banco falha depois de gravar o arquivo | o arquivo é apagado na hora | banco (armazenamento falso) |
| Processo morre entre gravar o arquivo e a linha | arquivo órfão no disco (sem linha, não aparece em lugar nenhum); conta no teto só pela linha. Script de listar órfãos fica fora (§7) | documentado |
| Apagar arquivo falha (permissão, disco) ao excluir | o trabalho já saiu do ar (passo 1); as linhas ficam; o painel avisa e repetir termina o serviço | banco (falha no 1º e no 2º arquivo) |
| Duas abas editando | a segunda recebe "alterado em outra aba" | banco |
| Tirar do ar | rota pública 404 na mesma hora; cache de até 1 h no Cloudflare para quem já tinha o link | rota |
| Disco/teto cheio | recusa clara, nada gravado | banco |
| Provedor fora | não se aplica: nenhum serviço externo (disco local) | — |
| Visitante adivinhando id de mídia de rascunho | 404 (só publicado responde; id é UUID) | rota |
| Bloqueador de anúncio (V-62) | nomes de classe/id sem `ad`, `banner`, `promo`…; teste com AdBlock nas capturas | captura |

## 5. Desenho das telas

### 5.1 Painel — lista `/admin/trabalhos`

- Topo: título "Trabalhos", frase "Os publicados aparecem na página de Manutenção e no início da loja.", botão **"Cadastrar
  trabalho"**. Filtro em abas: Todos · Publicados · Rascunhos.
- **Computador:** tabela — miniaturas antes|depois, tipo de painel, modalidade (Reparo / Preventiva), situação (selo "Publicado" ou
  "Rascunho"), ordem (botões ↑ ↓), ações (Editar · Publicar/Tirar do ar).
- **Celular:** um cartão por trabalho (miniaturas em cima, textos, selo, botões grandes ↑ ↓ e "Editar"). Nada depende de passar o
  mouse; a ordem é por botões, não por arrastar.
- Vazio: "Nenhum trabalho cadastrado ainda. Cadastre o primeiro com fotos de antes e depois." + botão.

### 5.2 Painel — cadastro/edição `/admin/trabalhos/novo` e `/admin/trabalhos/[id]`

Uma coluna no celular; no computador, formulário à esquerda e **prévia do card da loja** à direita (fixa ao rolar).

1. **Sobre o serviço** — Tipo de painel (texto com sugestões: Indoor, Outdoor, Fachada, Totem, Palco/locação, Letreiro), Modalidade
   (Reparo avulso | Manutenção preventiva), Problema encontrado, Solução aplicada (contadores de caracteres).
2. **Antes** e 3. **Depois** — área "Escolher fotos ou vídeos" (no celular abre a galeria/câmera; no computador também aceita
   arrastar), progresso por arquivo, erro por arquivo em linguagem simples. Cada mídia: miniatura (vídeo com ▶ e duração),
   "Descrição para quem não enxerga" (preenchida com "Antes — <tipo de painel>", editável), ↑ ↓, Remover. Dica fixa: "Enquadre só o
   painel. Não mostre a oficina, rostos, placas de carro nem o nome do cliente sem autorização."
4. **Publicação** — lista do que falta (✓/✗), caixa de confirmação (§4.4) e botão **Publicar** (ou "Tirar do ar"). Salvar rascunho
   sempre disponível. "Excluir trabalho" no fim, em vermelho, com confirmação que diz o nome do trabalho e que não tem volta.

### 5.3 Loja — card de trabalho (início e `/manutencao`)

- Metade **Antes** | metade **Depois**, com a 1ª mídia de cada lado (foto, ou capa do vídeo com ▶); selo "Reparo" ou "Preventiva";
  tipo de painel, problema, solução; "+3 fotos · 1 vídeo" quando houver mais; o card inteiro leva à página do trabalho.
- Início: até 3 publicados (pela ordem) + "Ver todos os projetos" → `/trabalhos` (R-228; antes "Ver todos os trabalhos" → `/manutencao#trabalhos`). `/manutencao`: todos, 3 por linha no
  computador; no celular, uma faixa que desliza (como hoje), com "Ver todos" virando lista.
- Sem trabalho publicado: a seção some (em `next dev` continuam os exemplos marcados "Ilustração · exemplo").

### 5.4 Loja — página de cada trabalho `/manutencao/trabalhos/[slug]` (D-4)

Trilha (Início › Manutenção › Trabalho) · título = tipo de painel · selo da modalidade · Problema e Solução · bloco **Antes** e bloco
**Depois** (computador: lado a lado; celular: um embaixo do outro), cada mídia com legenda · chamada "Seu painel está assim?
Descreva o problema" (→ `/manutencao#solicitar`) e WhatsApp · outros trabalhos. Indexável conforme a mesma chave `SEARCH_INDEXING`;
entra no sitemap só quando publicada.

### 5.5 Loja — `/manutencao` nova (ordem das seções)

Textos abaixo são **rascunho para o dono aprovar**; cada frase vem de uma resposta dele (entre parênteses, a origem).

1. **Herói** — H1 "Manutenção de painéis de LED". Frase: "Você conta o que está vendo, manda fotos e a Infinity responde em minutos
   ou poucas horas (8). Diagnóstico em poucas horas depois que o painel chega (4, D-10), relatório técnico assinado (5) e 90 dias de garantia no serviço, conforme a lei (D-9)." Três selos:
   "4 anos com painéis de LED" (9) · "Atendemos todas as cidades, conforme a agenda" (2b) · "Buscamos o painel — frete à parte" (2b).
   Botões: **Descrever o problema** (→ `#solicitar`) · **Falar no WhatsApp** · link "Acompanhar solicitação". Imagem: o 1º trabalho
   publicado (antes|depois); sem trabalho, a ilustração atual.
2. **O que você está vendo no painel?** — 4 cartões com desenho do sintoma: pontos ou pixels apagados · cores desbotadas ou erradas ·
   áreas pretas (módulo apagado) · linhas, faixas ou imagem distorcida. Cada um: "É isso? Descrever o problema". Mesmos nomes do
   formulário guiado.
3. **Para quem é** — "Qualquer negócio com painel de LED" (2): fachada, loja, igreja, evento, academia, restaurante… (exemplos de
   *tipo* de negócio, não de clientes atendidos — D-8).
4. **Como funciona** — 5 passos: 1. Você conta o que vê e manda fotos (sem nome técnico). 2. A Infinity responde em minutos ou poucas
   horas. 3. O painel chega: você leva ou envia, ou a Infinity busca (frete combinado antes). 4. Diagnóstico em poucas horas, com
   relatório técnico assinado por técnico em eletrônica. 5. Você aprova o orçamento; o reparo sai no prazo combinado (depende da
   quantidade de serviço) e tem 90 dias de garantia, conforme a lei.
5. **Duas formas de cuidar do seu painel** — dois cartões lado a lado (celular: um embaixo do outro), a **preventiva destacada**
   (borda e fundo de destaque, botão principal):
   - *Reparo avulso*: "Quando o painel apresenta defeito: diagnóstico, orçamento, reparo e 90 dias de garantia, conforme a lei." → Descrever o problema.
   - *Manutenção preventiva mensal*: "Acompanhamento todo mês para achar o problema antes que ele apareça na tela." + o que estiver
     incluído **quando o dono disser** (D-7) → "Quero a preventiva mensal" (WhatsApp com mensagem pronta: "Olá! Quero saber da
     manutenção preventiva mensal para o meu painel de LED.").
6. **Antes e depois** (`#trabalhos`) — os cards da §5.3. Some sem trabalho publicado.
7. **Formulário guiado** (`#solicitar`) — o `MaintenanceWizard` atual, sem mudança.
8. **Perguntas frequentes** — `<details>` (abre com toque/teclado, sem hover): Atendem a minha cidade? · Preciso levar o painel? ·
   Quanto tempo demora? · Tem garantia? · O que é o relatório técnico? · Como funciona a preventiva mensal? · Quanto custa? ("depende
   do defeito e do tamanho do painel; você recebe o orçamento e aprova antes") · Preciso saber o nome do defeito? Só respostas
   confirmadas pelo dono.
9. **Chamada final** — "Seu painel está com defeito ou quer evitar que fique?" · Descrever o problema · WhatsApp · Acompanhar
   solicitação.

Sem oficina, sem endereço, sem "certificado", sem número de clientes, sem nota de avaliação, sem prazo de reparo fixo.

### 5.6 SEO

- `pageMetadata` com título "Manutenção de painéis de LED — diagnóstico em horas e relatório técnico" e descrição de até ~155
  caracteres com as mesmas verdades. A indexação continua só com `searchIndexingOpen()`.
- JSON-LD (componente `JsonLd` existente; funções puras novas no `seo.service.ts`, testadas):
  `Service` (`serviceType` "Manutenção de painéis de LED", `provider` = a organização já publicada por `organizationJsonLd`,
  `areaServed` Brasil, `hasOfferCatalog` com as duas modalidades, **sem preço**) e `FAQPage` montado da **mesma lista** que desenha
  as perguntas (fonte única). Honestidade: o Google hoje quase não mostra FAQ em destaque para lojas; a marcação ajuda buscadores e
  IAs a entender a página.
- Página de cada trabalho: `breadcrumbJsonLd` existente; `ImageObject`/`VideoObject` ficam para depois (§7).

### 5.7 Desktop × celular, claro × escuro

- Só tokens `st-*` existentes e classes do Tailwind; **sem mexer no `globals.css`** (L2 do Visual 3 e #113/#119/#125 mexem nele).
- Tudo com toque ≥ 44 px; nada essencial em hover; foco visível; vídeos com pausa; imagens com `width`/`height` reais.
- Capturas para o "sim" do dono: antes/depois de `/manutencao`, início (seção) e as telas novas do painel, em 1440 px e 390 px,
  claro e escuro, com e sem trabalho publicado (dados de teste fictícios, banco `_test`, fotos geradas — nunca de cliente real).

## 6. Plano dos PRs (Fase 2, depois do OK)

| PR | Conteúdo | Testes primeiro | Revisão |
|---|---|---|---|
| **1 — dados + service + painel** | migration + `down.sql` ensaiado; `config/portfolio.ts`; `src/modules/portfolio/` (`portfolio.service.ts`, `media-validate.ts`, `mp4-inspect.ts`, `image-size.ts`); `readRange`/`size` na porta privada; rotas de envio e de leitura do painel; telas `/admin/trabalhos`; menu, papéis, ações, auditoria. **A loja não muda.** | unitários (assinaturas, MP4, tamanhos), banco (`tests/db/portfolio.test.ts`: RBAC, publicar, duas abas, falha de arquivo, tetos), rota (CSRF, tamanho, Range). Prova antes/depois em `docs/evidence/trabalhos/` | `infinity-reviewer` + `infinity-security-review` (upload, painel e permissões) + visual |
| **2 — loja** | `PortfolioCard` com mídia real; seção do início e de `/manutencao` lendo o public-repo (sai o `REAL_CASES = []`); rota pública de mídia; página do trabalho; `/manutencao` nova; `media-src` na CSP; JSON-LD; sitemap | unitários (composição, JSON-LD, FAQ única), rota pública (só publicado, nosniff, Range), E2E curto (página abre, `#solicitar` funciona, vídeo com `playsinline`) | `infinity-reviewer` + `infinity-security-review` (cabeçalhos) + visual |

Carga no PC do dono: um build por vez, nada rodando entre capturas, banco de teste desligado no fim, um push por PR. Risco residual
que a revisão pedir para registrar: peço o número à coordenação com o SHA (próximo livre informado: R-146).

## 7. O que fica fora (agora)

- Converter vídeo no servidor (`ffmpeg`), mover o `moov` para o começo ("faststart").
- Vídeo/foto no S3/R2 ou Cloudflare Stream (adapter privado de objeto); CDN de imagem com tamanhos diferentes.
- Arrastar para ordenar; editar/recortar foto no painel; marca d'água.
- Comparação com "deslizar" antes/depois; galeria em tela cheia.
- Campos de cliente (nome, cidade, depoimento, data do serviço) e avaliações com estrelas.
- `ImageObject`/`VideoObject` no JSON-LD; página por cidade.
- Script que lista arquivos órfãos de `portfolio/`; limpeza automática.
- Corrigir o upload de foto de **produto**, que hoje confia no tipo declarado pelo navegador (`uploadImageAction` usa `file.type`, não
  o conteúdo) — achado de passagem, vai para a coordenação como item próprio.

## 8. Decisões do dono (sim/não)

| # | Pergunta | Recomendo |
|---|---|---|
| D-1 | Só o **Administrador** cadastra e publica trabalhos (Atendimento e Estoque não veem a tela)? | sim |
| D-2 | O vídeo fica **sempre sem som** na loja (som desligado e trilha de áudio desativada)? | sim |
| D-3 | Para publicar, marcar a caixa "não aparece rosto, placa, endereço ou dado do cliente — ou o cliente autorizou — e não aparece a oficina"? | sim |
| D-4 | Cada trabalho ganha **página própria** (bom para o Google e para mandar o link no WhatsApp)? | sim |
| D-5 | O vídeo só toca quando o cliente **toca nele** (economiza dados no celular)? | sim |
| D-6 | Limites: foto até 8 MB, vídeo até 20 MB e 60 s, até 10 fotos e 4 vídeos por trabalho, **1 GB** no total? | sim |
| D-7 | O que a **preventiva mensal** inclui? (ex.: visita no local? limpeza? revisão de fontes, módulos e cabos? relatório todo mês? preço fixo por mês ou por orçamento?) Até responder, o cartão diz só "acompanhamento todo mês" e chama no WhatsApp. | responder |
| D-8 | Na seção "Para quem é", citar exemplos de tipo de negócio (fachada, loja, igreja, evento, academia, restaurante)? | sim |
| D-9 | **Garantia:** quando o cliente é consumidor, a lei (CDC art. 26) já dá 90 dias para reclamar de serviço em bem durável. Escrever "7 dias de garantia da Infinity, **além da garantia da lei**"? (Escrever só "7 dias" pode ser lido como propaganda enganosa.) | sim |
| D-10 | "Diagnóstico em poucas horas" conta **depois que o painel (ou a peça) chega** à Infinity? | confirmar |
| D-11 | A Infinity também **vai até o painel** (atendimento no local)? Se não responder, a página não fala disso. | responder |
| D-12 | O **diagnóstico é cobrado**? Se não responder, a página não fala de preço do diagnóstico. | responder |

### 8.1 Respostas do dono (24/10, pela coordenação)

"Todas as perguntas que você me fez eu sigo com a sua recomendação." D-1 a D-6 e D-8: **sim**. D-9: a página diz **"90 dias de
garantia no serviço, conforme a lei"** (nada de "7 dias"). D-10: o diagnóstico conta **a partir da chegada do painel**. D-7: sem
detalhe por enquanto — o cartão diz só "acompanhamento todo mês" e chama no WhatsApp. D-11 e D-12 sem resposta: a página **não**
fala de atendimento no local nem de diagnóstico grátis ou pago.

Antes de qualquer código, o dono quer ver o visual: prévias estáticas (sem banco e sem build) na pasta `capturas/arq10-previas` da
coordenação, com LEIA-ME. A Fase 2 só começa depois do "sim" visual.

### 8.2 Pacotes da preventiva (dono, 24/10 ~17h20, pela coordenação)

Três pacotes, **preço sob consulta**, botão "Pedir proposta" (WhatsApp com a mensagem do pacote, ou o formulário de contato):
**Essencial** (revisão a cada 3 meses; painel interno pequeno, como igreja ou loja), **Profissional** (todo mês + recalibração de cor +
prioridade; fachada e outdoor; selo "Recomendado" — "mais escolhido" só com prova) e **Total** (todo mês + prioridade + mão de
obra de pequenos reparos inclusa, peças à parte; locadora, casa de show e quem não pode parar). Todos incluem: teste de exibição
completo, troca de LEDs/módulos com defeito pequeno quando possível, medição das fontes, cabos e placa de recepção, limpeza dos módulos
e da ventilação, vedação/oxidação no painel externo, cópia da configuração do controlador e relatório técnico assinado ("com fotos" e "prioridade máxima" saíram na revisão do #129:
o dono não confirmou; ele pode acrescentar pelo painel, §11).
Atendimento: visita no local **ou** o cliente manda o painel (a Infinity busca, frete por conta do cliente). Sem % de desconto e sem
prazo de emergência ("depende da distância, do problema e da disponibilidade"): "condições especiais em reparos para quem tem
contrato" e "prioridade no atendimento". "Não inclui: peças (orçadas à parte), danos por raio, chuva forte, batida ou vandalismo."
Garantia: 90 dias conforme a lei. Na Fase 2 os pacotes ficam numa lista única em `config/` (texto da página, mensagem do WhatsApp e
`hasOfferCatalog` do JSON-LD saem dela; sem preço no JSON-LD).

### 8.3 Respostas do dono (29/11, pela coordenação)

Base em **São Paulo** (pode escrever). Faz: troca de **fonte**, troca e configuração de **receiving card**, **telão de evento**, **letreiro de LED** e painel **de outra marca ou comprado em outro lugar**. O trabalho da esfera foi no **Museu do Amanhã e no Rock in Rio**; pode citar **Coca-Cola e Nestlé**. Tem **Perfil da Empresa no Google**. **2ª rodada:** **vai até o local consertar**, na **cidade de São Paulo** (só a capital); prazo, 90 dias de garantia no serviço, 4 anos e busca com frete continuam valendo. Isto resolve o D-11 (§8.1) para o conserto. **30/11:** troca LED, pixel e módulo no conserto. Efeito no site: [`SEO.md`](SEO.md) §15.

## 9. PR 1 — dados, serviço, envio seguro e tela no painel (a loja não muda)

O dono aprovou as prévias ("prévia sim", 24/10). Este PR entrega o §2 a §5.2; a loja (§5.3 a §5.6) é o PR 2.

| Peça | Onde |
|---|---|
| Tabelas, permissão, CHECKs, rollback | `prisma/migrations/20261029090000_portfolio/`, `docs/rollback/20261029090000_portfolio.down.sql` |
| Limites e textos fixos | `config/portfolio.ts` (os CHECKs da migration repetem os tetos) |
| Validação pura | `src/modules/portfolio/media-validate.ts` (foto: `sanitizeImage`; vídeo: `mp4-inspect.ts`; tamanho: `image-size.ts`) |
| Serviço | `src/modules/portfolio/portfolio.service.ts` (permissão, travas, tetos, auditoria, nada órfão) |
| Envio (1 arquivo por vez) | `src/lib/portfolio-upload-route.ts` + `src/app/api/painel/trabalhos/[id]/midia/route.ts` |
| Leitura no painel (Range, `nosniff`, sandbox, `no-store`) | `src/lib/media-range.ts` + `src/app/(admin)/admin/trabalhos/midia/[mediaId]/route.ts` |
| Telas | `src/app/(admin)/admin/trabalhos/` (lista, cadastrar, editar) e `src/components/admin/portfolio-*.tsx` |
| Menu, rota, ações e painel de impacto | `config/admin-menu.ts`, `config/admin-actions.ts` (`portfolio.*`), `config/admin-action-impact.ts`, `src/components/admin/shell.tsx` |

**Diferenças em relação ao desenho**, todas para menos risco ou menos código: situação/modalidade/fase em texto com CHECK (§2); a leitura
pública (`portfolio.public-repo.ts`) e a prévia do card da loja dentro do cadastro ficam no PR 2, junto com o card novo; `size`/`readRange`
opcionais na porta privada.

**Provas** (`docs/evidence/trabalhos/`): `before.log` (os testes novos falhando antes do código), `after.log` (40 testes: MP4 caixa por
caixa — GPS e som zerados, HEVC, fragmentado, truncado, sobra no fim, duração; foto sem EXIF e com tamanho; SVG/HTML/GIF/PDF/EXE recusados;
Range 206/416; serviço com permissão, duas abas, clique duplo, concorrência, disco que falha ao apagar, tetos; rota com CSRF, tamanho e
permissão antes de ler o corpo), `rollback.log` (ensaio: aplica, cadastra, as travas do banco recusam, volta, aplica de novo e o schema
fica idêntico). No navegador (servidor de dev com banco `_test`): escolher uma foto, enviar, aparecer em "Depois" e publicar com a
confirmação — funcionou de ponta a ponta.

**Limites conhecidos (honestos)**:
- **Vídeo de verdade não foi tocado neste PC**: não há codificador H.264 aqui (sem `ffmpeg`; o Chromium do Playwright não grava H.264). A
  verificação usa MP4 montado caixa por caixa nos testes. Antes do PR 2 ir ao ar, fazer um envio com um vídeo curto gravado no celular do
  dono (no servidor de homologação ou aqui, se ele mandar o arquivo) e conferir que toca no iPhone e no Android.
- Processo que morre entre gravar o arquivo e a linha deixa um arquivo órfão no disco (raro; script de listar órfãos fica fora, §7).
- `removeMedia` apaga o arquivo e depois a linha na mesma transação: se o banco falhar depois do arquivo sair, a linha fica sem arquivo
  (a loja dá 404 para aquela foto) e repetir "Remover" termina o serviço. Impacto pequeno; aceito.
- Capturas para o "sim": `capturas/arq10-pr1/` da coordenação (computador e celular, claro e escuro). As fotos são desenhos com o selo
  EXEMPLO, gravados só no banco `_test`.

### 9.1 Autorrevisão (Opus, só leitura, sobre `6d74c73`) e correções

| Achado | Severidade | Correção |
|---|---|---|
| 1. O middleware do `/admin` (runtime Node) copia o corpo de todo POST com teto de 10 MB (`middlewareClientMaxBodySize`): vídeo de 10–20 MB chegava cortado, e o corpo era lido antes de qualquer checagem | ALTA | rota de envio movida para `/api/painel/trabalhos/[id]/midia` (fora do matcher); `currentUser()` confere a mesma sessão do servidor. Prova com vídeo de 15 MB pelo servidor real: `docs/evidence/trabalhos/review-servidor-real.log` |
| 2. Envio em trabalho publicado ia à loja sem a confirmação de privacidade (D-3) | MÉDIA | o serviço exige `confirmPrivacy` quando publicado (auditado); a tela mostra a caixa antes de liberar o envio |
| 3. Excluir com falha no meio deixava o trabalho publicado com mídia quebrada | MÉDIA | excluir agora tira do ar e grava ANTES de apagar arquivos; repetir termina o serviço |
| 4. Bytes do som/telemetria e data da gravação ficavam no MP4 | MÉDIA | amostras das trilhas desativadas zeradas pelas tabelas; datas de `mvhd`/`tkhd`/`mdhd` zeradas; tabela que aponta para fora do `mdat` é recusada |
| 5. Sem saída quando o navegador não gera a capa (risco no iPhone) | MÉDIA | "Escolher foto de capa" no item; captura da capa com `play()` + pausa (Safari). O teste real achou e corrigiu um bug (o campo era limpo antes de ler a foto) |
| 6–8, 11, 12, 14 | BAIXA | duração ≥ 1 ms e lado ≤ 20000 no inspetor; todas as entradas de codec conferidas; `free`/`skip`/`wide` zeradas; UUID em maiúsculas; resposta de mídia em fluxo de 1 MB (sem o arquivo inteiro na memória); foco visível no rádio, região `aria-live` sempre presente, ↑ ↓ com o nome do item |
| 10 | BAIXA | com filtro, a lista esconde a ordem ("use a aba Todos") |
| 13 | BAIXA | `stepUpExempt` escrito em publicar e excluir (mesma classe de "Publicar produto") |
| 9 | BAIXA | os textos do painel falam da loja: **PR 1 e PR 2 entram juntos** (pedido na descrição dos PRs) |
| 15 | BAIXA | doc: corpo máximo 24 MB; `df -h` do servidor é tarefa da coordenação antes do merge |

### 9.2 Revisão independente do #128 (`7d55758`, APROVADO COM RESSALVAS) e correções

| Achado | Correção |
|---|---|
| M-2: só som e GPS eram zerados no `mdat`; um vídeo cortado sem reconverter pode guardar os quadros cortados (rosto, placa) | no `mdat` fica SÓ o que as trilhas de vídeo mantidas apontam; todo o resto vira zero; trilha de vídeo sem tabela de quadros é recusada (testes `trimmedVideo` e "sem tabela"; `docs/evidence/trabalhos/review128-*.log`) |
| M-1: a foto passa pelo `image-sanitize` da `main`, que ainda deixa dados depois do fim do JPEG | corrigido no #126 (entrou pelo #130, `main` bef62e4); este PR incorporou a `main` e ganhou o teste "JPEG com dado depois do fim + GPS → removido" na validação (foto e capa) e na rota de Trabalhos (o arquivo GUARDADO). Falha com a limpeza antiga e passa com a nova: `docs/evidence/trabalhos/m1-{before,after}.log` |
| Baixa: editar texto de trabalho já publicado não pedia a confirmação | o serviço exige `confirmPrivacy` (auditado); a tela mostra a caixa quando publicado |
| Baixa: remover apagava o arquivo antes da linha | a linha sai primeiro e os arquivos depois, na mesma transação (falha do disco = a linha volta); capa antes do vídeo |
| Baixa: sem teste do 429 | teste do envio 61 em 10 min (`tests/db/portfolio-upload-route.test.ts`) |
| Baixa: os 60 s só pelo `mvhd` | também pela duração da trilha de vídeo (`mdhd`); sem `mdhd` = recusado |

Os testes de banco novos rodam no CI (PC do dono com a fila cheia em 24/10).

**Re-revisão do #128 (`8027b34`): M-2 aprovada; MÉDIA nova e baixas corrigidas.**

| Achado | Correção |
|---|---|
| MÉDIA: MP4 hostil de ~0,5 MB com ~130 mil pedaços estourava a pilha (a rota dava 500) e 5.000 `mdat` + 100 mil pedaços paravam a loja por segundos | tetos: 16 `mdat`, 20 mil pedaços, 50 mil amostras (um vídeo de 60 s de celular fica muito abaixo); laço em vez de *spread*; varredura única do `mdat`; acima do teto = 400 "vídeo inválido", na hora (testes com tempo-limite; prova `review128b-before.log`: o código anterior quebrava com erro interno) |
| Baixa: trilha com duração 0 ou tabela de tempos (`stts`) que não bate com a de quadros | recusadas |
| Baixa: na remoção com falha, a linha podia voltar apontando para uma capa já apagada | ordem nova: linha → arquivo principal (falhou = volta tudo) → capa com 3 tentativas; se a capa ainda falhar, a linha sai de vez e a capa fica anotada na auditoria (`portfolio.media.file_pending`) para limpeza; nunca linha sem arquivo |
| Baixa: corte feito só pela lista de edição (`elst`) mantém os quadros cortados no arquivo | limite conhecido (o servidor não reconverte); a tela de envio pede ao dono para salvar o corte como **vídeo novo** antes de enviar |

Ideia nova para `infinity-security-review` (roteiro "upload malicioso"): rota de upload sob o matcher do middleware Node — o Next guarda até
`middlewareClientMaxBodySize` na memória e corta o corpo. Vai para a coordenação (vigilância).

## 10. PR 2 — a loja (`/manutencao` nova, card de antes e depois, página do trabalho, início, SEO)

Segue as prévias aprovadas ("prévia sim", 24/10) e o §5.3–§5.6. **Entra junto com o PR 1** (os textos do painel falam da loja).

| Peça | Onde |
|---|---|
| Leitura pública (só publicado; endereço da rota pública, nunca chave) | `src/modules/portfolio/portfolio.public-repo.ts` (+ `portfolio-files.ts`, compartilhado com o painel) |
| Arquivo público (tipo do banco, `nosniff`, sandbox, Range em fluxo, `public, max-age=3600`) | `src/app/(storefront)/manutencao/trabalhos/midia/[id]/route.ts` |
| Textos da página (fonte única: página, mensagens do WhatsApp e JSON-LD) | `config/maintenance-page.ts`; os **pacotes** vêm do que o dono salva no painel (§11, `maintenance-plans.public-repo.ts`), e a resposta da preventiva nas perguntas sai deles (nunca contradiz a edição) |
| Página nova | `src/app/(storefront)/manutencao/page.tsx` (+ `components/store/symptom-art.tsx`) |
| Card e vídeo | `components/store/portfolio-card.tsx` (fotos reais; ilustração só sem foto), `components/store/portfolio-video.tsx` (sem som, toca ao tocar, "Pausar" à vista) |
| Página do trabalho | `src/app/(storefront)/manutencao/trabalhos/[slug]/page.tsx` (404 se não publicado; trilha e JSON-LD de breadcrumb) |
| Início | `src/app/(storefront)/page.tsx` (até 3 publicados, "Ver todos os trabalhos") |
| SEO | `maintenanceServiceJsonLd` e `faqJsonLd` (sem preço), sitemap com a página de cada trabalho publicado, lista de páginas indexáveis no teste, `media-src 'self'` na CSP |
| Prévia do card no cadastro | `src/app/(admin)/admin/trabalhos/[id]/page.tsx` (o mesmo `PortfolioCard`) |

Provas: `docs/evidence/trabalhos-loja/before.log` (testes falhando antes) e `after.log` (56 testes + CSP). Capturas ANTES (loja de
hoje, em `next dev`, sem número de WhatsApp configurado) e DEPOIS (com trabalhos de EXEMPLO e um número fictício no banco `_test`) em
`capturas/arq10-pr2/` da coordenação. Em produção, sem trabalho publicado, a seção "Antes e depois" e a do início somem (como hoje).

## 11. Pacotes de manutenção editáveis no painel (pedido do dono, 24/10)

"Deixa essa parte dos pacotes de manutenção de uma forma que dê para mim mudar os itens e o que vai ter." Tela **Páginas do site ›
Pacotes de manutenção** (`/admin/pacotes`).

- **O que o dono muda:** cada pacote (nome, para quem é, frequência da revisão, itens a mais — acrescentar, tirar, reordenar —, selo
  opcional como "Recomendado", mostrar ou não na loja, ordem por ↑ ↓) e os textos comuns ("Todos os pacotes incluem", "Não inclui", as
  formas de atendimento). **Sem campo de preço:** continua "sob consulta".
- **Onde fica:** um documento JSON na configuração `maintenance.plans` (tabela `settings` — **sem migration**). Enquanto o dono não
  salva, valem os padrões de `config/maintenance-plans.ts` (a prévia aprovada); **nada é gravado por seed**. Salvo estragado (não
  deveria acontecer) também volta aos padrões: a página nunca quebra.
- **Segurança:** `settings.write` (só o Administrador) no serviço; salvar pede o **código do aplicativo** (`store.maintenance_plans`,
  `stepUp`: é texto que vira compromisso na loja — com sessão roubada, "pague por Pix na chave X" seria golpe em nome da loja, mesmo motivo
  da política, P-11 do #69); auditoria com o antes e o depois; **texto puro** (recusa `<`, `>` e caracteres de controle; a página ainda
  escapa tudo); limites de tamanho e quantidade; objeto estrito (campo de preço ou extra = recusado); duas abas: quem salva manda a versão
  que abriu, e versão velha é recusada sem sobrescrever.
- **Leitura da loja:** `maintenance-plans.public-repo.ts` (só pacotes ativos, na ordem); a página, as mensagens do WhatsApp e o JSON-LD
  saem dele (PR 2).
- **Peças:** `config/maintenance-plans.ts`, `src/modules/maintenance-plans/` (`maintenance-plans.model.ts` puro e testado,
  `maintenance-plans.service.ts`, `maintenance-plans.public-repo.ts`), `src/app/(admin)/admin/pacotes/`,
  `src/components/admin/maintenance-plans-form.tsx`, `config/admin-actions.ts`, `config/admin-action-impact.ts`, menu.
- **Rollback:** `git revert` do commit; se o dono já salvou, a linha `maintenance.plans` fica na tabela sem uso (pode ser apagada com
  `DELETE FROM settings WHERE key = 'maintenance.plans'` depois do revert; a auditoria guarda o conteúdo).
- **Testes:** `src/modules/maintenance-plans/__tests__/maintenance-plans.model.test.ts` (8, sem banco: padrões, limpeza, HTML recusado,
  limites, sem preço, ids, leitura com padrão) e `tests/db/maintenance-plans.test.ts` (permissão, padrões sem linha no banco, salvar +
  auditoria, só ativos na loja, duas abas, HTML recusado sem gravar) — este roda no CI (a coordenação pediu para não rodar suíte com
  banco no PC durante a fila cheia de 24/10).

## 12. Instalação, outros serviços e capa automática do vídeo (Arquiteto 30, 06/11/2026)

Pedido do dono (06/11): "adicionar alguns dos meus trabalhos, mas não necessariamente são manutenções, mas sim instalações e etc […] também
é muito chato a parte de adicionar vídeos, pois eu sempre preciso tirar um print da capa do vídeo". Base `main` 60ab6a19. **Tem migration
(alto risco):** OK da Coordenação 8 antes de escrever. **Mudança do dono no meio (06/11, pela coordenação):** "deixa eu poder escrever novos
tipos ou modificar os existentes por nome" — os tipos deixaram de ser uma lista fixa e viraram uma **tabela editável no painel**.

### 12.1 O que existia (lido no código)

- `portfolio_cases.kind` era texto com **CHECK** no banco (`IN ('repair','preventive')`, migration `20261029090000_portfolio`): "Instalação"
  exigia migration. O card da loja tinha uma **cópia** própria dos rótulos ("Reparo"/"Preventiva"), fora de `config/portfolio.ts`.
- A **capa automática já existia** (`portfolio-uploader.tsx`, `posterFrom`): `<video>` SOLTO (fora da página) + canvas no quadro de 1 s.
  Falhava e caía em "Falta a capa do vídeo → Escolher foto de capa" (o "print" do dono). **Causa raiz (achada no teste): a CSP do site
  (`media-src 'self'`, PR 2) recusa o vídeo aberto por `URL.createObjectURL` (endereço `blob:`)** — em QUALQUER navegador o `<video>`
  dava erro na hora ("Media load rejected by URL safety check") e a capa nunca saía. Provado nas capturas ANTES (Chrome do computador e
  celular). Agravantes também corrigidos: vídeo fora do documento (o Safari do iPhone não carrega nem decodifica), `preload` ignorado no iOS,
  `play()` sem prazo, nenhuma espera pelo quadro, e o quadro de 1 s podia ser **preto** (vídeo que começa escuro).
  Pior: sem capa, o vídeo inteiro (até 20 MB) subia, era recusado e subia de novo depois da foto.
- Todo vídeo no banco **tem** capa (CHECK `portfolio_media_kind_check`): não há "vídeo sem capa" para consertar; as capas atuais são as
  fotos/prints que o dono escolheu — **não foram tocadas**.

### 12.2 O que mudou

| Peça | Onde |
|---|---|
| **Tipos de serviço editáveis** (tabela `portfolio_kinds`: código estável, nome, ordem, ativo, "É manutenção"); 4 iniciais: Reparo, Preventiva, Instalação, Outro serviço. Tela **Trabalhos › Tipos de serviço** (`/admin/trabalhos/tipos`): criar, renomear (só o nome — o código/endereço fica), marcar "É manutenção", ordenar ↑ ↓, desativar (some dos cadastros novos e dos filtros; o trabalho fica) e excluir **só** tipo sem trabalho; nome obrigatório, até 40, texto puro, único sem diferenciar maiúsculas; sempre fica um ativo. `portfolio.write` + auditoria (`portfolio.kind.*`) | `src/modules/portfolio/portfolio-kinds.service.ts`, `src/app/(admin)/admin/trabalhos/tipos/` |
| Banco: tabela `portfolio_kinds` + `portfolio_cases.kind` vira chave estrangeira (RESTRICT) no lugar do CHECK fixo; índice único de expressão no nome (`lower(btrim(name))`); nenhuma linha de trabalho muda | `prisma/migrations/20261106120000_portfolio_kinds`; rollback `docs/rollback/20261106120000_portfolio_kinds.down.sql` (ensaiado: `docs/evidence/trabalhos-instalacao/rollback.log`) |
| Textos: dois jeitos, pela opção "É manutenção" do tipo — manutenção: Problema encontrado / Solução aplicada (os trabalhos já publicados não mudam de texto); qualquer outro tipo: O que o cliente precisava / O que foi feito (genérico para o que o dono criar) | `config/portfolio.ts` (`PORTFOLIO_TEXT`, `kindText`); o card deixou de ter cópia própria dos rótulos |
| Painel: "Tipo de serviço" com os tipos ATIVOS da tabela (mais o atual do trabalho, se desativado), campos e dicas que mudam com o tipo, link "Criar ou renomear tipos", coluna "Tipo" e filtro por tipo na lista (`?tipo=<código>`), botão "Tipos de serviço" | `portfolio-case-form.tsx`, `admin/trabalhos/page.tsx`, `admin/trabalhos/[id]/page.tsx`, `admin/trabalhos/novo/page.tsx` |
| **CSP**: `media-src 'self' blob:` **só nas páginas do painel** (`/admin/...`); a loja continua `media-src 'self'` — uma CSP por resposta (revisão r220 B-2) | `config/security-headers.ts` (`mediaBlob`), `next.config.ts`; testes `tests/db/ops.test.ts` e `config/__tests__/next-config-csp.test.ts` (o mesmo casador de caminhos do Next) |
| **Capa automática nova**: o `<video>` entra na página (2 px, invisível, sem clique), `load()` explícito, `play()` mudo para destravar o Safari, espera o quadro (`requestVideoFrameCallback`), tenta 1 s, 0,5 s, 2 s, ¼ e ½ do vídeo e **pula quadro preto/vazio** | `src/components/admin/video-poster.ts` (partes puras testadas) |
| Se o navegador mesmo assim não conseguir: o item mostra **o próprio vídeo** — "Usar este quadro como capa" (um toque) ou "Escolher uma foto"; o vídeo só sobe depois, **uma vez** | `poster-picker.tsx`, `portfolio-uploader.tsx` |
| **Trocar capa** de vídeo já enviado (quadro do vídeo ou foto); em trabalho publicado pede a confirmação de LGPD (D-3) | `poster-changer.tsx`; rota `POST /api/painel/trabalhos/[id]/midia/[mediaId]/capa`; `replacePoster` no serviço |
| Loja: página nova **`/trabalhos`** (todos os tipos, filtro por tipo com links `?tipo=<código>`, só tipos ATIVOS com trabalho publicado, na ordem e com o nome do painel; SEO pelo `pageMetadata`, canonical `/trabalhos`, no sitemap com a data do trabalho mais recente); `/manutencao` mostra só os tipos marcados "É manutenção" + "Ver todos os trabalhos, inclusive instalações"; início: título "Trabalhos da Infinity" **só** quando há trabalho publicado de tipo que não é manutenção (senão o texto de sempre), "Ver todos" → `/trabalhos`; página do trabalho com os nomes do tipo e trilha por "Trabalhos"; rodapé › Serviços › Trabalhos | `src/app/(storefront)/trabalhos/page.tsx`, `manutencao/page.tsx`, `page.tsx`, `manutencao/trabalhos/[slug]/page.tsx`, `layout.tsx`, `seo.service.ts` |
| Endereço da capa com a "versão" (`?v=capa&c=<resumo da chave>`): trocar a capa fura o cache de 1 h do Cloudflare; a chave nunca vai à tela | `portfolio-files.ts` (`posterRev`), `portfolio.public-repo.ts`, `portfolio-media.tsx` |

O endereço de cada trabalho continua `/manutencao/trabalhos/<slug>` (já indexado; nada de redirecionamento).

### 12.3 Segurança do envio da capa (skill `infinity-security-review`)

- A capa nova passa pelas **mesmas** defesas do envio de vídeo, na mesma ordem (`guardPanelUpload`: mesma origem → tamanho declarado
  ≤ 2 MB + folga → `portfolio.write` → multipart → o MESMO limite por pessoa) e depois por `validatePortfolioPoster`: tipo pelo
  **conteúdo** (JPG/PNG/WebP), até 2 MB, imagem percorrida e sem EXIF/GPS nem dado depois do fim do JPEG. SVG, HTML, GIF, PDF: recusados.
  A mesma função valida a capa do envio do vídeo (uma regra só).
- Serviço: trava da fila de mídia + `FOR UPDATE` no trabalho; o vídeo precisa ser **daquele** trabalho (id trocado à mão = 404); foto
  não tem capa; publicado exige a confirmação; teto de espaço conta (nova − antiga). Ordem: grava a capa nova → troca a linha →
  apaga a antiga (3 tentativas; se falhar, `portfolio.media.file_pending` na auditoria). Falhou antes de trocar = a nova sai do disco.
- **CSP afrouxada só em `media-src` com `blob:`, e só no PAINEL** (r220 B-2; a loja não recebe): um endereço `blob:` só existe se um script DA PRÓPRIA página o criou (mesma origem), então
  não abre fonte de fora; quem consegue rodar script na página já teria XSS. As rotas de arquivo continuam com a CSP própria e restrita
  (`default-src 'none'; …; sandbox`, `src/lib/media-range.ts`). `img-src` já tinha `blob:` desde a Etapa 22.
- Nada de dependência nova nem ffmpeg no servidor: o quadro é tirado **no navegador**; o servidor só aceita a imagem que valida.

### 12.4 Riscos e o que fica de fora

- O caminho do **iPhone de verdade** não tem prova automática (o E2E roda no Chrome; o caso "navegador que não abre o vídeo" usa o
  Chromium sem H.264). Mesmo que a capa automática falhe num aparelho, o dono escolhe o quadro com um toque — nunca print. Confirmar no
  celular do dono depois do deploy.
- `/trabalhos?tipo=…` aponta o canonical para `/trabalhos` (uma página só para o Google).
- Achado anterior a este PR (anotado na vigilância da coordenação): logo depois de "Criar e enviar fotos", o aviso flutuante tira `?msg` do endereço e o Next remonta a tela ~1 s depois; um arquivo escolhido nesse intervalo se perde (nada fica gravado pela metade). O E2E abre a página do trabalho limpa antes de enviar.
- E2E do caso "navegador sem H.264" fica num arquivo próprio (`tests/e2e/trabalhos-sem-h264.spec.ts`): o Playwright só troca de navegador por arquivo, e o `trabalhos.spec.ts` usa o Google Chrome.
- Rollback: código primeiro (`git revert` + deploy) e depois o `down.sql`, que passa todo trabalho de tipo que não é reparo/preventiva para `repair` (o tipo antigo de cada um fica na auditoria, `portfolio.kind.rollback`), apaga a tabela de tipos e volta o CHECK — sem apagar trabalho, foto ou vídeo.
- Renomear tipo não muda endereço: o filtro usa o código estável (criado do nome na hora de criar). Tipo criado pelo dono ganha selo neutro (cinza); só Preventiva (verde) e Instalação (azul) têm cor.

### 12.5 Testes e provas

- `config/__tests__/portfolio-kinds.test.ts` (o que a migration cria e o rollback faz, textos, código, SEO), `src/components/admin/__tests__/video-poster.test.ts`
  (instantes e quadro vazio), `media-validate.test.ts` (+3: capa pelo conteúdo), `tests/db/portfolio-kinds-poster.test.ts` (tipos editáveis: criar, nome único/limpo, renomear, excluir só sem uso, desativar, ordem, permissão, filtros da loja; tipos no
  serviço e no banco, filtro da loja, trocar capa — serviço e rota), `seo.service.test.ts` (página indexável e sitemap).
- E2E `tests/e2e/trabalhos.spec.ts` (Google Chrome — o CI instala): computador e celular cadastram instalação, enviam o vídeo sem escolher
  capa (a capa vai junto e **não é preta**), trocam a capa por um quadro, publicam; a loja mostra em `/trabalhos` e não em `/manutencao`;
  navegador sem H.264 pede quadro ou foto e envia o vídeo **uma vez**; gerenciador de tipos no computador e no celular (criar, renomear, duplicado recusado, vira opção no cadastro, desativar, excluir sem uso, "em uso" não exclui). Vídeo de exemplo desenhado: `tests/fixtures/trabalhos/exemplo-h264.mp4`
  (gerador: `scripts/e2e/make-portfolio-video.ts`).
- Provas: `docs/evidence/trabalhos-instalacao/{before,after,rollback}.log`. Capturas antes/depois (1440 e 390, claro e escuro): pasta
  `portfolio/2026-11-06-trabalhos-instalacao/` da coordenação.

### 12.6 Revisão independente r220 (`ed8adec0`, APROVADO COM RESSALVAS 0/0/1/6) e correções

| Achado | Correção |
|---|---|
| M-1 escopo maior que o CHECK | coberto: o próprio dono pediu tipos editáveis (06/11); a coordenação registra no PR |
| B-1 rollback publicaria instalação como "Reparo" | o down.sql volta esses trabalhos a **rascunho** (`status = 'draft'`, sem data de publicação) e guarda tipo, situação e data antigos na auditoria; ensaiado de novo com instalação publicada (`rollback.log`) |
| B-2 `blob:` no site inteiro | só nas páginas do painel: `next.config.ts` com duas regras que nunca se sobrepõem (`/:path((?!admin(?:/|$)).*)` e `/admin/:path*`); teste com o casador do Next prova uma CSP por caminho (o teste achou e eliminou uma regra `/admin` duplicada) |
| B-3 `/trabalhos` vazia no Google | entra no sitemap e é indexável **só** com trabalho publicado |
| B-4 tipo padrão da coluna excluível | "Reparo" (`PORTFOLIO_DEFAULT_KIND`, o DEFAULT da coluna) pode ser renomeado ou desativado, nunca excluído (serviço + tela + teste) |
| B-5 RISK_REGISTER | junção com a `main` quando a coordenação pedir; R-208 não usado (a coordenação libera) |
| B-6 restos | comentário do rodapé corrigido; aviso na tela de Tipos quando o tipo tem trabalho publicado e a opção "É manutenção" mudaria os textos e a página de Manutenção. O passo do Chrome no CI segue para conferir no runner do PC |

## 13. Projetos e vídeo que toca ao rolar (Arquiteto 52, 21/12/2026) — PR 1, sem migration

**Pedido do dono (20 e 21/12):** uma página de **Projetos** com os projetos dele ("assim como a página de trabalhos, com fotos, vídeos e etc") e o vídeo que "toca só da pessoa rolar a tela, como se já estivesse tocando, é assim que o Mercado Livre faz", mantendo a qualidade e sem pesar no servidor nem no celular. Aprovou o menu "Projetos" e a **versão Melhor** do protótipo (540 px, ~1 Mbps).

- **Projetos = o mesmo cadastro dos Trabalhos** (mesma tabela, mesmo painel `/admin/trabalhos`, mesma rota de mídia). Nada de segunda fonte de verdade. Decisão e rollback: `coordenacao/portfolio/2026-12-21-projetos-pr1/processo/decisao-projetos-x-trabalhos.md`.
- **Endereços indexados não mudam:** a lista segue em `/trabalhos` e cada projeto em `/manutencao/trabalhos/<slug>`. O nome visível vira "Projetos" (menu principal, rodapé, título, H1, trilha, 404). `/projetos` e `/projetos/<slug>` são só **atalhos 308** para esses endereços (fora do sitemap; o slug é validado, sem redirecionamento aberto).
- **Lista:** card com capa vertical 4:5 (vídeo do depois > vídeo do antes > foto), tipo, nome, necessidade/o que foi feito e "Ver o projeto" (`project-card.tsx`). O botão do vídeo não fica dentro de link; os links são o nome e o "Ver o projeto".
- **Componente `ScrollVideo`** (`src/components/store/scroll-video.tsx`; regras puras em `src/lib/scroll-video-policy.ts`; pesquisa em `coordenacao/marketing/videos-verticais/PESQUISA_VIDEOS_VERTICAIS.md` §11): sem som, começa com ≥ 60% visível, para ao sair/aba escondida, **no máximo 1 tocando por vez no celular (3 no computador)**, repete 3 vezes e para na capa com ▶, **um botão** tocar/pausar (≥ 44 px). Capa = `<img>` leve (o vídeo nunca é o LCP); o arquivo só ganha `src` a ~1/3 de tela de aparecer. Com reduzir movimento, economia de dados, 2G ou navegador que recusa (iPhone em baixa energia): **só capa + ▶, nenhum byte de vídeo antes do toque**. Substitui o antigo `portfolio-video.tsx` (só tocava no clique) na página do projeto.
- **Uma versão só do vídeo** (540 px, ~1 Mbps, H.264, sem som, faststart), conversão **fora do servidor** antes do envio, passo a passo em [`GUIA_VIDEO_AO_ROLAR.md`](GUIA_VIDEO_AO_ROLAR.md). O servidor continua sem ffmpeg e **recusa MP4 fragmentado** (arquivos gravados no navegador não servem; usar HandBrake ou similar).
- **Cache:** o arquivo de **vídeo** da rota de mídia passa a `public, max-age=86400` (o id muda a cada envio); foto e capa seguem em 3600. Tirar do ar some da origem na hora e do navegador de quem já viu em até 1 dia.
- **Fora deste PR:** vídeo na galeria do produto (PR 2, risco alto), faixa na página inicial (PR 3), "Pausar todos", dados estruturados de vídeo (`VideoObject`), Cloudflare/R2/Stream (nada mudou).
- **Rollback:** reverter o PR (sem migration e sem dado novo). Nenhum endereço indexado mudou.

## 14. Reparo fora de Projetos (R-225) e celular (R-226) — Arquiteto 56, 27/12/2026, sem migration

**Pedido do dono (27/12):** "eu so queria tirar esse repero da pagina de projetos, por que isso justamente nao é um projeto"; e que o cliente role menos para ver os projetos e ache a manutenção no celular. Desenho aprovado: "sim, aprovo a opção B e os cartões de Projetos" (`coordenacao/portfolio/2026-12-27-celular-manutencao/processo/`).

### 14.1 O que muda
- **R-225:** `/trabalhos` (lista, filtros, total do "Todos", indexação e entrada no sitemap) conta só tipos com "É manutenção" **desmarcado**. `?tipo=` de um tipo de manutenção age como tipo inexistente (mostra "Todos"). O reparo continua na página inicial, em `/manutencao` e na própria página (`/manutencao/trabalhos/<slug>`, que segue no sitemap). Na página de um trabalho de manutenção a trilha passa por Manutenção (antes: Projetos) e a lista de outros trabalhos mostra só manutenção; na página de um projeto, só projetos. Em `/manutencao` o link deixa de prometer "todos os trabalhos".
- **R-226, início (só abaixo de 768 px):** botões "Comprar peças" (`/c`) e "Consertar painel" (`/manutencao`) sob a frase de abertura; a ficha "Manutenção de painéis" passa a 2ª da fileira. Computador sem mudança.
- **R-226, Projetos:** cartão compacto 4:5 com **uma** mídia (o "depois"; sem ele, o "antes"), tipo e nome; o cartão inteiro é um link. 2 colunas no celular, 3 no tablet, 4 no computador. 8 primeiros e "Ver mais projetos" (`?pagina=N`, cumulativo; funciona sem JavaScript; com JavaScript a rolagem não muda; sem ele, o navegador vai ao 1º cartão novo). **Na lista o vídeo não toca nem baixa:** só a capa e o ▶; ele toca na página do projeto (muda o que o §13 dizia sobre a lista).
- **Intocados:** feed, preço, estoque, títulos e JSON-LD de produto (Merchant Center em análise); a seção de projetos do início e o restante de `/manutencao`.

### 14.2 Impacto
- Sem migration, sem dado novo, sem permissão nova. Só leitura do que já era público; nenhuma mídia passa a ser acessível ou deixa de ser.
- Google: `/trabalhos` passa a ter título e descrição sem falar em conserto; só com manutenção publicada ela fica `noindex` e fora do sitemap (antes: indexável). Endereços não mudam.
- O cartão da lista não mostra mais os dois textos nem "+N fotos · M vídeos"; eles continuam na página do projeto (textos e todas as mídias).

### 14.3 Cenários de falha
| Cenário | Comportamento |
|---|---|
| Nenhum projeto (só manutenção publicada) | Aviso "Nenhum projeto publicado ainda.", `noindex`, fora do sitemap |
| `?tipo=` de manutenção, inventado ou desativado | Mostra "Todos"; sem erro |
| `?pagina=` 0, negativa, texto, gigante ou repetida | Vira 1 (ou a última página que existe); nunca erro nem lista vazia |
| Mídia do cartão não carrega, ou vídeo sem capa | Ilustração neutra no mesmo quadro 4:5 (sem mudar o layout) |
| Dono marca "É manutenção" num tipo em uso | Os trabalhos saem de Projetos e entram em Manutenção na hora (o painel avisa) |
| Sem JavaScript | Filtros, "Ver mais" e cartões são links |
| Tela de 320 px | Os dois botões continuam lado a lado, sem rolagem horizontal |

### 14.4 Volta (rollback)
Reverter o PR e publicar de novo. Sem migration e sem dado gravado: nada a desfazer no banco. Endereços com `?pagina=` passam a mostrar a lista inteira (o parâmetro é ignorado).

### 14.5 Pendência anotada (fora deste PR)
O link da seção de projetos do início dizia "Ver todos os trabalhos" e leva a `/trabalhos`, que não lista mais manutenção: desde o R-228 o texto é "Ver todos os projetos" (visual e destino iguais). A ordem nova e o celular de `/manutencao` estão em [`MANUTENCAO_CELULAR.md`](MANUTENCAO_CELULAR.md).
