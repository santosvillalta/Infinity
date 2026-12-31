# Marca em um lugar só (Etapa 1 — passo 1: fonte única, catraca e textos do painel)

> [Índice da documentação](../README.md) › Funcionalidades · Arquiteto 43 · 30/12/2026 · **vivo**

**Regra de ouro:** a loja no ar **não muda nada à vista** (texto, cor, e-mail, título, preço, feed, JSON-LD, sitemap). Este passo só troca
"o nome escrito no texto" por "o nome lido da configuração da marca". Sem migration, sem dado novo, sem mudança de comportamento.

## Como usar
- **`config/store.ts › storeBrand`** guarda o nome curto como aparece nos textos corridos (`shortName`), o gênero da marca em português
  (`article`: `"a"` ou `"o"`) e o `slug` (para nomes de arquivo baixados). O nome completo de exibição continua em `storeDefaults.name`
  e no banco (`settings › store.name`). Fica em **arquivo** de propósito: tela de erro, 404 e modo manutenção nunca dependem do banco.
- **`config/brand-text.ts`** dá as formas em português a partir dele: `brand.name` ("Infinity"), `brand.the` ("a Infinity"),
  `brand.The` ("A Infinity", começo de frase), `brand.of` ("da Infinity"), `brand.in` ("na Infinity"), `brand.by` ("pela Infinity"),
  `brand.to` ("à Infinity"), `brand.with` ("com a Infinity"), `brand.alone` ("sozinha"; "sozinho" se a marca for masculina). Marca masculina
  vira "do/no/pelo/ao". Serve a servidor e a componentes de navegador (`"use client"`). Um teste fixa que, para a Infinity, saem
  **exatamente** os textos que já estavam nas telas.
- **Texto novo não escreve o nome da marca**: use `brand`. A catraca (abaixo) barra.

## A catraca (`config/__tests__/brand-ratchet.test.ts`)
Conta, por arquivo, as **menções** ao nome da marca escritas em texto de `src/` e `config/` (texto entre aspas, texto de modelo e texto solto do JSX; o nome todo em maiúsculas também conta). Quem separa texto de
código é o **analisador do TypeScript** (r297 B1): **não conta** comentário, teste, nome de variável ou de campo, o `Infinity` numérico do JavaScript (`Math.min(Infinity, …)`, `a < Infinity && b`), nem os prefixos internos em minúscula. Os arquivos da "casa" da marca (`config/store.ts`,
`config/seo-business.ts`, `config/env.ts`: nome, contato e padrões) ficam de fora. O baseline (`config/brand-baseline.json`, arquivo → menções)
**só desce**: falha se um arquivo passar do número dele, se entrar arquivo novo, ou se o número real ficar menor que o baseline (obriga a
anotar o progresso: `BRAND_BASELINE_UPDATE=1 pnpm vitest run config/__tests__/brand-ratchet.test.ts`; o modo de atualização recusa subir).
Detector: `scripts/ops/brand-ratchet.ts`. Partida na `main` deste passo (contagem antiga, por linha): **189 linhas em 84 arquivos** → **169 em 70** depois dele.
**Contagem refeita na r297 (menções, analisador do TypeScript): 184 menções em 70 arquivos.** A diferença de 169 para 184 não é texto novo: são +15 menções que o detector antigo
não via (segunda menção na mesma linha, o nome em maiúsculas em `fixture-ml.ts`, texto depois de um `/*`) e −1 que ele contava por engano (`respostaDaInfinity` em `reviews.service.ts`, nome de campo, não texto).

## Impacto, falhas e reversão
- **Impacto:** só texto do painel (dono e equipe; não é público, não entra em Google/Merchant Center): "Site Infinity", "Análise da Infinity",
  "Resposta da Infinity", "Campanha da Infinity", código de recuperação do painel, QR do autenticador, selo da parceria. Nenhum desses textos
  muda; nenhuma lógica, rota, permissão, dinheiro, estoque, pedido ou dado pessoal é tocado.
- **Falhas consideradas:** (1) texto diferente do original por erro de digitação → coberto pelo teste das formas e pela comparação das telas;
  (2) componente de navegador importar algo de servidor → `brand-text.ts` só importa uma constante de `config/store.ts`; (3) artigo errado em
  marca masculina → teste; (4) a catraca dar falso alarme → o analisador do TypeScript ignora comentário, teste e `Infinity` numérico em qualquer posição da linha (testado).
