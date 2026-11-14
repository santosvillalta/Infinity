# Página do produto: dúvida particular, perguntas públicas e avaliações

> **Estado: DESENHO APROVADO — "prévia sim" do dono em 25/10/2026** (pela Coordenação 5: "gostei bastante de todas as
> capturas"; D-1 a D-8 = as recomendações da §9; D-9 a D-11 mantidos). Fase 2: PR 1 antes do lançamento, PR 2 e PR 3 depois.
> Autor: Arquiteto 11, 25/10/2026, base `main` = `d821d32`.
> Prévias estáticas com dados fictícios, no computador e no celular (claro e escuro), ficam fora do repositório, em
> `coordenacao/capturas/produto-duvidas-avaliacoes/` (LEIA-ME lá). Nada é gravado no banco nem muda na loja antes do
> "prévia sim" do dono.
>
> Este documento é o **documento de impacto e rollback escrito antes de implementar** (CLAUDE.md, regra "Segurança e
> dinheiro vêm antes de prazo", item 3). Ele cobre três PRs separados. Cada PR atualiza a sua seção ao ser implementado.

## 0. Decisões já tomadas pelo dono (25/10/2026)

- **A — Ordem.**
  - PR 1 vem **antes do lançamento** (27–29/10): o botão "Tire sua dúvida sobre este produto". Ele reaproveita o
    Atendimento (`src/modules/support`) e abre uma conversa particular já ligada ao produto.
  - PR 2 (perguntas públicas, no estilo do Mercado Livre) e PR 3 (avaliações com estrelas) vêm **logo depois** do
    lançamento.
- **B — Moderação.** Uma pergunta pública só aparece no site **depois que a loja responde**. Telefone, dado pessoal e
  palavrão nunca são publicados.
- **C — Avaliações.** Só avalia quem **comprou e recebeu** o produto. A loja pode responder, mas **não esconde uma
  avaliação por ser ruim** (CDC/Procon). Nada de avaliação falsa.

As perguntas ao dono que ainda faltam estão na §9 (D-1 a D-8), cada uma com a recomendação.

## 1. Resumo para o dono (linguagem simples)

1. **Agora (PR 1).** A página de cada produto ganha o botão **"Tire sua dúvida sobre este produto"**. O cliente entra
   na conta e escreve. A conversa cai no **Atendimento** do painel, já com o produto mostrado, e você recebe um e-mail
   avisando. Só você e o cliente veem a conversa.
2. **Depois do lançamento (PR 2).** Aparece a seção **"Perguntas e respostas"**. A pergunta fica guardada até você
   responder; só então ela vai para a página, **sem o nome** de quem perguntou. Se a pergunta tiver telefone ou
   e-mail, o site recusa e explica. Você pode responder em público, levar a pergunta para uma conversa particular ou
   recusar (com motivo).
3. **Depois do lançamento (PR 3).** Aparece a seção **"Avaliações"** com estrelas. Só avalia quem comprou com conta e
   recebeu. A avaliação vai para o site na hora e leva o selo "Compra verificada". Você responde em público. Você só
   pode **ocultar o texto** por motivo da lista (ofensa, dado pessoal, propaganda, fora do assunto). **A nota continua
   contando sempre.** Sem avaliações, a página diz "Ainda sem avaliações" e não mostra estrela nenhuma.

## 2. Telas

Prévias: `01`–`05` (PR 1), `06`–`10` (PR 2 e PR 3 na página do produto e no painel), `11`–`13` (avaliações), `14`
(e-mails).

### 2.1 Loja

| Tela | PR | O que muda |
|---|---|---|
| Página do produto (`src/app/(storefront)/p/[slug]`, `components/store/product/product-view.tsx`) | 1 | Abaixo de "Adicionar ao carrinho", o botão secundário **"Tire sua dúvida sobre este produto"**, com a frase "Conversa particular com a equipe Infinity. A resposta chega na sua conta e por e-mail." No quadro "Não sabe se essa peça serve no seu painel?", ele vira o botão principal no lugar de "Pedir ajuda" (D-2); "Manutenção" e "WhatsApp" continuam. Botão normal (sem hover), alvo ≥ 44 px, largura toda no celular. A barra fixa de compra do celular não muda. |
| Entrar (`/entrar`) vindo do botão | 1 | Para visitante: título "Entre para tirar sua dúvida", com o cartão do produto e a volta direta para a dúvida depois de entrar ou criar conta. WhatsApp como alternativa (D-1). O retorno usa a lista de destinos internos que o login já aceita: nunca uma URL externa (redirecionamento aberto). |
| Nova conversa (`/minha-conta/suporte/novo?produto=<slug>`) | 1 | O formulário de hoje com o **cartão do produto** no topo, assunto "Produto" e tipo "Dúvida" já escolhidos e fixos, a mensagem com exemplo, a foto ou PDF opcional (limites de hoje) e "Só você e a equipe Infinity veem esta conversa." O `slug` só **preenche**: o servidor confere que o produto está publicado e grava o **id resolvido**, nunca um id vindo do navegador. |
| Conversa (`/minha-conta/suporte/[numero]`) e lista | 1 | Título gerado pelo servidor: "Dúvida sobre <nome do produto>". O cartão do produto tem o link "Ver o produto" (só se ele continuar publicado). O resto da conversa não muda. |
| Página do produto: **Perguntas e respostas** | 2 | Seção depois das especificações. Lista as perguntas respondidas (P/R, data, "Resposta da Infinity"), as 5 mais recentes primeiro, e "Ver todas as perguntas (N)" com paginação no servidor. Ao lado (embaixo quando a coluna das seções tem menos de 48rem: celular, tablet e computador até ~1340 px, desde a disposição ampla do Arq 23) fica o formulário "Pergunte para a Infinity": 10 a 500 caracteres; "A pergunta fica pública, sem o seu nome. Não escreva telefone, e-mail nem endereço."; para visitante, "Entre para perguntar". Recusa por dado pessoal aparece **junto ao botão**, mantém o texto digitado e sugere "Tire sua dúvida" (prévia 08). Sucesso: "Recebemos sua pergunta. Ela aparece aqui quando a Infinity responder, e avisamos você por e-mail." (prévia 09). Vazio: "Ainda não há perguntas respondidas". |
| Página do produto: **Avaliações** | 3 | Resumo com a média (uma casa, vírgula), as estrelas arredondadas para meia, o total e as barras de 5 a 1 com a quantidade. O quadro "Como funcionam as avaliações" diz que só avalia quem comprou e recebeu, que a negativa não é apagada e que o texto oculto continua com a nota valendo. Filtro por nota (as notas baixas são **fáceis de achar**) e "Mais recentes". Cada avaliação mostra as estrelas, o nome escolhido, "Compra verificada", a data, o texto (ou "O texto desta avaliação foi ocultado porque tinha <motivo>. A nota continua valendo.") e a resposta da Infinity. Sem avaliação: "Ainda sem avaliações. Quem comprar e receber este produto poderá avaliar." Nenhuma estrela aparece. Abaixo do nome do produto fica a linha "★ 4,6 · 12 avaliações · 5 perguntas respondidas", que leva às seções; ela só existe se houver dados reais. |
| Conta → **Avaliações** (`/minha-conta/avaliacoes`, aba nova) | 3 | Mostra "Para avaliar" (produtos recebidos que ainda não têm avaliação) e "Minhas avaliações" (editar e apagar). O formulário tem a nota com 5 opções de **rádio** com texto ("1 · Péssimo" … "5 · Excelente"; teclado e leitor de tela), o texto opcional de até 1.000 caracteres, a escolha do nome ("Marcos T." ou "Cliente da Infinity") e a frase de transparência. O botão diz "Publicar avaliação". |
| Conta → Pedido entregue | 3 | Link "Avaliar os produtos" no detalhe do pedido entregue. |

### 2.2 Painel

| Tela | PR | O que muda |
|---|---|---|
| Atendimento → detalhe (`/admin/atendimento/[numero]`) | 1 | Novo bloco **"Produto da dúvida"**: foto, nome, código, situação (publicado/rascunho), "Ver na loja" e "Ver no painel". Em Contexto: "Aberta a partir de: página do produto". Selo "Pela página do produto" no topo e na fila. Responder, resolver e nota interna não mudam. |
| Atendimento → fila | 1 | Filtro de assunto de hoje ("Produto"); o vínculo mostra o nome do produto. |
| **Perguntas** (`/admin/perguntas`, menu Vendas) | 2 | Abas "Para responder (N)" (mais antiga primeiro), "Publicadas" e "Recusadas". Cada cartão traz o produto, o texto, "há X horas", o aviso automático "Parece ter telefone/e-mail/link" e a resposta com a dica "Não prometa prazo, preço ou estoque". As ações são **Responder e publicar**, **Responder em particular** (abre uma conversa no Atendimento com o cliente, ligada ao produto; a pergunta não vai para a loja) e **Recusar** (motivo de uma lista fechada; o cliente é avisado sem o texto). Se a pergunta tiver dado pessoal, não existe "publicar". Publicadas: editar a resposta e "Tirar da loja" (com motivo, registrado). O contador entra no menu e em "Precisa de atenção". |
| **Avaliações** (`/admin/avaliacoes`, menu Vendas) | 3 | Quadro fixo com a regra (CDC). Abas "Todas", "Sem resposta", "Notas 1 e 2" e "Texto oculto". As ações são **Publicar resposta** (editar e apagar a própria resposta), **Abrir conversa com o cliente** (Atendimento ligado ao produto) e **Ocultar texto…** (motivo da lista; a nota continua na média; registrado). "Mostrar o texto de novo" desfaz. **Não existe** apagar avaliação, mudar a nota, criar avaliação nem importar avaliação. |
| Produtos → detalhe do produto | 3 | Linha só de leitura: "Avaliações: 4,6 (12) · Perguntas: 5" com links para as filas filtradas. |

## 3. Modelo de dados e migrations

Última migration da `main`: `20261029090000_portfolio`. Datas abaixo confirmadas pela Coordenação 5 (25/10). Os PRs abertos só têm migrations da faixa da IA
(`20261010`–`20261016`, reservada). Proposta (renomear no merge se a `main` andar; regra do START_HERE §10):

| PR | Migration | Tipo |
|---|---|---|
| 1 | `20261030090000_support_product_link` | aditiva: coluna + CHECK |
| 2 | `20261030100000_product_questions` | aditiva: tabela nova + permissão |
| 3 | `20261030110000_product_reviews` | aditiva: tabela nova + permissão |

### 3.1 PR 1 — `support_cases.product_id` (IMPLEMENTADO — migration `20261030090000_support_product_link`)

- `product_id uuid NULL REFERENCES products(id) ON DELETE RESTRICT`, com índice. O produto tem `deleted_at`
  (exclusão lógica), então o RESTRICT não atrapalha o painel de hoje.
- `support_cases_origin_chk` ganha `'product'` (drop/re-add, como fez `20261028170000`). `config/support.ts:
  SUPPORT_ORIGINS` ganha `"product"`, com o rótulo "página do produto".
- O CHECK novo `support_cases_product_chk` liga as duas coisas nos dois sentidos:
  `(origin = 'product') = (product_id IS NOT NULL)` e, com `origin = 'product'`, `order_id`, `quote_id`,
  `after_sales_request_id` e `return_case_id` nulos. Assim a dúvida sobre produto nunca se mistura com pedido e
  devolução.
- Sem índice único: o cliente pode ter várias conversas sobre o mesmo produto (como hoje).
- **Serviço:** `createSupportCase` ganha `productSlug` opcional no `.strict()`. Ele é resolvido por um *public repo*
  (só produto **publicado** e não excluído). Nesse caso o serviço força `category = "product"`, `origin = "product"`
  e o tipo `question`, e o assunto `"Dúvida sobre <nome>"` (no máximo 160 caracteres, cortado pelo servidor;
  `productQuestionSubject`); o que vier em `category`/`intent` é ignorado e produto + pedido juntos é recusado. A chave de
  idempotência, o limite de hoje (5 por hora por cliente), a auditoria (sem o corpo) e o aviso por e-mail continuam
  na mesma transação. Os detalhes do painel e do cliente passam a ler o produto (nome, slug, foto e situação; nunca
  custo ou estoque).
- **Aviso ao dono (D-3):** template novo `owner_product_doubt`, na fila `notification_deliveries`, enfileirado **na mesma
  transação** da conversa, **no máximo um por hora** (revisão do #141, MÉDIA): `event_key` `owner.product_doubt:<AAAA-MM-DDTHH>` (UTC),
  único na fila, vale entre processos e reinícios. As dúvidas seguintes da hora ficam só no Atendimento; o e-mail explica isso.
  O nome `product_question` fica para as perguntas públicas do PR 2. Ele traz **só** o nome do produto, o código e o nº do atendimento, com o link
  para o painel, e nunca o texto (mesma regra do R-120). Sem `notifications.owner_email`, ele não é enviado.
- **Login:** a tela "Entre para tirar sua dúvida" mostra o cartão do produto e, com WhatsApp configurado, "Quer perguntar sem criar
  conta? Fale pelo WhatsApp" (D-1). `safeBack` aceita, além dos destinos de antes, só `/minha-conta/suporte/novo?produto=<slug>` (slug `[a-z0-9-]{2,120}`,
  sem outra consulta), para o visitante voltar à dúvida depois de entrar ou criar a conta. Teste: `src/lib/__tests__/safe-back-product.test.ts`.
- **Compra indisponível / sem oferta (revisão do #141):** o botão aparece também quando o produto não tem oferta; com a compra
  indisponível, um caminho só por ação: sem preço, o botão principal já é "Solicitar orçamento" e o quadro só explica; pack esgotado,
  "Pedir orçamento" no quadro (antes "Pedir ajuda técnica" + "Falar no WhatsApp") — a dúvida é o botão
  logo abaixo e o WhatsApp segue no botão flutuante e no quadro de ajuda. Botão com o contorno no degradê da marca (`.st-btn-brand`).
- **Testes:** `tests/db/support-product.test.ts` (13), `src/lib/__tests__/safe-back-product.test.ts` (3), E2E `tests/e2e/produto-duvida.spec.ts`
  (visitante no computador e no celular); evidência em `docs/evidence/produto-duvida-pr1/` (antes/depois e ensaio do rollback).

### 3.2 PR 2 — `product_questions`

> **Implementado (30/10/2026, branch `claude/produto-perguntas-publicas`, base `f1f3f29`).** Migration `20261031100000_product_questions`
> (a data mudou: a `main` já tinha `20261031090000`). Diferenças em relação à tabela abaixo, decididas na implementação:
> - **sem `pii_flags`**: tudo o que a checagem acha é **recusado no envio**, então não sobra marca para guardar (o painel não precisa dela);
> - coluna nova **`decided_at`** (quando saiu de `pending`): base do prazo de guarda de 90 dias — data do evento, nunca `updated_at` (V-57);
> - aviso ao dono: template `owner_product_question`, `event_key` `owner.product_question:<AAAA-MM-DDTHH>` (no máximo 1 por hora);
>   avisos ao cliente `product_question_answered` / `product_question_rejected` (`product-feedback/question-notices.ts`), sem texto;
> - "Responder em particular" cria a conversa (origem `product`, a pergunta como 1ª mensagem do cliente) e leva a equipe para ela no
>   Atendimento; a resposta é dada lá, com as ferramentas de sempre;
> - interruptor: **Painel → Perguntas → "Ligar perguntas na loja"** (`settings.write`; chave `storefront.product_questions`, desligada por
>   padrão). Ligar só depois de colar a Política de Privacidade nova (`coordenacao/pronto-para-colar/politica-privacidade-perguntas-avaliacoes.txt`);
> - conta do cliente: aba **"Perguntas"** (`/minha-conta/perguntas`) para ver a resposta e apagar; o login volta para a página do produto
>   (`safeBack` aceita `/p/<slug>`);
> - guarda: categoria nova `productQuestions` na limpeza automática (`privacy-retention.service.ts`).
> Testes: `tests/db/product-questions.test.ts` (17), `src/modules/product-feedback/__tests__/text-guard.test.ts` (8), `safe-back-product.test.ts` (+1);
> evidência em `docs/evidence/produto-perguntas-pr2/`.

| Coluna | Regra |
|---|---|
| `id` uuid, `number` serial público | o painel e o link usam o número |
| `product_id` → products RESTRICT | |
| `customer_id` → customers **SET NULL** | anonimização (§6) |
| `body` text | 10–500 depois de `cleanMessage` (sem HTML/Markdown/link ativo; bidi e controles removidos) |
| `status` | `pending` → `published` \| `private` (levada ao Atendimento) \| `rejected` \| `removed` (pelo cliente) \| `unpublished` (tirada da loja pela equipe). CHECK com a lista |
| `answer_body` text 2–1.000, `answered_by` → users, `answered_at` | CHECK: `published` ⇒ resposta e `published_at` preenchidos |
| `reject_reason` | lista fechada `personal_data` · `offensive` · `spam` · `off_topic` · `duplicate` (CHECK); obrigatório em `rejected`/`unpublished` |
| `pii_flags` text[] | o que a checagem automática achou (`phone`, `email`, `document`, `link`, `profanity`), só para o painel |
| `support_case_id` → support_cases SET NULL | quando foi "Responder em particular" |
| `create_key` uuid | `UNIQUE (customer_id, create_key)`: clique duplo ou resposta perdida devolve a mesma pergunta |
| `version` int | concorrência otimista (duas pessoas respondendo) |
| `created_at`, `updated_at`, `published_at` | relógio da aplicação (lição do relógio misturado da Etapa 26) |

- Índices: `(product_id, published_at DESC) WHERE status = 'published'` para a vitrine;
  `(status, created_at) WHERE status = 'pending'` para a fila; `(customer_id, created_at)` para os limites.
- **Leitura pública** só por `product-feedback.public-repo.ts`, que devolve **só** `{ body, answer, answeredAt }`
  (nunca cliente, e-mail, número de pedido, quem respondeu nem as marcas automáticas), e só para produto publicado.
- Permissão nova `product_feedback.moderate` (admin + atendimento) na migration e no seed, como em
  `20261002120000_rbac_refunds`. A leitura da fila usa `support.read`.
- Nenhuma ação apaga linha; mudar de situação gera `audit_logs` na mesma transação (sem o corpo, como no
  Atendimento).

### 3.3 PR 3 — `product_reviews`

> **Implementado (30/10/2026, branch `claude/produto-avaliacoes`, empilhada sobre o PR 2).** Migration `20261031110000_product_reviews`.
> Decisões da implementação:
> - a nota só muda pela edição do próprio cliente: o trigger `product_reviews_rating_guard` recusa UPDATE de `rating` sem `edited_at` novo;
> - `text_hidden_at`/`text_hidden_by_id` guardam quem ocultou e quando (base da guarda de 24 meses — data do evento);
> - texto oculto **continua oculto** quando o cliente edita (mesmo trocando o texto) até a equipe clicar "Mostrar o texto de novo"
>   (r175 M-1, abaixo); a nota editada vale na hora;
> - convite: o job percorre a janela em páginas, para os pedidos já convidados não taparem os mais novos;
> - limite: 10 escritas (criar + editar) por dia, contadas na auditoria (banco), + rajada em memória;
> - convite: job `review-invites` (a cada hora, trava 22_040), só entregas entre 7 e 30 dias atrás (não convida compras antigas de uma vez);
> - interruptor: **Painel → Avaliações → "Ligar avaliações na loja"** (`storefront.product_reviews`, desligado por padrão); desligado = nada na
>   loja, no JSON-LD, nenhuma avaliação nova e nenhum convite;
> - dados do Google: `productJsonLd(…, reviews)` com `aggregateRating` + até 5 `review` com texto visível; a média vem de `reviewSummary`;
> - fora deste PR (fica para depois, sem prejuízo): o link "Avaliar os produtos" no detalhe do pedido entregue — o convite por e-mail e a aba
>   "Avaliações" da conta cobrem o caminho.
> Testes: `tests/db/product-reviews.test.ts` (17 no PR 3; 22 com o #176; mais os do acompanhamento abaixo); evidência em `docs/evidence/produto-avaliacoes-pr3/`.
>
> **Convite por e-mail estendido (12/11/2026, Arq 39, R-218 — [`CONVITE_AVALIACAO_EMAIL.md`](CONVITE_AVALIACAO_EMAIL.md)).** O convite D-7 passou a ser enviado também a quem comprou SEM conta (link com token assinado, uso único, 30 dias; a avaliação fica "Compra verificada"), com interruptor PRÓPRIO (Painel → Avaliações; só entregas depois de ligar), descadastro de 1 clique e elegibilidade completa (cancelado, estornado, devolução, não pago, retirada, sem data de entrega = envio + 10 dias). O job e o e-mail estão em `review-invites.service.ts` / `review-notices.ts`; a regra "só avalia quem comprou COM a conta" continua valendo para avaliar PELA CONTA (R-87), e o link do e-mail é o segundo caminho.
>
> **Antes de ligar (revisão r175, 30/10/2026 — branch `claude/produto-avaliacoes-ligar`, empilhada sobre o PR 3).** Sem migration.
> - **M-1** — o texto oculto pela equipe só volta quando a EQUIPE clica "Mostrar o texto de novo". Editar (nota, nome ou texto) nunca
>   desfaz o ocultar. Se o cliente trocar o texto de uma avaliação oculta: auditoria `product_review.edited` com
>   `after.textChangedWhileHidden` (sem o texto), aviso "o cliente editou depois de ocultado" no painel e entra no contador do menu
>   (Avaliações) — mudar só a nota não acende. A equipe confere: "Mostrar o texto de novo" ou "Manter oculto…" (renova o ocultar, apaga o
>   aviso e o cliente recebe o motivo de novo). O cliente vê, na tela de editar e no e-mail, que a equipe confere antes. Lado seguro: um texto ofensivo
>   ou com dado de terceiro não reaparece sozinho; a nota (o que o CDC protege) nunca some.
> - **M-2** — o nome exibido ("Marcos T.") passa pela mesma checagem do texto público; se cair em qualquer regra (palavrão etc.), a
>   avaliação sai como "Cliente da Infinity" (no site e nos dados do Google).
> - **Dados do Google** — avaliação sem nome ("Cliente da Infinity") não entra na lista `review` do JSON-LD (o Google pede nome de
>   pessoa); continua contando na média (`aggregateRating`). Testes: texto com `</script>` não escapa do bloco; depois de ocultar, o
>   texto oculto não vai ao Google e a nota continua na média.
> - **Telefone disfarçado** — o filtro passa a pegar telefone com barra no meio ("11 9876/54321": 10 ou 11 dígitos — data e medida têm no
>   máximo 8) e com letra no lugar de número entre dígitos ("11o98765o4321": o/i/l entre dois dígitos).
> - Impacto: só serviço de avaliações, checagem de texto, telas de avaliação e o contador do menu; nada de pedido, pagamento, estoque ou
>   acesso. Rollback: reverter o commit (nenhum dado muda de formato; avaliações já ocultas continuam ocultas).
>
> **Acompanhamento — baixas das revisões r171, r175 e r176 (31/10/2026, branch `claude/produto-feedback-baixas`).** Sem migration, sem tela nova.
> - Perguntas (r171): ao **responder em particular**, o texto sai de `product_questions` na hora (fica só na conversa, que segue as regras do
>   Atendimento) e a pergunta particular não tem mais "Apagar" em "Minhas perguntas" (B-1); limites do banco (por dia, pendentes por produto, fila
>   da loja) contados e gravados sob trava por cliente (`pg_advisory_xact_lock`) — envios simultâneos não passam do limite (B-2); erro do
>   envio diz a causa (texto × página desatualizada) (B-4); o interruptor de cada recurso é lido uma vez por página (`React.cache`) (B-7).
>   A página do produto já é `force-dynamic` (B-2 do #166): nada fica em cache depois de apagar ou desligar (B-5 r171 / B-6 r175 resolvidos).
> - Avaliações (r175): rajada contada ANTES das consultas da prova de compra (B-1); a prova olha os mesmos 50 pedidos da lista "Para avaliar"
>   (B-2); avaliação apagada pelo cliente perde o vínculo (conta, pedido, nome) 90 dias depois (guarda, categoria `reviewHiddenText`) (B-4);
>   na exclusão da conta, o nome do titular é tirado da resposta da loja (vira "cliente") e o painel orienta a não escrever o nome (B-5).
>   Kit (B-3, decisão): avalia-se o produto vendido no pedido (o kit), não os componentes.
> - Avaliações (r176): cliente que apaga o texto de uma avaliação oculta → o ocultar **continua** (só a equipe desfaz; M-2 da revisão do #180:
>   desfazer abria o atalho "apagar e escrever de novo" para pôr o texto no ar), mas a loja, a conta e o painel só mostram motivo quando há
>   texto — sem aviso pendurado; a auditoria registra `textRemovedWhileHidden` e o texto novo cai no aviso da equipe (B-1); a 2ª passagem do telefone (com barra) só vale quando a sequência começa com DDD (2 dígitos) ou com 5+ dígitos — "1920/1080 60Hz",
>   "100/100 1000" e "1/2025 10/2025" passam (B-2); B-3 conferido sem mudança: a hora do ocultar e o `created_at` da auditoria já vêm do
>   mesmo relógio (o do app — o Prisma preenche `@default(now())` no processo), travado por teste; `reviewCount` do
>   Google = avaliações com texto visível, `ratingCount` = todas as notas, sem `reviewCount` quando é 0 (B-4).
> - Revisão do #180: separadores seguidos ("11 - 98765 - 4321", espaço duplo, "(11) 9876/54321") continuam a sequência do telefone, como na
>   `main` (M-1); na exclusão, também os sobrenomes (4+ letras) saem da resposta da loja e o comando mostra quantas respostas perderam o nome
>   (B-2). Residuais aceitos: (1) disfarce com barra e grupo inicial de 3–4 dígitos ("119/8765/4321") escapa da 2ª passagem — é o preço de
>   não recusar medidas e fica com a moderação (R-150) (B-4); (2) a guarda da avaliação apagada usa `updated_at` (não há `removed_at`): nenhuma
>   rotina pode "tocar" uma linha `removed` com vínculo, ou os 90 dias recomeçam — criar `removed_at` na próxima migration desta tabela (B-3).
> - Impacto: módulos de perguntas e avaliações, checagem de texto, guarda (só a categoria `reviewHiddenText`) e anonimização (só o texto da
>   resposta da loja). Nada de pedido, pagamento, estoque ou acesso. Rollback: reverter o commit; o que a guarda já desvinculou ou o texto já
>   tirado da pergunta particular não volta (e não precisa: a conversa guarda o texto; a avaliação apagada não aparece em lugar nenhum).

| Coluna | Regra |
|---|---|
| `id` uuid, `number` | |
| `product_id` → products RESTRICT | |
| `customer_id` → customers SET NULL | |
| `order_id` → orders SET NULL + `delivered_at` (cópia de `knownDeliveryAt` no momento da avaliação) | **prova** da compra verificada; a cópia fica mesmo quando o vínculo é removido na anonimização |
| `rating` smallint | CHECK 1–5. **Nenhuma ação da equipe muda a nota** (o trigger recusa UPDATE de `rating` vindo de fora da função do cliente; teste) |
| `body` text NULL | até 1.000 caracteres, `cleanMessage` |
| `display_name` | o nome mostrado na hora: "Marcos T." ou "Cliente da Infinity" (D-9). Sem nome na conta, fica "Cliente da Infinity" |
| `status` | `published` \| `removed` (pelo cliente ou pela anonimização) |
| `text_hidden_reason` NULL | lista fechada `personal_data` · `offensive` · `spam` · `off_topic`. Esconde **só o texto**; a nota conta |
| `reply_body`, `reply_by`, `reply_at` | uma resposta pública da loja, editável |
| `edited_at` | aparece "editada" quando a edição foi depois da resposta |
| `create_key`, `version`, `created_at`, `updated_at` | idempotência e concorrência |

- **`UNIQUE (customer_id, product_id) WHERE status = 'published'`**: uma avaliação por pessoa por produto, mesmo
  comprando várias vezes (quem compra 10 packs não vale 10 votos). Se ela apagar, pode avaliar de novo.
- **Elegibilidade** (no servidor, sob `FOR UPDATE` do pedido; teste de cada caso):
  - o pedido é **da conta** (`orders.customer_id` = a pessoa; pedido sem conta nunca aparece na conta, R-87);
  - um item do pedido é desse produto (`order_items.product_id`);
  - `knownDeliveryAt(order.deliveredAt, shipments)` não é nulo, **a mesma fonte única** do pós-venda
    (`after-sales-model.ts`). Sem data de entrega, **não pode** (fica do lado seguro, como no #135);
  - o pedido não está `cancelled`;
  - prazo de 365 dias depois da entrega;
  - pedido estornado ou devolvido: D-6.
- O resumo (média, total e barras) é **calculado no servidor** com um `GROUP BY rating` sobre o índice
  `(product_id) WHERE status = 'published'`. Não há coluna de cache para ficar desatualizada; se o volume crescer,
  vira uma *view* materializada documentada. A média é a mesma conta na página, na lista e nos dados do Google.
- Permissão: a mesma `product_feedback.moderate`.

## 4. Limites de tentativas e anti-spam

| O quê | Limite | Onde |
|---|---|---|
| Dúvida particular (PR 1) | os de hoje: 5 conversas novas por hora e 30 mensagens a cada 10 min, por cliente | `config/support.ts` |
| Pergunta pública | 5 por hora por cliente (memória) **e** 15 por dia por cliente, **contadas no banco** (valem entre processos e reinícios); no máximo 3 pendentes por cliente por produto | `config/product-feedback.ts` (novo) |
| Fila da loja toda | com ≥ 300 perguntas pendentes, recusa novas com "Muitas perguntas aguardando resposta. Tente mais tarde ou use 'Tire sua dúvida'". Protege a caixa do dono e o banco de uma enxurrada | idem |
| Aviso ao dono de pergunta nova | no máximo **1 por hora** (`event_key` `owner.product_question:<AAAA-MM-DD-HH>`) | `owner-notices.ts` |
| Avaliação | 1 por produto por cliente (índice único); 10 edições por dia por cliente (banco) | idem |
| Visitante | não pergunta nem avalia (precisa de conta): sem formulário aberto a robô | — |

- **Checagem automática** (`src/modules/product-feedback/text-guard.ts`, função pura, sem IA). Ela procura:
  - telefone: 8 ou mais dígitos, com espaço, ponto, traço ou parênteses no meio, e também "zap", "whats";
  - e-mail e "@usuario";
  - CPF e CNPJ;
  - link (`http`, `www.`, domínio com ponto);
  - palavrão, por uma lista curta em pt-BR em `config/`, comparada sem acento e sem caixa.

  O que ela faz com o resultado:
  - **pergunta e texto de avaliação com dado pessoal ou link: recusa no envio**, com a explicação junto ao botão e
    o texto mantido;
  - palavrão: recusa no envio também;
  - o que escapar (nome de rua por extenso, por exemplo, ou telefone disfarçado com barra como "119/8765/4321") fica com o dono, que recusa
    a pergunta ou oculta o texto (residual de R-150)
    da avaliação.

  As expressões regulares não podem travar o servidor (sem quantificador sobre alternativas que se sobrepõem) e têm
  **teste com entrada longa e tempo limite** (V-52). Texto da equipe também passa pela checagem; na resposta pública
  ela só **avisa**.
- Tudo o que vem do cliente é texto simples, escapado pelo React na loja, no painel **e nos e-mails**. Nunca usar
  `dangerouslySetInnerHTML`; link não vira clicável.

## 5. Moderação: critério escrito (vai também para a política da loja)

1. **Pergunta pública:** só aparece depois da resposta. Ela é recusada quando:
   - tem dado pessoal;
   - tem ofensa ou palavrão;
   - é propaganda, link ou spam;
   - não é sobre o produto;
   - é repetida.

   A resposta pública não promete estoque, prazo nem preço (o service mostra isso na própria página).
2. **Avaliação:**
   - **nunca** é apagada pela loja, nem tem a nota alterada;
   - só o **texto** pode ser ocultado, pelos 4 motivos da lista, com registro de quem ocultou e quando;
   - o cliente vê o motivo e pode editar o texto;
   - nota baixa, crítica ao produto, ao prazo ou ao atendimento **não são motivo**.

   A tela do painel diz isso, e o servidor só aceita os motivos da lista.
3. **Nada inventado:**
   - nenhuma tela ou script cria avaliação ou pergunta;
   - o seed e as prévias não gravam avaliação;
   - não se importa avaliação do Mercado Livre (D-11);
   - fixtures de teste só no banco `_test`.
4. Cada decisão gera auditoria. A auditoria não guarda o texto do cliente, só o id, o motivo e quem decidiu.

## 6. LGPD

- **O que é público:**
  - **pergunta:** o texto e a resposta, **sem nome**;
  - **avaliação:** a nota, o texto, a data, "Compra verificada" e o nome escolhido ("Marcos T." ou "Cliente da
    Infinity").

  Nunca aparecem e-mail, telefone, cidade, nº do pedido nem o nome completo. A política de privacidade precisa citar
  isso (é texto do dono, na sessão de políticas; ver §10).
- **O cliente apaga quando quiser** a sua pergunta (pendente ou publicada) e a sua avaliação. O texto é **apagado de
  verdade** (o corpo vira o marcador `REMOVED_TEXT`, como no Atendimento), e não só escondido.
- **"Baixar meus dados"** (`privacy-export.service.ts`) passa a incluir as perguntas e avaliações da pessoa, sem as
  marcas internas. Teste com o titular mais fraco: o visitante não tem nenhuma.
- **Exclusão e anonimização da conta** (`privacy-anonymize.service.ts`, usada também pela exclusão pelo cliente):
  - pergunta pendente é apagada (o texto é removido);
  - pergunta publicada perde o vínculo (`customer_id` nulo) e continua sem nome (D-8);
  - avaliação perde o vínculo e o pedido, o nome vira "Cliente da Infinity" e o texto e a nota ficam (D-8). A tela
    de exclusão avisa antes e oferece apagar;
  - a pergunta pública **não bloqueia** a exclusão. A dúvida particular segue a regra de hoje: conversa aberta
    bloqueia.
- **Guarda** (`privacy-retention.service.ts`):
  - pergunta recusada ou levada ao particular: o texto é limpo depois de **90 dias**;
  - pergunta que ficou **90 dias pendente** sem decisão (pelo `created_at`): é encerrada como apagada e o texto é limpo (M-2 da revisão do #171);
  - texto de avaliação oculto: limpo depois de **24 meses** (o mesmo prazo das conversas);
  - publicado: fica enquanto o produto existir.

  O corte usa a data do evento (`answered_at`/`created_at`), nunca `updated_at` (V-57).
- Analytics só com eventos sem texto e sem identificador, na lista permitida: `product_question_asked`,
  `product_question_published`, `product_review_published {rating}`, `product_review_text_hidden {reason}`.

## 7. SEO

- `productJsonLd` (`src/modules/seo/seo.service.ts`) ganha `aggregateRating` (`ratingValue` com 1 casa, `ratingCount`
  e `reviewCount`, de 1 a 5) **só quando houver ≥ 1 avaliação publicada**. O número é o mesmo do resumo da página
  (mesma função do servidor).
- Ele ganha também `review` com até 5 avaliações recentes **com o texto visível**: autor `display_name`, nota e data.
- Sem avaliações, nada é emitido; o teste existente (`seo.service.test.ts:222`) ganha os dois casos. Avaliação
  oculta, removida ou de produto não publicado nunca entra.
- Perguntas: **sem** dados estruturados. O Google limitou o FAQ a sites de governo e saúde, e o `QAPage` é para
  páginas de uma pergunta só. O texto respondido já fica no HTML da página, o que basta.

## 8. E-mails

Prévia `14`. Nenhum e-mail traz o texto do cliente nem a resposta (R-120, contra golpe em nome da loja). Todos passam
pela fila `notification_deliveries` com `event_key` único, retry do job e falha registrada só como código.

| E-mail | Para | Quando | PR |
|---|---|---|---|
| "Nova dúvida sobre um produto" | e-mail de avisos da loja | dúvida particular nova (D-3) | 1 |
| Os de hoje do Atendimento ("recebemos", "nova resposta", "resolvido") | cliente | sem mudança | 1 |
| "Nova pergunta para responder" | e-mail de avisos da loja | no máximo 1 por hora | 2 |
| "Sua pergunta foi respondida" (link para o produto) / "Sua pergunta não foi publicada" (só o motivo) | cliente | ao publicar ou recusar | 2 |
| "Como foi sua compra?" | cliente | **uma vez por pedido**, 7 dias depois da entrega conhecida (D-7), por job; não vai se já avaliou tudo | 3 |
| "O texto da sua avaliação foi ocultado" (motivo + editar) | cliente | ao ocultar | 3 |

## 9. Perguntas ao dono (sim/não)

| # | Pergunta | Recomendação |
|---|---|---|
| D-1 | Para tirar dúvida pelo botão, a pessoa precisa **entrar ou criar conta**? Quem não quiser usa o WhatsApp. | **Sim.** A conversa fica guardada, você responde pelo painel, o aviso chega por e-mail e um robô não enche a caixa. Quando o login com Google chegar, fica mais rápido. |
| D-2 | No quadro "Não sabe se essa peça serve?", **trocar "Pedir ajuda" (que abre um orçamento) por "Tire sua dúvida sobre este produto"**? | **Sim.** Um caminho só, sem confundir. O orçamento continua no menu e na compra sob consulta. |
| D-3 | Receber **um e-mail a cada dúvida nova** (só o produto e o link, sem o texto)? | **Sim.** É venda que está perguntando. |
| D-4 | Pergunta pública **só de quem tem conta**, aparecendo **sem nome**? | **Sim.** Menos spam e nenhum dado pessoal publicado. |
| D-5 | A avaliação **vai para o site na hora** (depois da checagem automática), sem esperar você liberar? | **Sim.** Se tudo esperasse a sua liberação, a loja poderia ser acusada de segurar as negativas. Você ainda pode ocultar o texto pelos motivos da lista. |
| D-6 | Quem **devolveu ou recebeu reembolso** também pode avaliar? | **Sim.** A experiência foi real. A avaliação continua "Compra verificada". |
| D-7 | Mandar **um convite por e-mail para avaliar**, uma vez, 7 dias depois da entrega? | **Sim.** Sem convite, quase ninguém avalia. Uma vez só por pedido. |
| D-8 | Quando o cliente **apagar a conta**, a pergunta e a avaliação publicadas ficam no site **sem nome** ("Cliente da Infinity")? Ele é avisado e pode apagar antes. | **Sim.** Sem nome não é mais dado pessoal, e o conteúdo honesto continua ajudando quem compra. |

Já decidi assim, a não ser que você diga não:

- **D-9:** o cliente escolhe como o nome aparece ("Marcos T." ou "Cliente da Infinity").
- **D-10:** sem fotos nas avaliações por enquanto (risco de dado pessoal na foto e mais moderação; fica para depois).
- **D-11:** não trazer avaliações do Mercado Livre (não dá para provar a compra no site, e o ML tem regras próprias).

## 10. Riscos (R-150 a R-155, reservados pela Coordenação 5 em 25/10/2026)

| Nº | Risco | Severidade | Defesa |
|---|---|---|---|
| R-150 | Dado pessoal, ofensa ou golpe **publicado** em pergunta ou avaliação | Média | checagem automática no envio + moderação antes de publicar (pergunta) + ocultar texto com motivo (avaliação) + sem nome nas perguntas |
| R-151 | Avaliação **falsa** ou **suprimida** (CDC art. 37; Procon): nota alterada, negativa escondida, avaliação criada pela loja | Alta | só compra verificada pela fonte única de entrega; sem caminho para criar, apagar ou mudar nota; ocultar só o texto, com motivo da lista e auditoria; nota sempre conta; testes que tentam cada caminho |
| R-152 | Enxurrada de perguntas, avaliações ou e-mails (abuso de recurso) | Média | conta obrigatória; limites em memória **e no banco**; teto da fila da loja; aviso ao dono agregado por hora |
| R-153 | Pergunta pendente ou recusada **aparecendo** na loja, ou IDOR (editar ou apagar a avaliação de outra pessoa; ver a dúvida particular de outro) | Alta | leitura pública só pelo *public repo*, com `status = 'published'` no `where`; dono no `where` de toda mutação do cliente; testes de IDOR e de vazamento de campo |
| R-154 | Nota do Google diferente da página ou sem avaliações reais (penalidade do Google, propaganda enganosa) | Baixa | mesma função para a página e o JSON-LD; nada emitido sem avaliação |
| R-155 | LGPD: exclusão, export ou guarda sem cobrir as tabelas novas | Média | ligar as 4 rotinas (§6) no mesmo PR, com teste |

Outras dependências:

- a **política de privacidade e os termos** precisam de 2 parágrafos (o que é público, a moderação e a exclusão). O
  texto é do dono e vai para a sessão de políticas antes do PR 2;
- o **painel de impacto** (`PAINEL_IMPACTO_ACOES.md` e `config/admin-action-impact.ts`) ganha as ações publicar,
  recusar, tirar da loja, ocultar texto e mostrar texto.

## 11. Cenários de falha (cada um vira teste antes da correção)

| Cenário | Esperado |
|---|---|
| Clique duplo, ou resposta perdida e reenvio (dúvida, pergunta, avaliação) | `create_key` devolve o mesmo registro: nada duplica |
| Dois atendentes respondendo a mesma pergunta | o segundo recebe um conflito de `version` ("Esta pergunta mudou; recarregue"); nada é sobrescrito |
| Cliente apaga a pergunta enquanto o dono responde | a ação do dono é recusada (a situação mudou sob o lock) |
| E-mail fora do ar ou Resend sem configuração | a pergunta, a resposta e a avaliação são gravadas; a entrega fica `failed`/`not_configured` e o job tenta de novo |
| Produto despublicado ou excluído | as seções e o botão somem; os links do painel continuam; a dúvida particular continua na conta, sem link para a loja |
| Pedido sem data de entrega, cancelado, de outra pessoa ou sem conta | não pode avaliar (o servidor recusa; a tela não oferece) |
| Pedido estornado depois de avaliar | a avaliação fica (D-6) |
| Cliente tenta mudar `rating`, `status`, `display_name` alheio ou `order_id` pelo navegador | `.strict()` recusa; o dono vai no `where` |
| Atendente tenta mudar a nota, apagar a avaliação ou ocultar sem motivo da lista | o servidor recusa; o trigger é a 2ª barreira |
| Texto com `<script>`, link, bidi ou 10.000 caracteres | é escapado ou recusado; a regex termina no tempo limite |
| Visitante chama a server action direto | recusado (sessão + origem + CSRF de hoje) |

## 12. Rollback

Cada PR tem `docs/rollback/<migration>.down.sql`, **ensaiado** num banco `_test` descartável, com log em
`docs/evidence/<item>/`, porque mexe com dados pessoais e acesso.

- **Interruptor sem deploy:** duas chaves em `settings`, `storefront.product_questions` e
  `storefront.product_reviews` (**desligadas por padrão**; o dono liga em Painel → Loja), escondem a seção, o
  formulário, a fila e o JSON-LD sem apagar nada. É o primeiro passo de qualquer problema em produção.
- **PR 1:**
  1. reverter o código (o botão some);
  2. o `down.sql` converte `origin='product'` para `'account'` e apaga a coluna (o vínculo com o produto se perde e a
     conversa continua inteira). Isso precisa ser feito **nessa ordem**, porque o código antigo não conhece a origem
     `'product'`;
  3. restaurar o CHECK antigo.

  O PR também prova que o código antigo, rodando com a coluna ainda lá, funciona (a coluna é opcional).
- **PR 2 e PR 3:**
  1. desligar o interruptor;
  2. `pg_dump -t product_questions -t product_reviews` para o backup;
  3. reverter o código;
  4. o `down.sql` apaga as tabelas, a permissão `product_feedback.moderate` e as linhas de `role_permissions`.

  Os e-mails já enviados não voltam (não trazem texto). As avaliações apagadas no rollback saem da média e do Google
  juntas.
- Nenhum PR toca pagamento, estoque, reserva, preço ou pedido: a leitura de pedidos e da entrega é **só leitura**.

## 13. Plano dos PRs (Fase 2, só depois do "prévia sim")

Para cada PR:

1. teste primeiro, com o log de antes e depois em `docs/evidence/`;
2. autorrevisão Opus;
3. capturas finais em 375 e 1280 px, claro e escuro, estado normal e de erro;
4. base `main`, um push;
5. o SHA vai para a Coordenação 5, que faz a revisão independente (`infinity-reviewer` + `infinity-security-review`
   + `infinity-visual-accessibility-review` + `infinity-ux`) e põe no pacote de integração.

| PR | Escopo | Testes principais |
|---|---|---|
| 1 — botão de dúvida | migration da §3.1; `createSupportCase` com `productSlug`; página `novo` com o cartão; bloco no painel; aviso ao dono; botão na página do produto e no quadro de ajuda | `tests/db/support-product.test.ts`: produto não publicado recusado, id do navegador recusado, CHECK, idempotência, IDOR, aviso único ao dono; unit `subjectFor`; E2E na página do produto (visitante → entrar → volta) |
| 2 — perguntas | §3.2, §4, §5; fila do painel; seção na loja; e-mails; LGPD; interruptor | situação × vitrine (nada pendente vaza), checagem de texto (com ReDoS), limites no banco, concorrência, "responder em particular" cria a conversa ligada, anonimização, export |
| 3 — avaliações | §3.3; conta → Avaliações; seção na loja; painel; JSON-LD; convite (job); LGPD; interruptor | elegibilidade (cada caso da §11), 1 por produto, a nota não muda pela equipe (service + trigger), ocultar só com motivo, média igual na página e no JSON-LD, convite único, anonimização |
