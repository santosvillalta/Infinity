# Arquiteto 13 — foto de produto acima de 1 MB e "Indisponível" na vitrine

Escrito **antes** da correção (regra "Segurança e dinheiro vêm antes de prazo" do `CLAUDE.md`). Dois bugs achados pelo dono em
29/10/2026, com a loja no ar (`c658613`), enquanto cadastrava produtos. Nenhum dos dois mexe em cobrança, estorno, reserva ou
pedido; o 2º muda o que a loja MOSTRA sobre estoque, por isso segue o rito completo.

## Bug 1 — "Application error … Digest: 34372139@E394" ao enviar foto

### Causa (conferida no código)

A foto de produto ia por Server Action (`uploadImageAction`, `src/app/(admin)/admin/produtos/actions.ts`, formulário do
`ImageDropzone`). O Next 15.5 limita o corpo de toda Server Action a **1 MB** (`next.config.ts` não define
`serverActions.bodySizeLimit`); acima disso a leitura é interrompida com `Body exceeded 1 MB limit` **antes** de a ação rodar, e o
formulário recebe a tela de erro genérica. O desenho do R-10 (`docs/05-seguranca/R-10_FOTO_PRODUTO_CONTEUDO.md`, seção "Limite de
1 MB") já tinha registrado isso e proposto a saída: rota própria, no molde das rotas de envio que já existem
(`/api/painel/trabalhos/[id]/midia`, `/api/pos-venda/fotos`).

As outras camadas não cortam uma foto de 5 MB: nginx `client_max_body_size 30m` (`scripts/deploy/05-proxy.sh`), Cloudflare
100 MB no plano gratuito, middleware do `/admin` 10 MB.

### Correção

- Rota nova `POST /api/painel/produtos/[id]/fotos`, **fora** de `/admin/*` (como a de Trabalhos: o middleware do painel copiaria o
  corpo antes de qualquer checagem). **Uma foto por envio.** Defesas, nesta ordem, antes de ler o corpo: sessão do painel
  (`currentUser`) → mesma origem (CSRF) → tamanho declarado (sem `Content-Length`, recusa) → `products.write` → multipart → limite
  por pessoa → id do produto (UUID). Depois: tamanho real → `sanitizeImage` (R-10, sem mudança) → armazenamento → `addImage`
  (auditoria `product.image.added`, sem mudança).
- A gravação (a mesma de antes: `sanitizeImage` → armazenamento → `addImage`) sai da Server Action para
  `src/lib/product-image-upload-route.ts`; a ação antiga é removida (nenhuma outra tela a usa). O envio com progresso
  (`src/components/admin/upload-xhr.ts`) passa a ser o mesmo da tela Trabalhos.
- A tela (`ImageDropzone`) envia as fotos **uma a uma**, mostra o andamento e o erro de cada uma em português simples e recarrega a
  aba Fotos no fim. Foto acima de 5 MB é avisada **antes** de enviar; se mesmo assim passar, o servidor responde 413 com a mesma
  mensagem — nunca a tela de erro.
- Limites coerentes, do menor para o maior: foto 5 MB (`MAX_IMAGE_BYTES`) < corpo do envio 5,5 MB (`MAX_IMAGE_REQUEST_BYTES`) <
  middleware do painel 10 MB < nginx 30 MB < Cloudflare 100 MB. Um teste lê o `05-proxy.sh` e falha se o nginx ficar abaixo do
  corpo do envio. As Server Actions continuam com o limite padrão de 1 MB (não aumentar: vale para TODA ação, inclusive as
  públicas).

### Cenários de falha

| Cenário | Comportamento |
|---|---|
| Foto de 1–5 MB | aceita (antes: tela de erro) |
| Foto acima de 5 MB | recusada antes de enviar; no servidor, 413 com "tem mais de 5 MB" |
| Arquivo falso (HTML como .jpg), EXIF/GPS | igual ao R-10: recusado / metadados fora |
| Clique duplo / reenvio | o botão fica desligado durante o envio; reenviar grava a foto de novo (duplicada, removível na aba Fotos; sem efeito em dinheiro, estoque ou acesso — como antes) |
| Rede cai no meio | só aquela foto falha, com "A conexão caiu"; as já enviadas ficam |
| Sessão vencida | 401 "Sua sessão terminou. Entre de novo e repita o envio." |
| Outra origem (CSRF) | 403 sem ler o corpo |
| Papel sem `products.write` | 403 antes de ler o corpo |
| `id` forjado (`../`) | 404 antes de gravar |
| Armazenamento fora do ar | 500 "Não foi possível enviar agora"; nada registrado para aquela foto |
| Muitos envios seguidos | 429 com o tempo de espera (limite por pessoa, instância única) |

### Rollback

Reverter o commit. Sem migration, sem dado novo; as fotos enviadas pela rota nova são linhas `product_images` comuns.

## Bug 2 — produto COM estoque aparece "Indisponível" na vitrine

### Causa (conferida no código)

Duas contas diferentes para a mesma pergunta:

- **Cartão** (início, catálogo, busca, relacionados — `toCard` em `catalog.service.ts`) e o selo da página usavam
  `publicAvailability` (`products.public-repo.ts`), que lê as colunas de cache `stock_on_hand_cached − stock_reserved_cached` do
  PRÓPRIO produto. Para **kit montado com peças** (`bundleStockMode = from_components`, ex.: "Kit 10 receiving cards") essas
  colunas ficam sempre em 0: o kit não tem movimento próprio; o estoque é o das peças. Resultado: "Indisponível".
- **Página do produto** (ofertas e botão Comprar) usa `getStock` (`inventory.service.ts`), que calcula o kit pelas peças — e diz
  "Disponível". O carrinho e a reserva usam a mesma `getStock`.

Há também o caso inverso: produto vendido em pacote (ex.: pacote de 100 pixels) com 50 em estoque — o cartão dizia "Disponível" e a
página "Indisponível no momento", porque só a página considera a menor compra válida (`mínimo × pacote`).

### Correção

Uma fonte só: `getStock` (a mesma do carrinho e da reserva) + uma regra pura `productAvailability` em
`src/modules/catalog/offer-availability.ts`, que usa a MESMA conta de `offerAvailability` (há estoque se o disponível cobre a menor
compra válida de alguma oferta ativa). `publicAvailability` passa a usá-las; a página usa a mesma regra com o mesmo retrato do
estoque. Nada de número sai para o cliente (continua em faixa).

Atualização da vitrine: o layout da loja lê `cookies()` e `headers()` (carrinho, conta, faixa de estatística), então TODA página da
loja é montada a cada visita — o `revalidate = 60` de início e catálogo não guardava cópia no servidor (no 13-c virou `dynamic = "force-dynamic"`), e o "Indisponível" nunca foi
cache velho: era a conta errada. Ainda assim, depois de uma ação do painel que DEU CERTO e muda a loja (estoque, composição do kit,
preço, publicação, fotos, textos), `revalidateStore()` (`src/lib/store-revalidate.ts`) renova só as páginas da loja (início,
catálogo, categoria, produto): limpa o cache de navegação do próprio navegador e protege o dia em que alguma delas virar estática.
Ação que falhou, ou que não aparece na loja (identificador externo), não renova nada (M-3 da revisão do #159).

### Arq. 13-b — desempenho e duplicação (revisão do #159, M-1 a M-3)

- **M-1:** as defesas antes de ler o corpo (origem, tamanho declarado, permissão, multipart, limite por pessoa) ficam num guarda só,
  `src/lib/panel-upload-guard.ts`, usado pela rota de foto de produto e pela de Trabalhos. Mesmo comportamento; um teste impede que
  as rotas voltem a repetir a checagem de origem ou de tamanho.
- **M-2:** a vitrine calcula o estoque de TODOS os cartões de uma vez (`getStockMany` no `inventory.service`, `publicAvailabilityMany`
  no `products.public-repo`): um número fixo de consultas DE ESTOQUE por lista (~7), em vez de ~4 por cartão (o preço em lote veio depois, no 13-c:
  `ARQ13C_VITRINE_RAPIDA_PRECO_EM_LOTE.md`). Mesma regra; o teste compara item a item com `getStock`
  (produto com reserva, kit pelas peças, kit sem composição, sem movimento, inexistente, fora da loja).
- **M-3:** ver o parágrafo acima.
- Rollback: reverter o commit do 13-b. Sem migration nem dado novo.

### Cenários de falha

| Cenário | Comportamento |
|---|---|
| Kit pelas peças, com peças | cartão e página "Disponível" |
| Kit pelas peças, peça acabou / reservada | cartão e página "Indisponível" (ou "Sob encomenda" se o kit aceita encomenda) |
| Kit sem composição | "Indisponível" (como a página; a reserva já recusa) |
| Pacote maior que o estoque | cartão e página "Indisponível" |
| Produto comum | igual a antes (mesma soma de movimentos − reservas, agora sem passar pelo cache) |
| Pedido pago / reserva vence | a vitrine acompanha na próxima visita (a página é montada a cada visita) |
| Banco lento | estoque e preço de todos os cartões num número fixo de consultas por lista (13-b e 13-c), com índice por produto; listagem limitada a 48 cartões |

Não muda: reserva, carrinho, checkout, a trava de "só vende o que há" (R-135, R-37/R-40) — elas já usavam `getStock`.

### Rollback

Reverter o commit. Sem migration nem dado novo.

## O que fica de fora (propostas, não feitas aqui)

- `publicationChecklist` ("Sem estoque o produto aparece como indisponível"), a prontidão (`ops/readiness.ts`) e alguns painéis
  internos ainda leem o cache do próprio produto e dão aviso falso para kit pelas peças.
- As planilhas (importação de vendas e de produtos) ainda vão por Server Action, com o teto de 1 MB: já registrado no R-144
  (`IMPORTAR_PRODUTOS_PLANILHA.md`, B5).
- Login e 2FA obrigatório: a rota nova confere a sessão do servidor como a de Trabalhos (`currentUser`); a troca obrigatória de
  senha e o cadastro do 2FA continuam sendo exigidos pelo layout do painel, como já era para a Server Action.