- **Prova:** as telas do painel foram abertas **antes (na `main`) e depois**, com o mesmo banco de teste, e o texto de todas é igual; o HTML
  também (só difere o elemento `next-route-announcer`, que o Next acrescenta depois de uma navegação). Resumo em
  `docs/evidence/etapa-1-marca/pr1-comparacao-painel.txt`.
- **Reversão:** reverter o commit (nada a desfazer no banco; sem migration; sem variável de ambiente nova).

## Passo 3 — conta do cliente e atendimento
Páginas que o cliente vê logado (não indexadas): `entrar`, `conta/nao-fui-eu`, `minha-conta/*` (início, avaliações, perguntas, privacidade, atendimento e a conversa), os
componentes da conta (`auth-forms`, `entity-conversation`, `review-form`, `support-ui`) e os rótulos de `config/support.ts`. A catraca desce de 184 para 155 menções (contagem refeita na r297)
(56 arquivos). Ficaram para o passo 5 as mensagens montadas no servidor (`support.service.ts`, `support-model.ts`, exportação de dados) e para o passo 4 as
perguntas e avaliações que aparecem nas páginas públicas dos produtos.
**Prova:** a mesma ferramenta de fotografia (abaixo) abriu as telas da conta no computador e no celular antes e depois: texto e HTML iguais em todas.
A tela `conta/nao-fui-eu` só mostra o texto trocado com um link de verdade (token), por isso essa frase fica coberta só pelo teste das formas.

## Passo 5 — mensagens montadas no servidor (sem dinheiro)
Leem `brand`, com o mesmo texto de antes: rótulos de autor do atendimento (`support.service.ts`: "Equipe …", sem o tipo literal, que passou a `string`), texto do arquivo de dados pessoais
(`privacy-export.service.ts`: "Resposta da …", "Equipe … (anotação interna)"), rótulo do canal (`analytics.service.ts`) e do destaque (`attention.service.ts`), erro de backup estranho (`backup/crypto.ts`),
descrição do menu (`config/admin-menu.ts`) e rótulo do calendário (`config/promotions.ts`). A catraca desce de 155 para 141 menções (56 → 50 arquivos).
**Troca automática commitada:** `scripts/ops/brand-codemod.ts` (`pnpm exec tsx scripts/ops/brand-codemod.ts <arquivo>...`) troca só texto (aspas, texto de modelo, JSX) pela forma certa de `brand` e lista o que ficou
para fazer à mão (tipo literal, `case`, chave de objeto, JSX com quebra de linha colada); teste em `config/__tests__/brand-codemod.test.ts`. Confira sempre o diff e compare as telas.
**Ficou para depois:** `support-model.ts` (a nota de segurança é uma frase só, com a parte do estorno: vai com os textos de dinheiro), `ai/interpretation.ts` e a primeira linha do arquivo de dados pessoais
("… Technology": é o nome completo, que não é o nome curto de `brand`), pasta do Google Drive (`gdrive-auth.ts`, nome criado fora do sistema) e identificação do Melhor Envio (nome completo), avisos por e-mail (passo 2),
texto das páginas públicas e de produto (passo 4), `config/admin-actions.ts` (fala de pagamento e estorno: dinheiro).

**Acréscimos do PR 5 (r301):** o ajudante `brand` mora em `config/brand-text.ts` (`config/` não importa de `src/lib`; só mudou de lugar, a saída é a mesma); a mensagem da catraca aponta
linha:coluna de cada menção; a ferramenta de telas falha se o arquivo de comparação não existir, estiver vazio, não for JSON ou não tiver tela, e percebe linha repetida a mais ou a menos e linha fora de
ordem (`tests/e2e/helpers/comparar-telas.ts`, teste em `config/__tests__/comparar-telas.test.ts`).

