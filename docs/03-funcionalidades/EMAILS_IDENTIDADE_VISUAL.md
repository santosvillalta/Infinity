# E-mails da loja com a identidade da Infinity (um layout só)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (15/10/2026). Este documento foi escrito **antes** do código (regra do `CLAUDE.md`): a mudança passa por
> TODOS os e-mails da loja, inclusive o código de acesso (acesso), os avisos de pedido/pagamento/estorno (dinheiro e pedido) e
> o orçamento. **Não muda o que cada e-mail diz nem quando ele sai** — só a apresentação.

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
  sem custo, sem dado interno). O bloco aceita foto e preço por linha para o aviso de venda ao dono (item 2 da fila), que
  ainda não usa.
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
| segurança da conta (confirmar e-mail, redefinir senha, "você já tem conta", senha alterada) | `sendAccountSecurityEmail` |
| orçamento pronto / atualizado (B-10) | `sendQuoteNoticeEmail` + `quoteNoticeEmail` |
| pós-venda (cancelamento/devolução solicitados e mudanças de situação) | `sendAfterSalesEmail` |
| devolução (autorizada, etiqueta, recebida, concluída) e reembolso (iniciado, concluído) | `sendReturnEmail`, `sendRefundEmail` |
| atendimento (recebido, resposta, resolvido) | `supportTemplates` via `deliveries.service` |
| lembrete de pagamento (PR #61) | entra depois que o #61 estiver na `main` (mesmo arquivo; ver §7) |

## 3. Regras de segurança do layout (testadas)
1. **Tudo escapado** — título, parágrafos, nome de produto, opção, código, nome da loja, contatos. Nome de produto passa a ser
   escapado (antes ia cru no HTML do pedido).
2. **Link só do próprio site.** O botão e qualquer endereço no texto só viram link se a origem for a do
   `NEXT_PUBLIC_SITE_URL`. Outro endereço (ou `javascript:`, `data:`, `//host`) **não vira link**: o botão é descartado e a
   linha do texto também. Exceção explícita: o WhatsApp da loja (`https://wa.me/<dígitos>`) e o `mailto:` do e-mail de
   Empresa, ambos validados e só no rodapé/aviso fiscal. **Nunca lança erro** (um e-mail com link estranho sai sem o link,
   não derruba a mudança de status do pedido que o chamou).
3. **Imagem só do próprio site (https público).** A marca vem de `<site>/email/infinity-mark.png` (arquivo estático do repo);
   em produção com o site em `localhost` não há imagem (só texto). O Gmail não mostra `data:`; por isso nunca se usa. Sem a
   imagem o cabeçalho continua legível: o nome da loja é TEXTO nas cores da loja. A imagem é decorativa (o nome já está em texto ao lado): `alt=""`
   (WCAG 1.1.1), sem ícone quebrado nem texto repetido quando o cliente de e-mail a bloqueia.
4. **Sem script, sem CSS externo, sem fonte externa, sem pixel de rastreio.**
5. **Nenhum dado novo no e-mail.** O layout só recebe o que cada e-mail já levava + o nome e os contatos de Empresa.
6. **Configurações fora do ar não calam o e-mail:** a leitura de Empresa falha → sai sem os contatos no rodapé.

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
| Link de fora do site vindo de um chamador | descartado, e-mail sai sem ele; um teste prova |
| Renderização lança erro | não pode: o layout é puro e tolera campos vazios; falha de **envio** segue auditada como antes |
| Reenvio / clique duplo / webhook repetido | inalterado: idempotência continua na auditoria e na fila de entrega |
| Envio do código de acesso (fora da resposta) | chama o remetente **na mesma volta**, sem ler Empresa antes (teste: `sendAccessCodeEmail`/`sendAccountSecurityEmail` já chamaram o remetente quando a função devolve a promessa); rodapé sem contatos |
| Resposta perdida / provedor fora no código | inalterado: falha vira `false` e a tela continua neutra |

## 5. Impacto
- **Código:** `email-layout.ts` (novo, o layout), `email-brand.ts` (novo, lê os contatos de Empresa), `templates.ts`
  (`renderEmail` passa a usar o layout; mesma assinatura + `blocks`, `brand`), `notifications.service.ts` (cada `send*` monta o
  modelo em vez de HTML cru; construtores puros exportados: `orderEmail`, `accessCodeEmail`, `accountSecurityMail`,
  `afterSalesEmail`, `orderNoticeEmail`, `followUp`), `deliveries.service.ts` (marca para o atendimento), `quote-notice.ts`
  (`quoteNoticeEmail`), `public/email/infinity-mark.png` (novo; `scripts/dev/generate-email-mark.mjs` o gera).
- **Ferramentas de teste (só desenvolvimento/prévia):** `/dev/caixa-de-saida/<id>` (HTML do e-mail como o cliente vê, CSP sem
  script; 404 em produção ou sem `EMAIL_TRANSPORT=outbox`; id fora do formato `<epoch>-<8 hex>` = 404), `readOutboxMessage`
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
- **Lembrete de pagamento (PR #61):** o `paymentReminderEmail` mora em `notifications.service.ts`, arquivo que esta mudança
  reescreve em partes. Migrar assim que o #61 entrar na `main` (PR curto à parte) para não criar conflito de merge.
- **"Falar com o cliente" (PR #62)** acrescenta `staffConversationEmail` chamando `renderEmail(…, footer)`: o layout aceita o
  parâmetro `footer`; ele herda a identidade sem mudança.
- **Aviso de venda ao dono (item 2, é do Arquiteto — PR #64)** estende o `renderEmail` com `footer` e `extra` (HTML pronto,
  já escapado por quem chama). O layout aceita os dois: `extra` entra entre o conteúdo e o botão (HTML e texto) e é a ÚNICA porta
  que não confere o que passa (descarta HTML com script/iframe/formulário/estilo/`on…=`/`javascript:`). Conteúdo novo deve usar
  `blocks` — o bloco `items` já traz foto (só do próprio site, sem foto = quadro "sem foto"), opção, quantidade e valor, tudo
  escapado — em vez de montar HTML à mão.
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
- `src/modules/notifications/__tests__/email-brand-catalog.test.ts` — **cada e-mail** (os 6 de pedido, código, segurança,
  orçamento, pós-venda, devolução/reembolso, atendimento) usa o layout da marca e tem versão texto; o texto de cada um
  continua com as frases de antes.
- Banco: `tests/db/orders.test.ts` (contatos de Empresa no rodapé; configurações fora do ar → sai sem contatos) e as suítes que
  leem o código do e-mail logo após a emissão (`quote-admin-flow`, `r104`, `sec01*`, `quote-email-lookup`, `r88*`, `r99`,
  `customer-account`, `google-sign-in`, `r87-delta-review`) — todas passam com o envio do código na mesma volta.
- Evidência: `docs/evidence/emails-identidade/before.log` e `before-timing.log` (falham antes) e `after-unit.log`, `after-db.log`.

## 9. Capturas para o "sim" do dono
`coordenacao\capturas\emails\` — cada e-mail, computador e celular, claro e escuro, com `LEIA-ME.md`. O "sim" do dono é
exigido antes do merge (a mudança é visual).
