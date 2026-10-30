# E-mails da loja com a identidade da Infinity (um layout só)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (15/10/2026). Este documento foi escrito **antes** do código (regra do `CLAUDE.md`): a mudança passa por
> TODOS os e-mails da loja, inclusive o código de acesso (acesso), os avisos de pedido/pagamento/estorno (dinheiro e pedido) e
> o orçamento. **Não muda quando cada e-mail sai** — a apresentação é nova e, desde 16/10, **o texto de cada e-mail também ganhou explicações** (pedido do dono; ver §10).

## 1. Problema
Hoje há dois estilos: o `renderEmail` (atendimento: cinza/preto simples) e HTML cru nos demais (`<p>`, `<ul>`, sem marca, sem
botão, nome de produto sem escape). Nenhum tem a marca Infinity, nenhum aparece bem no escuro, e os de pedido não têm tabela.

## 2. O que muda (só a apresentação)
- **UM layout** (`src/modules/notifications/email-layout.ts`, fonte única): ~600 px, tabelas + CSS inline, cabeçalho com a
  marca (∞ + "Infinity Technology"), faixa RGB da marca, título, blocos de conteúdo, botão no padrão do site (grafite com texto
  claro, igual ao botão primário da loja), rodapé com os contatos de **Empresa** (WhatsApp e e-mail do painel, quando houver).
- **Celular** (`max-width:600px` + regras para tela ≤ 480 px) e **modo escuro** (`prefers-color-scheme` + `color-scheme`),
  com as mesmas cores do site (claro: `#f6f6f3`/`#fff`/`#16181d`; escuro: `#0f1013`/`#16171b`/`#ededea`).