## Passo 2 — e-mails
`notifications.service.ts` (códigos de acesso, segurança da conta, exclusão e troca de e-mail, 40 menções), `templates.ts` (atendimento e "a equipe enviou uma mensagem", 8), `email-copy.ts` (retirada expressa, 1) e
`product-feedback/question-notices.ts` (pergunta respondida, 1) leem `brand`. **Nenhum e-mail muda: nem um byte.** A prova é a foto dourada `src/modules/notifications/__tests__/email-golden.test.ts` (endereço do site fixo dentro do teste: confere em qualquer máquina e na CI): 82 modelos
(pedido nos 6 avisos, com e sem prazo/rastreio/desconto/retirada expressa; códigos; os 19 e-mails de segurança da conta; devolução e reembolso; lembrete de pagamento; orçamento; atendimento e conversa da equipe;
avisos ao dono — venda, retirada expressa, parceiro, orçamento, dúvida, pergunta, Mercado Livre, privacidade; perguntas do cliente). **Fora da foto:** convite e texto ocultado das avaliações (`review-notices.ts`), nota fiscal (`modules/fiscal/fiscal-notice-email.ts`) e alertas de segurança (`modules/security-alerts`); nenhum foi tocado neste passo. Para cada um dos 82, o assunto e o hash do texto simples, do HTML e da chave de idempotência
do envio (`deliveryIdempotencyKey`, que depende do conteúdo) ficam em `email-golden.json`. A foto foi tirada ANTES da troca; depois da troca o conteúdo inteiro de cada modelo foi comparado byte a byte (0 campos
diferentes) e a chave sai igual: um aviso que já estava na fila antes da instalação **não é enviado de novo**. O remetente e o endereço de resposta não passam por esses arquivos e não mudaram.
**O que a foto pegou:** em `notifications.service.ts` e `question-notices.ts` já existe um parâmetro/variável chamado `brand` (a marca do layout do e-mail, com contatos). O conversor trocou "da Infinity" por `brand.of`,
que ali lia o objeto errado e sairia "undefined" (ou "Infinity Technology") sem erro de tipo. Agora o conversor usa o nome `brandText` quando o arquivo já declara `brand` (teste em `config/__tests__/brand-codemod.test.ts`),
e esses dois arquivos importam `brand as brandText`. **Regra:** depois de converter, rode a foto dourada; ela só muda de propósito (`EMAIL_GOLDEN_UPDATE=1`, num PR que diga isso).
A catraca desce de 141 para 91 menções (50 → 46 arquivos). **Fora:** reembolso e estorno nos textos de dinheiro (passo 6), páginas públicas (passo 4), remetente e endereço de resposta (configuração de e-mail).

## Passo 6 — textos das telas de dinheiro (impacto, falhas e reversão escritos ANTES do código)
**O que é:** só a palavra "Infinity" dentro de frases de telas e mensagens que falam de pagamento, estorno, cobrança e segurança de pagamento passa a vir de `brand`. **Nenhuma regra, valor, chave de repetição, nome enviado ao Mercado Pago, pagamento, estorno ou estado muda.** O texto que a pessoa lê é o mesmo, caractere por caractere, para a marca de hoje.
**Arquivos (os que a catraca ainda conta e que falam de dinheiro):** `config/payments.ts` (ação do alerta "pagamento em pedido cancelado"), `config/admin-actions.ts` (o que o cancelamento, o estorno e a resposta à avaliação avisam), `modules/payments/refunds.service.ts` (mensagem fixa do estorno do Checkout Pro), `modules/support/support-model.ts` (nota de segurança da conversa, com a frase do estorno), admin: `pedidos/[id]/page.tsx`, `pedidos/actions.ts`, `pos-venda/actions.ts`, `components/admin/observed-refunds.tsx`, `refund-entry.tsx`; vitrine: `checkout-flow.tsx` (aviso do código da retirada expressa).
**Fora (não toco):** `src/integrations/payments/**` (tudo que sai para o Mercado Pago: título do item, descrição da fatura, chave de repetição, nomes), `config/checkout-pro.ts`, `payments.service.ts`, `checkout-sessions.service.ts`, o carrinho, `config/store.ts` e `src/middleware.ts` (#290 do Arq 56), prefixos internos.
**Impacto:** só texto de tela e de mensagem de erro/aviso. Nada é gravado em banco a partir daqui. Conferido por busca: `CHECKOUT_PRO_REFUND_MESSAGE` só vira a mensagem de um estorno recusado (`ConflictError`) e `STAFF_CONVERSATION_SAFETY_NOTE` só é mostrada nas duas telas da conversa; nenhum desses textos entra em chave de repetição, hash ou comparação com texto escrito (os testes de banco comparam com a própria constante).
**Falhas consideradas:** (1) o valor sair diferente por engano (vírgula, aspas curvas, espaço): provado texto por texto, abaixo; (2) o ajudante `brand` esconder-se atrás de outro `brand` do arquivo (já pegou 2 arquivos no passo 2): conferido por varredura e pelo conversor; (3) texto que é comparado em outro lugar (`=== "…"`): busca por uso; (4) um texto fora da prova (ex.: dentro de JSX com quebra de linha): o conversor manda para MANUAL e a prova cobre também o JSX; (5) o #290 mexer no mesmo arquivo: nenhum arquivo dele é tocado.
**Prova:** (a) antes do código, foto em hash dos textos exportados de dinheiro (`config/__tests__/money-texts-golden.test.ts`: ação de pagamento recebido em pedido cancelado, `admin-actions` inteiro, mensagem do estorno do Checkout Pro, nota de segurança), tirada na `main`; (b) `scripts/ops/brand-text-proof.ts <ref> <arquivo>...`: extrai de cada arquivo, na `main` e no PR, todo texto (aspas, texto de modelo, texto de JSX e atributo), com `brand.X` trocado pelo valor, e compara texto por texto; o resultado vai em `docs/evidence/etapa-1-marca/pr6-dinheiro.txt`. **Qualquer diferença, até numa vírgula, é falha.**
**Reversão:** desfazer o commit da troca; não há migration nem dado. Os textos voltam a ser escritos à mão, iguais.
**Resultado:** 10 arquivos, 17 menções convertidas; catraca 88 → 71 menções (44 → 34 arquivos). Prova: 3.391 textos de 10 arquivos, **0 diferenças** contra a `main` (`docs/evidence/etapa-1-marca/pr6-dinheiro.txt`); foto dos textos de dinheiro igual; nenhum arquivo de pagamento fora da lista foi tocado (`src/integrations/payments/**`, `config/checkout-pro.ts`, `payments.service.ts`, `checkout-sessions.service.ts`, `config/store.ts`, carrinho, `src/middleware.ts`). A ferramenta `brand-text-proof` tem teste próprio (vírgula, espaço, acento, artigo errado, JSX).
**Revisão:** financeira (`.agents/skills/infinity-financial-review/SKILL.md`) além da revisão comum.

## Passo 7 — logo e cores (impacto, falhas e reversão escritos ANTES do código)
Análise completa: `analises/ETAPA-1-logo-e-cores.md` (coordenação). **O símbolo do infinito e o visual de hoje ficam EXATAMENTE iguais; nenhuma tela, imagem ou e-mail muda.**
**O que é:** as três cores da marca e as duas tintas passam a ter um lugar só em código (`config/brand-visual.ts`); o gerador de imagens, o e-mail, a animação da página inicial e a tinta reserva do componente leem dele; o CSS fica como está e um teste obriga `--st-r/g/b`, `--ad-rgb`, `--brand-ink` e `--brand-tech` a bater com a configuração. O gerador ganha `--out` (pasta de saída) e `--only=text` (sem navegador) e um teste o roda numa pasta temporária e compara com os arquivos versionados. O fim de linha de `brand-data.ts` fica fixo (LF) para o gerador dar o mesmo resultado no Windows.
**Fora (não toco):** `src/modules/shared-cart/share-card.tsx` (o Arq 56 redesenha essa imagem), `config/store.ts`, `src/middleware.ts`, carrinho e compra, as cores de parceiro (`partner-color.ts`: escolha do dono), a tela de erro de último recurso (`global-error.tsx`: tem de funcionar sem o CSS do site), a arte de produto e de manutenção, o caminho do selo do e-mail (regra do Nginx e teste R-112).
**Pontos que uma troca futura de marca precisa conferir (fora deste passo):** cores de parceiro, cartão do carrinho por link e tela de erro de último recurso repetem tons parecidos com os da marca de propósito.
**Impacto:** só código de configuração e testes; nenhum byte de imagem, linha de CSS ou e-mail muda. **Falhas consideradas:** (1) valor com caixa de letra diferente (CSS e e-mail usam minúsculas, o vetor maiúsculas): a foto do e-mail e a foto do desenho da animação falham na hora; (2) ruído de pixel na captura de tela (evidência, duas capturas seguidas da `main` primeiro); (3) fim de linha do Windows (`.gitattributes`); (4) PNG do gerador variar de máquina para máquina: o teste automático compara só o que é texto (SVG e `brand-data.ts`) e o resto vai por hash e por evidência local; (5) conflito com o #290/#291 (já na `main`: nada deles é tocado).
**Prova (fotos tiradas na `main` ANTES da troca):** hash dos arquivos da marca; variáveis de cor do CSS; lista de traços da animação; cabeçalho das páginas (imagem de compartilhamento, ícones, logo do Google); e-mails (a foto dourada já cobre); captura de tela como evidência (`docs/evidence/etapa-1-marca/pr7-logo-cores.txt`).
**Resultado:** `config/brand-visual.ts` criado (cores, tintas e dois caminhos); lido pelo gerador, pelo layout dos e-mails, pela animação (azul do brilho, inclusive o `rgba(45,107,255,…)` do fundo, que a análise não tinha achado), pela tinta reserva do `BrandLogo` e pelo JSON-LD. O gerador completo, rodado numa pasta temporária, devolve os 21 arquivos idênticos aos do projeto (`docs/evidence/etapa-1-marca/pr7-logo-cores.txt`). **Mudar um dígito do azul na configuração faz falhar 4 provas** (e-mails, animação, gerador, CSS). Junto: `brand.alone` ("sozinha"/"sozinho") para a frase "atualiza sozinha" seguir o artigo da marca (O1 da r309; mesma frase hoje, 0 diferenças pela prova de texto). **Reversão:** desfazer o commit da troca; sem banco, sem migration. **Revisão:** comum; o `refunds.service.ts` entra só pela palavra "sozinha", então vale um olhar financeiro curto.

## Ferramenta de comparação de telas (`tests/e2e/telas-texto.spec.ts`)
Não roda sozinha. `TELAS_SALVAR=antes.json` fotografa as telas (texto + soma do HTML) no código de antes; depois de trocar o código,
`TELAS_COMPARAR=antes.json` fotografa de novo e falha mostrando as linhas que diferem. Hoje fotografa a conta do cliente de teste e o atendimento, no computador e no celular (16 telas). O painel do admin **não** entra: duas fotos seguidas do mesmo código
diferem (contagens e horários mudam sozinhos); a prova do painel no passo 1 foi feita com um script temporário. Precisa de servidor no ar (`E2E_BASE_URL`) com o banco do E2E (`scripts/e2e/reset.sh`; dados inventados). A foto não guarda dado pessoal.
O HTML ignora scripts, comentários do React, ids gerados, o `<next-route-announcer>` do Next e o conteúdo de `<svg>`/`<img>` (a foto do produto às vezes cai no desenho de reserva).
`TELAS_PARCIAL=1` compara só o que foi fotografado agora; `TELAS_HTML_DIR=pasta` guarda o HTML limpo de cada tela para ver o que difere.

## O que ficou de fora deste passo (e por quê)
- **Dinheiro (PR 6, com revisão financeira):** `empresa/page.tsx` (texto do alerta de estorno), `pedidos/[id]/page.tsx`, `pedidos/actions.ts`,
  `pos-venda/actions.ts`, `components/admin/observed-refunds.tsx`, `components/admin/refund-entry.tsx`, `config/payments.ts`,
  `config/checkout-pro.ts` e os serviços de pagamento/estorno.
- **Arquivos que já mudam em PRs abertos (#278, #281, #282):** `error-screen.ts` (#278), `checkout-flow.tsx`, `share-card.tsx` e
  `separado/[codigo]/page.tsx` (#281). Entram depois que esses PRs forem para a `main`.
- **Páginas e textos públicos** (PR 4: espera o veredito do Merchant Center), **e-mails** (PR 2: espera #279 e #280), conta do cliente e
  atendimento (PR 3), mensagens de servidor (PR 5), logo e cores (PR 7), `scripts/deploy` e seed (Etapa 3).

## Prefixos internos — NÃO trocar (perderiam sessão, carrinho, backup ou banco)
Não são texto de tela e não saem na catraca (minúsculas). Trocar qualquer um deles quebra algo que já existe:
- **Cookies:** `infinity_conta` e as variantes (`_confirmacao`, `_orders`, `_google`, `_orcamentos`, `_parceiro`, `_sid`, `_stats`, `_consent`, `_cart`…).
- **Navegador (localStorage/sessionStorage):** `infinity:aviso-carrinho:<id>`, `infinity.wa-note`, `infinity_ads_conv_<id>`.
- **Backup e privacidade — os mais perigosos:** o parâmetro de criptografia `infinity-backup v1` (trocar = **não abrir mais os backups já feitos**),
  o prefixo `infinity/` dos objetos no Drive, o nome `infinity-<data>-….ibk` e a expressão que o reconhece, as pastas temporárias
  (`infinity-backup-`, `infinity-restore-`, `infinity-lapides-`), a marca `.infinity-tmp`, os recibos (`kind: "infinity-backup-…"`,
  `"infinity-privacy-tombstones"`), `appProperties.infinityKey`.
- **Banco:** `set_config('infinity.privacy_anonymize')` (usado por gatilho de migration).
- **Código e serviço:** `refundChannel: "infinity"` (valor de enumeração) e `service: "infinity-store"` em `/api/health` (healthcheck e scripts leem).
- **Arquivos:** `public/brand/infinity-*`, `public/email/infinity-mark.png` e os scripts de instalação (Etapa 3).
Esses nomes são internos e estáveis. Não há motivo para trocá-los, só para não criar novos
com o nome (o `slug` serve se um dia fizer falta).