- **Sempre há a versão texto**, montada do MESMO modelo (não de uma cópia do HTML).
- **Tabela de itens** nos avisos de pedido: quantidade × nome (opção) e o total — exatamente o que já ia (sem preço unitário,
  sem custo, sem dado interno). O bloco `items` também aceita foto, "R$ x cada" e valor por linha, e o bloco `facts` aceita
  frete e destino: é o que o aviso de venda ao dono (PR #64) precisa, **estruturado e escapado** (ver §7).
- **Mantido igual:** assunto, texto de cada frase, os gatilhos (quando cada e-mail sai), a idempotência, a auditoria, o
  código FORA do assunto e fora de log, o destinatário fora do log. A linha "Acompanhe em …" vira botão; o texto continua
  idêntico na versão texto.

> **Exceção deliberada — código de acesso e e-mails de segurança da conta** (códigos, "você já tem conta", senha alterada):
> saem com a marca e o layout, mas **sem os contatos de Empresa no rodapé**. O envio é **fora da resposta**
> (`void sendAccessCodeEmail` em `customer-auth.service`: o tempo não denuncia se o endereço tem conta/pedido) e os fluxos — e
> os testes — esperam o e-mail logo após a emissão do código; ler as configurações (banco) antes de chamar o remetente atrasava o
> envio e fazia o e-mail "sumir" para quem lê a caixa logo depois (achado na rodada de banco: `quote-admin-flow`, `r104`,
> `sec01`, `quote-email-lookup`; `docs/evidence/emails-identidade/before-timing.log`). Os demais e-mails (pedido, orçamento,
> pós-venda, devolução, reembolso, atendimento) já esperavam o banco e levam os contatos.

### E-mails migrados (todos)
| Grupo | Onde nasce |
|---|---|
| pedido recebido / pagamento aprovado / enviado / entregue / cancelado / estornado | `sendOrderEmail` |
| código de acesso (entrar, consultar pedido, consultar/listar orçamentos) | `sendAccessCodeEmail` |
| segurança da conta (confirmar e-mail, redefinir senha, "você já tem conta", senha alterada — este ganhou um link fixo de "Atendimento", B-5) | `sendAccountSecurityEmail` |
| orçamento pronto / atualizado (B-10) | `sendQuoteNoticeEmail` + `quoteNoticeEmail` |
| pós-venda (cancelamento/devolução solicitados e mudanças de situação) | `sendAfterSalesEmail` |
| devolução (autorizada, etiqueta, recebida, concluída) e reembolso (iniciado, concluído) | `sendReturnEmail`, `sendRefundEmail` (**o reembolso e, em `sendOrderEmail`, o estorno e o cancelamento saem SEM os contatos de Empresa** — R-121) |
| atendimento (recebido, resposta, resolvido) | `supportTemplates` via `deliveries.service` |
| lembrete de pagamento (PR #61, já na `main`) | `sendPaymentReminderEmail` + `paymentReminderEmail` — migrado para o layout (mesmas frases e ordem; o endereço vira o botão "Pagar pedido") |

## 3. Regras de segurança do layout (testadas)
1. **Tudo escapado** — título, parágrafos, nome de produto, opção, código, nome da loja, contatos, frete/destino. Nome de produto
   passa a ser escapado (antes ia cru no HTML do pedido).
2. **Nenhuma porta de HTML cru** (revisão do #68, M-1). O layout NÃO aceita HTML "pronto" de quem chama: todo conteúdo vem de blocos
   estruturados (`p`, `lead`, `note`, `code`, `facts`, `items`), que o próprio layout escapa e confere. (Houve um `extra` com
   lista negra de tags: a revisão mostrou contornos — link externo, pixel, comentário condicional do Outlook, rodapé falso — e um
   falso positivo que apagava conteúdo; foi retirado, e um `extra` passado por engano é ignorado.) Um teste lê o código e falha se
   algum arquivo de `src/modules` montar `<p>`, `<table>`, `<html>`… à mão.
3. **Link só do próprio site.** O botão e qualquer endereço no texto só viram link se a origem for a do `NEXT_PUBLIC_SITE_URL`.
   Outro endereço (ou `javascript:`, `data:`, `//host`, ou com barra invertida — B-3) **não vira link**: o botão é descartado e a
   linha do texto também, com um `console.warn` que traz só o RÓTULO do botão, nunca o endereço (B-7). Exceções, validadas: o
   **WhatsApp DA LOJA** (o `wa.me/<dígitos>` de Empresa; qualquer outro número em texto livre — ex.: um código de rastreio digitado
   por um operador — fica como texto, B-2) e o `mailto:` do e-mail de Empresa (só endereço simples: nada de `?bcc=`, `&`, `%`,
   vírgula). **Nunca lança erro** (um e-mail com link estranho sai sem o link).
4. **Imagem só do próprio site (https público) ou da origem pública de imagens configurada (S3/R2).** A marca vem de
   `<site>/email/infinity-mark.png` (arquivo estático do repo); as fotos do bloco `items` vêm do site ou do `S3_PUBLIC_URL`; outra
   origem vira o quadro "sem foto". Em produção com o site em `localhost` não há imagem (só texto). O Gmail não mostra `data:`;
   por isso nunca se usa. Sem a imagem o cabeçalho continua legível: o nome da loja é TEXTO nas cores da loja. A imagem da marca é
   decorativa (o nome já está em texto ao lado): `alt=""` (WCAG 1.1.1); alguns clientes de e-mail (e o Chromium da captura 99)
   ainda desenham uma caixinha quando bloqueiam a imagem.
5. **Sem script, sem CSS externo, sem fonte externa, sem pixel de rastreio.**
6. **Nenhum dado novo no e-mail.** O layout só recebe o que cada e-mail já levava + o nome e os contatos de Empresa. Exceção
   deliberada, a pedido da revisão (B-5): o e-mail "senha alterada" ganha o link fixo de Atendimento do próprio site.
7. **Configurações fora do ar não calam o e-mail:** a leitura de Empresa falha → sai sem os contatos no rodapé.
8. **Prévia na caixa de entrada:** o texto oculto leva a 1ª frase do e-mail e nunca o código — nos clientes que montam a prévia
   pelo HTML. Quem monta pela parte TEXTO (notificação do celular, relógio) pode mostrar o código nas primeiras linhas: dependência
   de homologação, não regressão (B-4).

### Contatos de Empresa nos e-mails financeiros (revisão do #68, M-2) — risco R-121
O rodapé leva o WhatsApp e o e-mail cadastrados em **Empresa** nos e-mails de pedido, pagamento, lembrete de pagamento, orçamento e
atendimento. (A revisão do #68 apontou que isso também alcançaria **pedido estornado e reembolso** — veja a decisão abaixo.) Quem tomar uma sessão `admin` (`settings.write`, sem reautenticação — R-02/R-15) e trocar o WhatsApp faria todo e-mail
financeiro autêntico sair com o número do atacante ("fale conosco para receber o reembolso"). Medidas **neste PR**: o painel de
impacto de "Dados da empresa" passou a dizer isso (fonte única `ADMIN_ACTIONS["store.company"]`, com teste); o formato é
validado (`wa.me/<dígitos>`; e-mail simples sem `?bcc=`); e-mails de **código e de segurança da conta não levam contatos**.
**Decisão do dono (16/10/2026), aplicada neste PR:** os e-mails do **estorno** — "Pedido N estornado" e "Pedido N cancelado" (que
fala do estorno; N-8 da conferência) em `orderEmail` (`NO_CONTACTS_KINDS`: tira os contatos mesmo se alguém passar uma marca com eles) e
"reembolso iniciado"/"reembolso concluído" (`sendRefundEmail` → `loadEmailBrand({ contacts: false })`) — saem **sem o WhatsApp e o
e-mail de Empresa**, só com a marca, até existirem alerta + reautenticação (abaixo). Os de pagamento aprovado, lembrete, orçamento e
atendimento ainda levam os contatos.
**O aviso aparece na tela da Empresa** (N-1 da conferência): o painel de impacto da página usa o modo *compacto*, que só mostra o campo
`risk`; `ADMIN_ACTIONS["store.company"].risk` diz "vão no rodapé dos e-mails de pedido, pagamento, lembrete, orçamento e atendimento (não
nos de estorno, reembolso e cancelamento): confira o número antes de salvar", e um teste fixa o campo, o uso do painel compacto e que o
`risk` fica fora do bloco que o modo compacto esconde.
**Condição para os contatos voltarem aos e-mails do estorno e do cancelamento (só por nova decisão do dono):** (1) o alerta ao dono
quando WhatsApp/e-mail de Empresa mudarem estar em produção (PR dos alertas de segurança, R-23) **e** (2) a reautenticação para
`settings.write` na ação de Empresa (2FA do painel, B1). Voltar é tirar `order_refunded`/`order_cancelled` de `NO_CONTACTS_KINDS` e o
`contacts: false` de `sendRefundEmail`, e ajustar o `risk` e os testes. Registrado em
[`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md) (R-121).

## 4. Cenários de falha
| Cenário | Resultado |
|---|---|
| Configurações (Empresa) indisponíveis | e-mail sai sem WhatsApp/e-mail no rodapé; nada é adiado |
| Sem WhatsApp e/ou sem e-mail em Empresa | a linha de contato some (sem link vazio, sem "undefined") |
| Valor `[CONFIGURAR…]` em Empresa | tratado como não configurado (regra que já existia em `storeContact`) |
| Nome de loja com `<`, `&`, aspas | escapado |
| Nome de produto/opção com HTML | escapado |
| Site em `localhost` em produção | sem imagem; link do botão continua o que o chamador montou (a readiness já bloqueia) |
| Cliente de e-mail sem imagem / sem CSS | cabeçalho em texto, tabela legível, botão é link sublinhado, versão texto completa |
| Cliente sem suporte a modo escuro | aparece no claro (cores base são as do claro) |
| Link de fora do site vindo de um chamador | descartado, e-mail sai sem ele, com `console.warn` sem o endereço; um teste prova |
| Chamador antigo passa HTML pronto (`extra`) | ignorado: nada dele chega ao e-mail (teste com 7 contornos da revisão) |
| Código de rastreio / texto livre com `wa.me` de outro número | fica texto, sem link |
| Foto fora do site e do `S3_PUBLIC_URL` | quadro "sem foto" |
| Renderização lança erro | não pode: o layout é puro e tolera campos vazios; falha de **envio** segue auditada como antes |
| Reenvio / clique duplo / webhook repetido | inalterado: idempotência continua na auditoria e na fila de entrega |
| Envio do código de acesso (fora da resposta) | chama o remetente **na mesma volta**, sem ler Empresa antes (teste: `sendAccessCodeEmail`/`sendAccountSecurityEmail` já chamaram o remetente quando a função devolve a promessa); rodapé sem contatos |
| Resposta perdida / provedor fora no código | inalterado: falha vira `false` e a tela continua neutra |

## 5. Impacto
- **Código:** `email-layout.ts` (novo, o layout), `email-brand.ts` (novo, lê os contatos de Empresa), `templates.ts`
  (`renderEmail` passa a usar o layout; mesma assinatura + `blocks`, `brand`), `notifications.service.ts` (cada `send*` monta o
  modelo em vez de HTML cru; construtores puros exportados: `orderEmail`, `accessCodeEmail`, `accountSecurityMail`,
  `afterSalesEmail`, `orderNoticeEmail`, `followUp`), `deliveries.service.ts` (marca para o atendimento), `quote-notice.ts`
  (`quoteNoticeEmail`), `public/email/infinity-mark.png` (novo; `scripts/dev/generate-brand-assets.mjs` o gera, a partir do SVG oficial).
- **Ferramentas de teste (só desenvolvimento/prévia):** `/dev/caixa-de-saida/<id>` (HTML do e-mail como o cliente vê; 404 em
  produção ou sem `EMAIL_TRANSPORT=outbox`; id fora do formato `<epoch>-<8 hex>` = 404; a rota declara uma CSP restritiva, mas o
  `next.config.ts` aplica a global a `/:path*` e **pode sobrescrevê-la** (B-1) — por isso a proteção real é o escape do layout e a
  rota não existir em produção, não a CSP da resposta), `readOutboxMessage`
  (`outbox-sender.ts`), `scripts/dev/email-previews.ts` (monta os 27 e-mails de exemplo na caixa de saída) e
  `scripts/dev/email-screenshots.mjs` (computador/celular × claro/escuro).
- **Sem migration, sem mudança de dados, sem mudança em pedido/pagamento/estoque/permissão.** Nenhuma chave nova.
- **Testes existentes que checavam o HTML antigo** (`<a href="…">` sem estilo; "sem imagem") foram ajustados para o HTML novo
  — o texto continua igual e continua testado.

## 6. Rollback
- **Sem deploy:** não há chave. (Se um cliente de e-mail específico exibir mal, o texto simples sempre vai junto.)
- **Com deploy:** reverter o PR. Sem migration, nada a desfazer no banco; e-mails já enviados não mudam.
- A faixa de "link só do site" é conservadora: se um link legítimo for descartado por engano, o e-mail sai sem botão mas com
  o endereço por extenso no texto — o `test` desta mudança trava o caso.

## 7. Fora do escopo / combinar
- **Lembrete de pagamento (PR #61):** entrou na `main` antes deste PR e foi **migrado aqui** (merge da `main` no branch): mesmo
  assunto, mesmas frases na mesma ordem, o endereço vira o botão "Pagar pedido"; "Se você já pagou…" e "Este é o único lembrete…"
  vão sob o botão. Nenhuma regra do #61 mudou (janela, uma vez só, conta × visitante).
- **Ordem de merge e receita (revisão do #68, M-3):** este PR entra ANTES de #61, #62 e #64. Conflitos esperados (verificados com
  `git merge-tree`): #62 em `templates.ts` e `deliveries.service.ts`; #64 em `templates.ts`; #61 em `notifications.service.ts`;
  #63 só em `docs/README.md`. Receita: em `templates.ts`, ficar com o lado deste PR (reexporta `escapeHtml`, `publicBaseUrl`,
  `renderEmail`, `RenderedEmail` do layout) e descartar as cópias locais; manter `staffConversationEmail` e
  `SupportTemplate = … | "staff_conversation"` do #62; em `deliveries.service.ts`, os dois imports e o ramo `staff_conversation`
  antes do `ctx` (com `brand: await loadEmailBrand()`); o #64 troca o `extra` por `blocks` (`items` com foto, "R$ x cada" e valor;
  `facts` para frete e destino); o lembrete do #61 já foi migrado neste PR. **Os testes dos PRs
  seguintes passam a usar `env.NEXT_PUBLIC_SITE_URL` nos links — corrige-se o TESTE, nunca a regra de origem do link.**
- **"Falar com o cliente" (PR #62)** acrescenta `staffConversationEmail` chamando `renderEmail(…, footer)`: o layout aceita o
  parâmetro `footer`; ele herda a identidade sem mudança.
- **Aviso de venda ao dono (item 2, é do Arquiteto — PR #64)** usava `renderEmail({ footer, extra })`. O `extra` (HTML cru) foi
  **retirado** (revisão do #68, M-1). O #64 passa a descrever o conteúdo em blocos: `items` (`photos: true`; por linha `name`,
  `option`, `qty`, `unit: "R$ 10,00 cada"`, `amount`, `imageUrl`), `facts` (Frete, Destino: "Campinas/SP (endereço completo no
  painel)"), `totals` ("Total do pedido"). O `footer` continua aceito.
- **Revisão visual/acessibilidade (skill `infinity-visual-accessibility-review`), o que foi verificado:** computador e celular
  (390 px), claro e escuro, em Chromium (capturas); contraste calculado (WCAG 1.4.3, mínimo AA 4,5:1): tinta/branco 17,8; texto
  secundário/branco 6,3; secundário/quadro cinza 5,5 (o menor); escuro: tinta/card 15,3, secundário/card 7,3, secundário/quadro 6,8;
  botão 16,4 (claro) e 16,2 (escuro); botão com 48 px de altura (alvo > 44 px);
  link sempre sublinhado (significado além da cor); um só `<h1>`; `lang="pt-BR"`; tabelas de layout com `role="presentation"`;
  endereço longo quebra (`overflow-wrap:anywhere`). **Não verificado:** Gmail/Outlook/Apple Mail reais, leitor de tela, zoom do
  cliente de e-mail.
- Se algum texto parecer ruim (ex.: "Seu pedido foi enviado." sem link para acompanhar), **propor à parte** — não foi mudado.

## 8. Testes (escritos antes do código)
- `src/modules/notifications/__tests__/email-layout.test.ts` — escape de tudo, link só do site (botão, texto, `javascript:`),
  imagem só do site, texto sempre, contatos presentes/ausentes, escuro/celular/600 px, sem script, bloco de itens.
- `src/modules/notifications/__tests__/email-single-layout.test.ts` — um layout só: nenhum arquivo de `src/modules` monta HTML à mão.
- `config/__tests__/admin-action-impact.test.ts` — o painel de impacto de "Dados da empresa" cita os e-mails e diz que estorno, reembolso e cancelamento ficam fora; o aviso mora no `risk`, o único texto do painel compacto (M-2, N-1, R-121).
- `tests/db/r121-refund-emails-contacts.test.ts` — com WhatsApp e e-mail em Empresa, "estornado", "reembolso iniciado" e "reembolso concluído" (total e parcial) e "cancelado" saem sem os contatos; o pagamento aprovado do mesmo pedido continua levando.
- `src/modules/payments/__tests__/payment-reminder.test.ts` e `tests/db/payment-reminder.test.ts` — o lembrete no layout da marca (botão, frases e ordem de antes, só links do site).
- `src/modules/notifications/__tests__/email-brand-catalog.test.ts` — **cada e-mail** (os 6 de pedido, código, segurança,
  orçamento, pós-venda, devolução/reembolso, atendimento) usa o layout da marca e tem versão texto; o texto de cada um
  continua com as frases de antes.
- Banco: `tests/db/orders.test.ts` (contatos de Empresa no rodapé; configurações fora do ar → sai sem contatos) e as suítes que
  leem o código do e-mail logo após a emissão (`quote-admin-flow`, `r104`, `sec01*`, `quote-email-lookup`, `r88*`, `r99`,
  `customer-account`, `google-sign-in`, `r87-delta-review`) — todas passam com o envio do código na mesma volta.
- Evidência: `docs/evidence/emails-identidade/before.log`, `before-timing.log` e `before-review.log` e `before-merge-61.log` e `before-n1-n8.log` (falham antes: as cinco rodadas
  — layout, envio do código, correções da revisão independente, migração do lembrete + estorno sem contatos, aviso na tela da Empresa + cancelamento sem contatos) e `after-unit.log`, `after-db.log`.

## 9. Capturas para o "sim" do dono
`coordenacao\capturas\emails\` — cada e-mail, computador e celular, claro e escuro, com `LEIA-ME.md`. O "sim" do dono é
exigido antes do merge (a mudança é visual).

## 10. Textos explicativos (pedido do dono, 16/10/2026) — **substitui a frase "não muda o que cada e-mail diz"**
Palavras do dono: "os e-mails têm que ter mais explicações dentro deles, está muito seco, caso o cliente não tenha entendido algo, vai
ficar complicado" e "tem que avisar que saiu para entrega, e o código de rastreio tem que ter um indicativo de onde ele vai usar esse
código". O **quando sai** continua igual (gatilhos, idempotência, auditoria); o **que diz** agora segue uma regra única: cada e-mail
responde **o que aconteceu**, **o que acontece agora (e em quanto tempo)**, **se o cliente precisa fazer algo**, **onde ver o pedido**
(o botão "Ver pedido", que usa a mesma regra de acesso do R-87: pedido da conta → página do pedido na conta; sem conta → "Meus
pedidos" com o número e o código por e-mail — **nunca um link que dispense o código**) e **onde pedir ajuda** (a página de Atendimento
do site — **exceto** nos e-mails de estorno, reembolso e cancelamento, onde a ajuda é a **página do pedido**, porque a página de
Atendimento mostra o WhatsApp e o e-mail de Empresa, M-3 da revisão de 17/10; o WhatsApp e o e-mail de Empresa ficam só no rodapé, e
**nunca** nos e-mails de estorno, reembolso, cancelamento, códigos, segurança da conta e "Falar com o cliente").

Onde mora o texto: `src/modules/notifications/email-copy.ts` (os seis avisos do pedido), `notifications.service.ts` (código, segurança,
pós-venda, devolução, reembolso, lembrete), `templates.ts` (atendimento e "Falar com o cliente"), `quote-notice.ts` (orçamento).

### 10.1 O que o e-mail 03 mudou
"Pedido enviado" virou **"Pedido N enviado: está a caminho"**: diz que o pedido saiu da loja e está a caminho, por qual transportadora (a
gravada na Expedição), mostra o **código de rastreio** e explica **o que é e onde usar** (site ou aplicativo da transportadora; no caso
dos Correios, o site `rastreamento.correios.com.br`, escrito como **texto**, nunca como link), que o código pode levar algumas horas para
aparecer, o prazo de entrega informado na compra e que **outro e-mail chega quando a nossa equipe confirmar a entrega**. O 04 ("entregue")
só sai quando a loja marca o pedido como entregue — e agora diz isso, o que fazer se não recebeu ou veio com problema e o **direito de
arrependimento** (7 dias, pelo site, também sem conta).

### 10.2 Cada promessa tem origem no código (nada inventado)
| E-mail | Promessa no texto | De onde vem |
|---|---|---|
| 01 recebido, lembrete | itens separados por **30 minutos** | `checkoutConfig.reservationTtlMinutes` (`config/checkout.ts`); o texto lê o config |
| 01, lembrete | se o prazo passar, os itens **voltam para a venda**; se pagar depois, a loja confere o estoque e **fala com o cliente** antes de enviar | `expireReservations` só libera a reserva (o pedido não é cancelado); pagamento tardio realoca ou abre exceção visível (R-37/R-40), e a página diz "vamos falar com você antes do envio" |
| 01 | pagar com o Mercado Pago (cartão ou Pix), na página do Mercado Pago; a loja não recebe dados de cartão | `checkout-pro-box.tsx`, `CHECKOUT_PRO.md` |
| 02 | "O envio é feito em até **N dias úteis**" | o maior `leadTimeDays` dos itens, ou `shipping.default_lead_time_days` — a **mesma regra** da página do produto ("Envio em até N dias úteis"); sem prazo → a frase some (nenhum número chutado). Hoje o padrão da loja é PROVISÓRIO no seed: o dono confirma |
| 02, 03 | "você recebe outro e-mail, com o código de rastreio" | `changeOrderStatus(shipped)` → `order_shipped` com a expedição gravada |
| 03 | transportadora e serviço; código de rastreio | `Shipment.provider/serviceName/trackingCode` (digitados na Expedição; **validados** no cadastro e de novo no e-mail por `carrier-text.ts` — sem site, e-mail, telefone, quebra de linha ou controle, M-2 da revisão de 17/10; escapados; sem código ou com valor suspeito → "ainda não foi informado") |
| 03 | **Correios → `rastreamento.correios.com.br`** | **Não existe no código**: `TRACKING_LINKS` e `trackingUrlHosts` estão vazios de propósito (Etapa 25: nenhuma URL de transportadora é "chutada"). Vai só como TEXTO, por pedido da coordenação; o Revisor/dono confirmam. Outra transportadora → o nome + "site ou aplicativo da transportadora" |
| 03 | prazo de entrega "até N dias úteis depois do envio" | `order.shippingSelected.etaDays` (a cotação escolhida na compra), como o `deadlineText` da conta |
| 03, 04 | "outro e-mail quando a equipe confirmar a entrega" / "este aviso sai quando a equipe marca como entregue" | `autoDeliverOrderFromTracking: false` (`config/logistics.ts`): a entrega é confirmação **manual**; `changeOrderStatus(delivered)` → `order_delivered` |
| 04 | arrependimento: **7 dias** a partir do recebimento (CDC art. 49), pelo site, **também sem conta**; não enviar o produto antes das instruções; frete de volta da loja; valor integral quando o produto voltar | `afterSalesConfig.withdrawalDays` (o texto lê o config); R-87 ("Cancelamento, troca e devolução" na página do pedido sem conta); `afterSalesNextStep` ("Não envie o produto antes disso"); `WITHDRAWAL_HINT*` (frete de volta da loja) e R-103/F=2 (estorno quando o produto voltar) |
| 05 cancelado, 06 estornado, reembolso | o valor volta pelo **mesmo meio**; o prazo na fatura/extrato **depende do banco ou operadora** (nenhum número de dias); nada foi cobrado se não pagou; os itens voltam para a venda; **no 05, "a equipe faz o estorno e a situação aparece na página do pedido"** (o 05 NÃO promete "outros e-mails": no Checkout Pro o estorno é no painel do Mercado Pago e nenhum e-mail sai — M-1 da revisão de 17/10) | frases que já existiam + `cancelOrder` libera a reserva; `order-view.ts` ("Estornado" na página do pedido) |
| devolução, pós-venda | "o próximo passo é com você"; "você recebe um e-mail a cada mudança"; nada é cancelado/estornado/devolvido sem análise | `afterSalesNextStep`, `STATUS_PUBLIC`, e-mails por mudança de situação (`sendAfterSalesEmail`, `sendReturnEmail`) — **nenhum prazo** |
| orçamento | "nada é cobrado ao aprovar": vira pedido e o pagamento é no pedido, pelo Mercado Pago, com o total à vista | `R-102_ORCAMENTO_VALORES_APOS_ACEITE.md` ("nada é cobrado sozinho… o cliente vê o total no pedido e no Mercado Pago antes de pagar") |
| atendimento | a resposta não vai por e-mail; se o problema voltar, responder na mesma conversa reabre; **nenhum prazo de resposta** | `templates.ts` (nunca leva o texto da mensagem) e `config/support.ts` §26A.2 ("nada de prazo prometido") |
| códigos, segurança da conta | "não compartilhe este código; a equipe nunca pede o seu código"; "a Infinity nunca pede a sua senha" | nenhum fluxo do sistema pede código ou senha ao cliente |
| Falar com o cliente (#62) | a mensagem não vai no e-mail; "se você não esperava, acesse o site digitando o endereço" | `staffConversationEmail`; sem contatos de Empresa (M-3 do #62) |

### 10.3 Cabeça de golpista (skill `infinity-security-review` §2.2)
Nenhum e-mail ensina o cliente a confiar em link ou número que um atacante possa trocar: **links só do próprio site** (o endereço dos
Correios é texto); **nenhum telefone ou WhatsApp digitado no corpo** — os contatos de Empresa vão só no rodapé, e fora dos e-mails sensíveis (R-121; o
único WhatsApp no corpo é o link da loja na linha da nota fiscal do 01, `fiscalInline`, que já existia); o texto nunca pede
senha, código nem dado de cartão e **nunca manda ligar**; os e-mails de código e de segurança dizem "não compartilhe este código" e "a
Infinity nunca pede a sua senha"; o e-mail de "Falar com o cliente" (iniciado pela equipe, o mais parecido com golpe) orienta a **não
clicar se não esperava** e a entrar pelo site. Nome de transportadora, código e serviço (digitados no painel) só entram se passarem
pelo filtro de `carrier-text.ts` (M-2) e vão **escapados**. Os e-mails de estorno, reembolso e cancelamento **não levam à página de
Atendimento** (ela mostra o WhatsApp de Empresa): a ajuda é a página do pedido (M-3). Os testes (`email-texts.test.ts`,
`carrier-text.test.ts`, `r121-refund-emails-contacts.test.ts`, `orders.test.ts`) travam tudo isso.

### 10.4 Testes e capturas
`src/modules/notifications/__tests__/email-texts.test.ts` — frases-chave por e-mail e as travas acima (os números vêm do config: se o
config mudar, o texto muda); falhava antes (`docs/evidence/emails-identidade/before-textos.log`). Capturas: **todas** regravadas no SHA
final, com o antes × depois do texto de cada e-mail no `LEIA-ME` da pasta de capturas.

## 11. Correções da revisão independente de 17/10/2026 (M-1, M-2, M-3 do #68, SHA revisado `264a95f`)
Escrito **antes** do código (regra do `CLAUDE.md`); os testes que falham antes estão em `docs/evidence/emails-identidade/before-revisao-17-10.log`.

| Achado | O que muda | Impacto e cenário de falha | Rollback |
|---|---|---|---|
| **M-1** — o 05 ("cancelado") promete "outros e-mails sobre o estorno" e a devolução "resolvida" promete "outro aviso" de reembolso; no Checkout Pro o estorno é feito no painel do Mercado Pago e **nenhum e-mail sai** | O 05 passa a dizer o que acontece de fato: a equipe faz o estorno pelo mesmo meio e **a situação aparece na página do pedido** ("Estornado" — `order-view.ts`). O texto da devolução concluída deixa de prometer aviso de reembolso | Só texto. Cenário: pagamento retido aprovado → cancelamento → estorno no painel do MP → o cliente não espera um e-mail que nunca chega nem procura "ajuda" por conta própria | reverter o commit (só `email-copy.ts` e `RETURN_TEXT`) |
| **M-2** — transportadora, serviço e código de rastreio (texto livre da Expedição, papel **atendimento**) vão no corpo autenticado do 03, junto da frase "digite no site da transportadora" | (a) o cadastro da Expedição (`shipmentInputSchema`) **recusa** URL, domínio, `@`, telefone (≥ 8 dígitos no nome/serviço), quebra de linha, caractere de controle e de direção de texto; (b) o e-mail aplica o **mesmo** filtro (`carrier-text.ts`) a qualquer registro já gravado: valor suspeito não entra no e-mail (some a frase da transportadora; código suspeito = "ainda não foi informado") | Cenário: sessão de atendimento tomada grava "pague em correios-taxa.com.br ou (11) 9…" e marca "enviado" em lote → cada cliente pago recebe um e-mail autêntico com a isca. Agora: o cadastro recusa e, se algo já estiver gravado, o e-mail omite | reverter o commit; o cadastro volta a aceitar texto livre (sem migration) |
| **M-3** — a "página de Atendimento" dos e-mails do R-121 (05, 06, reembolso iniciado e concluído) mostra o WhatsApp e o e-mail de Empresa: contorna o R-121 em um clique | Nesses quatro e-mails a ajuda passa a ser "**peça ajuda pela página do pedido**" (só com a conta ou o código do e-mail), sem o endereço da página de Atendimento. Os demais continuam com o link | Cenário: admin tomado troca o WhatsApp → cliente com reembolso que não aparece segue o e-mail → antes: página pública com o número do atacante; agora: página do pedido (exige conta/código). **Resíduo registrado no R-121** (a página do pedido mostra o contato de Empresa a quem já provou acesso; e-mails de código e de segurança da conta ainda citam a página de Atendimento) | reverter o commit |

Também neste PR (BAIXA da mesma revisão): **B-8** (§10.2, §10.3 e o cabeçalho de `email-copy.ts` dizem onde o WhatsApp realmente aparece). **Não feitos aqui** (ficam para a coordenação decidir): B-1 (retirada na loja), B-2 (frete a combinar), B-3 (prazo de despacho provisório), B-4 (nome da seção na conta × no pedido sem conta), B-5…B-7, B-9 (o "sim" do dono para o **cancelamento** sem contatos), B-10 (o botão "Ver pedido" estava aprovado para PR próprio), B-11…B-14.

**Resíduo aceito para a decisão do dono (registrado no R-121):** (1) a página do pedido — que só abre com a conta ou o código do e-mail — mostra o WhatsApp e o e-mail de Empresa a quem já provou acesso; (2) os e-mails de **código e de segurança da conta** ainda citam a página de Atendimento (pública); (3) o nome da loja (`store.name`, `settings.write`) aparece no cabeçalho e no rodapé de todos os e-mails, inclusive os sem contatos — quem troca o WhatsApp poderia trocar o nome para "… WhatsApp (11) 9…"; (4) todo campo do painel que vai para e-mail (nome de produto, transportadora) deveria passar por lista fechada ou filtro como o `carrier-text.ts` — aqui só a Expedição foi coberta.
