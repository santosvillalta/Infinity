# R-08 — LGPD: direitos do titular, guarda e exclusão (DESENHO, sem código)

> 18/10/2026 · Arquiteto 2 · pedido da coordenação: "só DESENHO da LGPD (R-08) — o que a lei pede para uma loja MEI, o que já
> existe no código, o que falta, impacto, rollback e quais telas/textos vão precisar do 'sim' do dono; nada de código ainda".
> **2ª versão (revisão do #89):** a 1ª afirmava coisas falsas sobre o código, por exemplo que o pedido "trancado" ficava fechado e
> que a conta nova não herdava nada. Cada afirmação desta versão foi conferida no código da main `99d3736`, com o arquivo citado.
> O que mudou está no §11.
> **Este documento não é parecer jurídico.** Os prazos e artigos foram conferidos em fontes públicas (§10) e precisam ser
> confirmados pelo **advogado** (privacidade) e pelo **contador** (guarda fiscal) antes de virar texto da loja.

## 0. Resumo para o dono (em linguagem simples)

- **A lei vale para a loja, mesmo sendo MEI.** Por ser **agente de pequeno porte**, a loja tem alívios: não precisa nomear um
  "encarregado" (DPO) e tem **prazo em dobro** para algumas respostas. Mas precisa:
  - publicar a **política de privacidade**;
  - ter um **canal** para o cliente pedir seus dados;
  - **responder** pedidos de acesso, correção e exclusão.
- **O que o site já faz:** mostra ao cliente com conta os dados, pedidos, endereços e conversas, e deixa corrigir nome e telefone.
- **O que ainda não tem:**
  - política publicada (a prontidão já bloqueia a abertura por isso);
  - "baixar meus dados" e "excluir minha conta";
  - troca de e-mail;
  - prazo de guarda para conversas, auditoria e orçamentos;
  - registro dos pedidos de privacidade.
- **Excluir não é apagar tudo.** Pedido e nota precisam ser guardados por uns 5 anos (fisco e defesa do consumidor). A proposta:
  - apagar o nome e os contatos do cadastro **na hora**;
  - **fechar todos os caminhos pelo e-mail antigo**: hoje quem tem o e-mail da compra ainda abre o pedido e vê os orçamentos (§4.2);
  - guardar o pedido só para a equipe até o prazo vencer.
- **Ordem proposta:**
  - **antes de abrir:** a política, o canal e um **procedimento manual** com dois comandos de terminal (exportar e anonimizar);
  - **depois de abrir:** os botões em "Minha conta" e a limpeza automática.
- **O §8 lista as decisões que são suas.** Cada uma traz a pergunta, o que muda com "sim" ou "não" e quem precisa confirmar
  (você, o contador ou o advogado). As telas e os textos novos vão para aprovação com capturas, como sempre.

## 1. O que a lei pede (loja MEI = agente de tratamento de pequeno porte)

| Tema | Base | O que significa aqui |
|---|---|---|
| Bases legais | LGPD art. 7º | A compra usa **execução de contrato** (V). A nota e a guarda fiscal usam **obrigação legal** (II). Segurança e antifraude usam **legítimo interesse** (IX). A defesa em reclamação usa **exercício regular de direitos** (VI). Hoje nada depende de **consentimento**: a loja não faz marketing e não usa cookie de terceiro. |
| Transparência | art. 6º VI, art. 9º | Política de privacidade com: quais dados, para quê, com quem compartilha, por quanto tempo, quais direitos e como pedir. |
| Direitos do titular | art. 18 I–IX | **Confirmação** de que há dados; **acesso**; **correção**; **anonimização, bloqueio ou eliminação** do desnecessário ou excessivo; **portabilidade**; **eliminação** do que foi tratado com consentimento; **informação** sobre com quem compartilha; **revogação** do consentimento. É gratuito (art. 18 §5º). |
| Prazos de resposta | art. 19 | Confirmação ou acesso **simplificado: imediatamente**. Declaração **completa: até 15 dias**. O pequeno porte tem **prazo em dobro** para atender o titular (Res. CD/ANPD nº 2/2022), a confirmar com o advogado. **Recomendação: trabalhar com 15 dias** e deixar o dobro como folga. |
| Canal e encarregado | art. 41; Res. CD/ANPD nº 2/2022 | Pequeno porte **não precisa nomear encarregado**, mas precisa de um **canal de comunicação** com o titular (e para a ANPD). Nomear alguém é boa prática e atenua sanção. |
| Guarda depois do fim | art. 15 e 16 | Ao fim do tratamento, eliminar. Pode **conservar** para obrigação legal (I) ou de forma **anonimizada** (IV). |
| Segurança | art. 46; Res. 2/2022 | Medidas proporcionais. A resolução sugere uma **política simplificada de segurança da informação**; a base já está em `SECURITY_BASELINE.md`. |
| Incidente | art. 48; Res. CD/ANPD nº 15/2024 | Comunicar ANPD e titulares em **3 dias úteis** quando houver risco ou dano relevante (em dobro para pequeno porte) e **registrar todo incidente por 5 anos**, mesmo os não comunicados. O passo a passo já está em `PLANO_DE_EMERGENCIA.md` §3.6; **falta o registro**. |
| Compartilhamento e exterior | art. 33 e 39 | Listar na política os **operadores**, quem decide por conta própria e a transferência para fora do Brasil (§2.4). |
| Registros de acesso | Marco Civil (Lei 12.965/2014) art. 15 | O artigo manda o provedor de aplicação **constituído como pessoa jurídica** guardar **IP + data/hora por 6 meses**. Um MEI é **empresário individual**: **pergunta para o advogado** se o artigo se aplica. **Se se aplicar, é uma lacuna nova**, porque o código **hoje não guarda IP de acesso de cliente** em lugar nenhum (§2.1, G-17). |
| Guarda fiscal | CTN art. 173 e 195 | Documentos da venda até o tributo prescrever: **5 anos contados do 1º dia do ano seguinte** ao da venda (contador confirma, D-3). |
| Consumidor | CDC art. 26, 27 e 49 | Reclamação por vício: 30/90 dias. Reparação por fato do produto: **5 anos**. Arrependimento: **7 dias**. Por isso o pedido fica guardado como defesa. |

**Não se aplica hoje:** dados sensíveis (art. 11; CPF não é sensível), dados de criança (art. 14), decisão automatizada sobre a
pessoa (art. 20) e marketing. O pequeno porte **perde os alívios** se fizer tratamento de **alto risco** (Res. 2/2022). Ponto para o
advogado: confirmar que a loja não se enquadra.

## 2. O que já existe no código (conferido na main `99d3736`)

### 2.1 Onde estão os dados pessoais

| Dado | Onde | Observação (conferida) |
|---|---|---|
| Cadastro: nome, e-mail (único), telefone, CPF/CNPJ, razão social, hash da senha | `customers` (`model Customer`) | `deletedAt` existe, e **login e cadastro o respeitam** (`customer-auth.service.ts`): o e-mail de um registro com `deletedAt` fica preso, e um cadastro novo com ele recebe a resposta neutra. **Nada grava** `deletedAt`. **Mas** o checkout sem sessão e o pedido de orçamento **ligam ao registro existente pelo e-mail sem olhar `deletedAt`** (`checkout.service.ts`, `upsertCustomer`). |
| Comprador sem conta | `customers` com `isGuest = true` | Mesma tabela; vive para sempre. |
| Endereços salvos | `addresses` (cascata com o cliente) | O cliente **remove** em Minha conta → Meus dados. |
| Pedido | `orders.customerSnapshot` (nome, **e-mail**, telefone, documento), `orders.shippingAddress`, `notesCustomer` e **`notesInternal`** (nota da equipe; auditoria `order.note.updated`) | `orders.customer` é **Restrict**. **O e-mail da foto do pedido é a chave de acesso de quem comprou sem conta** (§4.2) e o destino dos e-mails do pedido. Nenhum trigger impede atualizar `customer_snapshot`/`shipping_address` (só há trigger em `status`). |
| Pagamento | `payments.cardBrand`, `payments.cardLast4` | Só bandeira e últimos 4 dígitos (nunca o cartão). |
| Documentos do pedido (nota fiscal em PDF etc.) | `order_documents.storageKey` (arquivo privado) | Arquivo com dado do comprador. |
| Envio e rastreio | `shipments.trackingCode`; `return_shipments.trackingCode` e **`labelStorageKey`** (arquivo da etiqueta reversa, **com endereço**) | O arquivo da etiqueta também vai no backup. |
| Pós-venda | `after_sales_requests.reason`, **`details`** (texto livre do cliente) e **`internalNote`** (da equipe); fotos em `after_sales_attachments` | Sem prazo de guarda. |
| Orçamento | `quotes`: nome, e-mail, telefone, documento, **empresa**, CEP, **mensagem** e **`adminNotes`**; itens; **fotos do local** (`quote_attachments`) | O orçamento **vence** (`expire-quotes` só muda o status), mas não é apagado. |
| Consulta de orçamento | `quote_viewer_sessions` (e-mail) | Sessão de 24 h (`config/customer-account.ts`). |
| Atendimento | `support_messages.body` (texto livre) e anexos | **`support_messages` é imutável por trigger** (`BEFORE UPDATE OR DELETE … RAISE EXCEPTION`, migration `20261001120000_support`). A própria migration diz que a anonimização futura "deve ser uma operação própria e explícita". |
| Carrinho | `carts.shippingZip` (CEP) | — |
| Sessões, códigos e tentativas | `customer_sessions` (hash), `customer_access_codes` (e-mail) | Os **erros** de código são expurgados em 2 dias (`purge-access-code-failures`). |
| Avisos por e-mail | `notification_deliveries` | Só o código do erro, nunca o destinatário nem o conteúdo. |
| Auditoria | `audit_logs` | **O e-mail completo do cliente** fica em `after.to` de **7 ações**, que continuam sendo gravadas: `email.sent.order_placed`, `…payment_approved`, `…order_shipped`, `…order_delivered`, `…order_cancelled`, `…order_refunded` (`notifications.service.ts`, `sendOrderEmail`) e `email.sent.payment_reminder`. `auth.login.failed` guarda o e-mail digitado no **login do painel** (funcionários), não de cliente. **Nenhuma ação de cliente grava IP.** O IP só aparece no login do painel e em `quote.request.rate_limited` (que guarda o IP e um hash do e-mail). **Sem expurgo e sem trava de só-acréscimo.** É **prova** de dinheiro (estornos, R-38) e da prova do backup (R-04): não pode ser apagada em bloco. |
| Analytics | `analytics_events` (cookie primário `infinity_sid`; termo de busca **saneado** em `meta.q`) | Sem IP e sem User-Agent bruto. Respeita **Sec-GPC/DNT** na coleta do navegador e é **expurgado em 13 meses**. **Não é anônimo:** `order_id` aponta para o pedido. **`purchase_completed` é gravado pelo servidor sem olhar GPC/DNT** (`recordPurchase`; a sessão só vem junto se a compra teve rastreio). |
| Consentimento | `consents` | **Tabela criada e nunca usada.** Não é bug: nada depende de consentimento hoje. |
| Funcionários | `users` (nome, e-mail), sessões e IP do login do painel | Fora do escopo do cliente, mas entra na política. |
| Backups | `pg_dump` + **arquivos privados** (pasta `private`: anexos, documentos, etiquetas), criptografados fora do servidor (R-04) | Retenção **não garantida** (G-18): os 14/8/12 do app são só padrão (`BACKUP_KEEP_*` aceita 0–1000); no S3 manda o ciclo de vida do bucket; o `backup.sh` local usa `RETENTION_DAYS` (padrão 14). |

### 2.2 Direitos que já funcionam (cliente com conta)

- **Acesso, na tela:** Minha conta mostra dados pessoais, endereços, pedidos (com documentos), conversas e segurança. **Não existe
  arquivo para baixar** (portabilidade).
- **Correção:** nome e telefone em Meus dados (`updateCustomerProfile`, auditado). Endereço: só remover. **E-mail não muda.**
  CPF/CNPJ não muda em Meus dados, **mas o checkout com a conta logada reescreve nome, telefone e documento do cadastro** com o que
  foi digitado, **sem auditoria de campo** (`upsertCustomer`). A foto do pedido não muda, e isso está certo.
- **Comprador sem conta:** vê o pedido pelo número + código enviado ao e-mail da compra (R-87). Não tem outra tela.
- **Função sem uso:** `findCustomerOrder`/`getTracking` (`orders.service.ts`) abriria pedido só com número + e-mail, sem código. Hoje
  ninguém chama. **Não reaproveitar.**

### 2.3 O que já ajuda

- A coleta é mínima (`LAUNCH_READINESS.md` §Privacidade).
- A prontidão **bloqueia** a abertura sem política de privacidade (`LEGAL_POLICIES`, hoje `[CONFIGURAR_POLITICA_PRIVACIDADE]`) e
  sem os dados da empresa (`LEGAL_COMPANY`).
- O checkout e o pedido de orçamento **mostram o link** da política.
- A conta nova **não herda telefone nem CPF** de quem comprou sem conta (R-104). **Herda os orçamentos e a conversa do
  orçamento** do mesmo e-mail (§4.2, A-2), então o R-104 **não é garantia** para orçamentos.
- O pedido de visitante só abre com o código no e-mail (R-71/R-87).
- **Nenhum script nem cookie de terceiro** na loja. `analytics.ga4_id` existe só no seed e não é usado.

### 2.4 Com quem os dados saem (para a política)

| Quem | O que recebe (conferido no código) | Papel provável (advogado confirma) | Fora do Brasil? |
|---|---|---|---|
| Mercado Pago | dados do pagamento e do comprador | controlador próprio no pagamento | a confirmar na política dele |
| Melhor Envio | **só CEP de origem e destino e o pacote** (cotação; `melhorenvio-provider.ts`). O sistema **não compra etiqueta**: a expedição é registrada à mão, com transportadora e código (`melhorenvio-logistics.ts`). Se o dono comprar a etiqueta no site da transportadora, é ele quem digita nome e endereço, fora do sistema (entra na política) | operador (cotação) | não |
| Resend (e-mail) | e-mail e conteúdo do aviso | operador | **sim** (EUA) |
| Hospedagem e armazenamento (S3 ou Google Drive do backup) | tudo, criptografado no backup | operador | depende do provedor escolhido |
| Google (login com Google, se ligado) | o Google **envia** e confirma nome e e-mail (e pode ter outros dados do perfil, como foto e idioma, que a loja **não usa nem guarda**) | controlador próprio | sim |
| ViaCEP | o **CEP** e, na busca por endereço, **UF, cidade e logradouro** digitados | — | não |
| Provedor de IA — **na main só existe o adaptador da Anthropic** (`src/modules/ai/provider.ts`; a troca para Gemini está nos PRs da IA, abertos) | **Nenhum dado de cliente.** O contexto dos insights (`context-builder.ts`) leva: o insight (tipo, título e descrição); o produto (nome, SKU, situação, estoque, ofertas e preços, mudanças de preço em 120 dias, promoções, a *natureza* dos fatos dos últimos 90 dias, sem autor nem texto livre) e números de venda; **custo, lucro e margem só se quem pediu tiver permissão de finanças e custos**; comparação site × Mercado Livre; o funil do site (contagem de sessões); e, no insight de busca, o termo **saneado** com números agregados e os produtos clicados | operador | **sim** (EUA) |

## 3. O que falta (lacunas)

| # | Lacuna | Gravidade para abrir | Proposta |
|---|---|---|---|
| G-1 | **Política de privacidade** não publicada | **bloqueia** (já na prontidão) | Texto do dono **com o advogado**, a partir do §7. |
| G-2 | **Canal do titular** não definido | alta | E-mail de privacidade (pode ser o `store.email`) na política e no rodapé; assunto "Privacidade e meus dados" no atendimento. |
| G-3 | **Sem procedimento** para responder pedidos | alta (a Fase 2 exige "procedimento manual escrito") | §5 + dois comandos (PR-L1 e PR-L2). |
| G-4 | **Portabilidade:** sem arquivo para baixar | média | `ops:privacy-export` (Fase 2) → botão (Fase 3), **nunca mais generoso que a visão da conta** (§5). |
| G-5 | **Correção** de e-mail impossível; documento reescrito pelo checkout sem auditoria | média | Fase 2: pela equipe, com auditoria. Fase 3: troca de e-mail com código **nos dois e-mails**; auditar a troca de documento no checkout. |
| G-6 | **Exclusão/anonimização** inexistente | **alta** | §4. |
| G-7 | **Guarda sem prazo:** conversas e anexos, orçamentos e fotos, pós-venda, compradores sem conta, carrinhos, códigos, auditoria | média | §4.7 + job com teto por rodada (Fase 3). |
| G-8 | **Backup ressuscita** o que foi anonimizado (banco **e arquivos**) | **alta** (quando existir a exclusão) | Lápide (§4.5). |
| G-9 | **IA** pode passar a receber dado de cliente sem ninguém notar | baixa | Invariante na skill do revisor + teste: o contexto nunca leva dado de cliente e o termo de busca só entra saneado. **Não mexer nos PRs da IA (#15, #17, #19, #23).** |
| G-10 | **Cookies:** só essenciais e analytics próprio com opt-out | baixa | Informar na política. Banner só quando houver cookie de terceiro (D-7). |
| G-11 | **Registro de incidentes** (5 anos) inexistente | média | Modelo em `PLANO_DE_EMERGENCIA.md`, guardado **fora do repositório**. |
| G-12 | **Registro dos pedidos do titular** inexistente | média | Fase 2: planilha do dono **fora do repositório**. Fase 3: `privacy_requests` no painel. |
| G-13 | Ver dado de cliente no painel não é auditado | baixa | Auditar só exportação e anonimização. |
| **G-14** | **O pedido continua abrindo pelo e-mail da compra** depois de uma exclusão (A-1). Também ficam abertos o pós-venda, a conversa e a etiqueta reversa, e os e-mails do pedido seguem para lá | **alta** (é a base do PR-L2) | §4.2. |
| **G-15** | **A conta nova herda orçamentos e a conversa do orçamento** pelo e-mail (A-2) | **alta** | §4.2. |
| **G-16** | **O e-mail completo continua nascendo na auditoria** (7 ações `email.sent.*`) | média | Gravar **só o e-mail mascarado** em `after.to` daqui para a frente (pode ser um PR pequeno antes do L2) e trocar o antigo pelo anonimizado na exclusão. |
| **G-17** | **Nenhum IP de acesso de cliente é guardado** | depende do advogado | Se o Marco Civil art. 15 se aplicar ao MEI (D-12), guardar IP + data/hora do login de cliente por 6 meses, sob sigilo. Se não se aplicar, nada a fazer. |
| **G-18** | **Retenção do backup não garantida** (pode passar de 12 meses) | média | A política só promete prazo se houver **teto travado** (prontidão bloqueia acima de N meses no app; no S3, declaração do ciclo de vida) — D-11. |
| **G-19** | **Excluir a conta zera o limite de cupom por cliente** (`maxUsesPerCustomer` conta por `customerId`) e pode apagar rastro antes de um chargeback | média | Marca pseudônima (hash do e-mail) que sobrevive à exclusão, só para cupom e fraude; trava por pagamento de cartão recente (D-10). |
| **G-20** | **E-mail anonimizado previsível** (`removido-<id>@…`): sem `CHECK` no banco, e o `emailSchema` aceita `.invalid`. Quem souber o id ocupa o endereço por checkout sem conta, e a anonimização falha | média | Token aleatório no lugar do id; recusar o domínio `anonimizado.invalid` em **toda** entrada de e-mail. |

## 4. Desenho da exclusão (o ponto mais delicado)

### 4.1 Regra

"Excluir minha conta" =
- **anonimizar o cadastro na hora**;
- **fechar todos os caminhos de acesso pelo e-mail antigo** (§4.2);
- **trancar o que a lei manda guardar**, só para a equipe;
- **anonimizar o resto quando o prazo vencer**.

Nada de dinheiro some: pedido, pagamento, estorno, devolução e auditoria **ficam** (obrigação legal e exercício regular de
direitos). A exclusão é feita **com nome do operador** (como o `ops:unlock-codes`) e o **pedido de origem** registrado, nunca como
`system` anônimo.

### 4.2 Fechar os acessos pelo e-mail antigo (A-1, A-2 — conferido)

| Caminho hoje | Onde | O que o PR-L2 faz |
|---|---|---|
| "Meus pedidos" sem conta: número + código mandado ao **e-mail da foto do pedido** | `customer-auth.service.ts` (`requestOrderLookupCode` compara `customerSnapshot.email`) | Trocar o **e-mail da foto** pelo anonimizado (nome, documento e endereço ficam para o fisco; o e-mail não é exigido pela nota). Recusar pedir e validar código de pedido marcado com lápide. |
| Cookie de permissão do pedido (`infinity_orders`, **90 dias**) | `config/customer-account.ts`, `order-access.ts` (`canAccessOrder`) | `canAccessOrder` recusa pedido com lápide, o que anula os cookies já emitidos. O mesmo vale para quem usa essa permissão: página do pedido, pós-venda, devolução e etiqueta, conversa, pagamento. |
| E-mails do pedido (estorno, cancelamento, devolução) vão para o e-mail da foto | `notifications.service.ts` | Com o e-mail anonimizado não saem mais; o envio para o domínio anonimizado é **pulado e registrado como pulado** (não como falha: hoje um envio que falha grava `email.failed` e vira ruído nos alertas). **D-9 (decidida):** o e-mail real só fica **até o estorno terminar** (a exclusão espera) e depois **não** é guardado para avisar estorno — com o Checkout Pro o site já não manda e-mail de estorno (o aviso é do dono, pelo Atendimento), então a exclusão só corta o canal manual; por isso o estorno tem de estar **concluído e o cliente avisado antes** de excluir (pré-condição abaixo). |
| Lista de orçamentos pelo e-mail da sessão ou da conta, **inclusive os que viraram pedido** | `quotes.service.ts` (`listCustomerQuotes`) | Anonimizar o e-mail de **todos** os orçamentos do titular, ou tirá-los da listagem. |
| Sessão de consulta de orçamento (24 h) | `quote_viewer_sessions` | Apagar as do e-mail. |
| Conversa do orçamento muda de dono pelo e-mail **atual**, com o histórico antigo | `support.service.ts` (`relinked`), `staff-target.ts` (`staffTargetForEntity`) | Respeitar a lápide: não religar o caso nem criar visitante. |
| Checkout sem sessão e pedido de orçamento ligam ao registro pelo e-mail sem olhar `deletedAt` | `checkout.service.ts` (`upsertCustomer`) | Com o e-mail anonimizado, o e-mail real fica livre e cria um registro novo. Conferir que nada mais procura pelo e-mail antigo. |

### 4.3 Pré-condições (do lado seguro; com o estado que existe no código)

A exclusão é **recusada**, com o motivo e sem apagar nada, e o pedido fica registrado para ser refeito, quando houver:

- pagamento em criação ou com resultado **desconhecido** (`payments.creation_status`, `checkout_sessions.state`), estorno em
  andamento ou desconhecido (`payment_refunds.status`) ou exceção de pagamento aberta (`payment_exceptions.status`);
- **Checkout Pro (o único caminho de pagamento hoje; M-1 da revisão do #89):** cobrança **retida** (`checkout_charge_observations`:
  `held_identity/account/environment/currency/amount/method/conflict`), **disputa aberta** (qualquer `disputeKind`: `in_mediation` ou
  `charged_back`), criação de cobrança **não confirmada** e **estorno feito no painel do Mercado Pago ainda não concluído** (com
  `provider_panel` o `payment_refunds` do site fica vazio, então a ausência de linha **não** quer dizer "tudo certo"). Nenhum deles
  pode ser tratado como "sem problema" por falta de linha: na dúvida, recusa (lado seguro);
- **estorno concluído e cliente avisado (D-9 e M-3):** antes de excluir, o estorno do pedido tem de estar **concluído** e o cliente
  **avisado pelo dono** (Atendimento), porque o site não manda e-mail de estorno no Checkout Pro. Guardar o e-mail para um aviso futuro
  fica como decisão **futura**, só se o site voltar a estornar sozinho;
- pós-venda, devolução ou atendimento **abertos** (`after_sales_requests.status`, `return_cases.status`, `support_cases.status`);
- pedido pago e **não entregue**, ou entregue há menos de **7 dias** (arrependimento; `config/after-sales.ts`). **"Prazo de
  troca" não existe no código**: só se usar como trava depois de definido (D-13);
- ~~pagamento com cartão nos últimos N dias~~ — **não entra** (D-10 decidida em 19/10/2026: o dono escolheu **não bloquear** a exclusão por
  compra recente; aceita o risco de quem apaga a conta antes de contestar e reusa o cupom de primeira compra. A marca pseudônima do
  cupom, G-19, fica para o PR-L2 decidir com o revisor, com HMAC e prazo).

**Pedido aguardando pagamento:** `awaiting_payment` **nunca é cancelado sozinho** (expira a reserva de estoque, não o pedido).
Se ele bloqueasse, a exclusão ficaria bloqueada **para sempre**. Proposta: pedido aguardando pagamento **sem sessão de pagamento
ativa** e já fora da **validade da cobrança** **não bloqueia** e fica trancado como os outros. Com cobrança em andamento, bloqueia
(D-13).
**Validade da cobrança (M-2 da revisão do #89):** no Checkout Pro o Pix gerado vale **o prazo da reserva + 30 minutos**
(`pixExpirationMinutes = reservationTtlMinutes + 30` em `config/checkout-pro.ts`; R-40), e o efeito do prazo vencido no Mercado Pago
ainda é "não provado" (K2). "Fora do prazo da reserva" **não basta**: quem exclui nessa janela e **depois paga** gera dinheiro recebido
por uma pessoa "removida", sem e-mail possível (o dinheiro não some: o R-37 realoca o estoque ou abre a exceção
`paid_without_stock`/`paid_on_cancelled_order`, visível no painel, mas ninguém consegue explicar o pagamento ao cliente). O critério é
**sem sessão de pagamento ativa e já passada a validade da cobrança (reserva + 30 min), mais uma folga** — ou, mais simples, bloquear
enquanto o pedido estiver `awaiting_payment` (o dono cancela primeiro). A execução (depois da carência) reconfere.

**Na execução** (depois da carência), todas as pré-condições são **conferidas de novo, sob trava por cliente**. Se algo mudou
(compra nova, pós-venda aberto), recusa sem apagar nada.

**Identidade:** só o próprio titular.
- **Na conta:** pede **código no e-mail** (o dos fluxos R-88) e depois a confirmação escrita.
- **Pelo canal (Fase 2):** a equipe manda o código para o **e-mail cadastrado**.
- **Nunca** se pede foto de documento por e-mail.
- **No site, o pedido de exclusão tem a mesma resposta neutra do R-88** (não revela se o e-mail tem conta ou compra).

### 4.4 O que acontece com cada dado

| Dado | Na exclusão | Depois |
|---|---|---|
| `customers`: nome, telefone, documento, razão social, senha, cadastro pendente | nome → "Cliente removido"; o resto → nulo; `deletedAt` = agora | — |
| `customers.email` | trocado por `removido-<token aleatório>@anonimizado.invalid`; o domínio é recusado em toda entrada (G-20). **Libera o e-mail real**: a conta nova não vê nada do antigo (§4.2) | — |
| `addresses`, `carts`, `customer_sessions`, `customer_access_codes` e `quote_viewer_sessions` do e-mail | apagados | — |
| `orders.customerSnapshot.email` | trocado pelo e-mail anonimizado (§4.2) | — |
| `orders`: nome, documento, endereço da foto; `notesInternal`; documentos; pagamentos; estornos; devoluções; etiquetas | **ficam**, com lápide (sem acesso pelo site), só para a equipe | anonimizados quando vencer a guarda fiscal (D-3); arquivos apagados |
| `quotes` (todos, inclusive os que viraram pedido), mensagem, empresa, fotos, `adminNotes` | e-mail anonimizado; os sem pedido têm nome, telefone, documento, empresa e mensagem anonimizados e as fotos apagadas | os com pedido seguem o pedido |
| Pós-venda (`details`, `internalNote`, fotos) e atendimento **encerrados** | texto livre do cliente → "[removido a pedido do titular]"; anexos apagados (com nova tentativa se o armazenamento falhar). **`support_messages` exige migration** com exceção **estreita** no trigger: só `body`, só para o marcador e só com uma flag de sessão. O rollback é ensaiado | — |
| `audit_logs` | **ficam**. Nas 7 ações `email.sent.*` com `after.to`, o e-mail é trocado pelo anonimizado. **Nunca** se reescreve o que o código lê como prova: `refund.*` (R-38), `order.placed`, `email.sent.quote_notice` (estado do aviso do orçamento), `quote.requested`. A lista exata é conferida no PR-L2 | IP do login do painel: D-5 |
| `analytics_events` | apagados os do pedido? **D-14** (o `order_id` identifica) | expurgo de 13 meses (já existe) |
| `consents` | ficam (prova do que foi aceito) | junto com o cadastro |
| Cupom | marca pseudônima (hash) do e-mail mantida só para limite de cupom e fraude (G-19, D-10) | some com a guarda |
| Nova linha | auditoria `customer.anonymized` **sem dado pessoal** (id, data, operador, canal, pedido de origem) + lápide | — |

Tudo numa **transação** só (o armazenamento fica fora dela, com nova tentativa). **Idempotente**: anonimizar de novo um cliente já
anonimizado responde "já feito" e não cria outra linha.

### 4.5 Lápide e backup (A-3 — conferido)

- **Dois caminhos de restauração:** `pnpm ops:backup-restore` (pacote fora do servidor, restaura num **banco novo** conferido por
  contagem de linhas, R-04) e `scripts/ops/restore.sh` (dump local, que recomenda banco novo e só depois apontar o app).
  **Nenhum dos dois liga o app:** a troca é manual.
- **O backup leva os arquivos** da pasta `private` (`backup.service.ts`): anexos, documentos e etiquetas apagados **voltam**.
- **De onde vem a lista de lápides:** de uma tabela `privacy_tombstones` (id do cliente, data, lista de arquivos apagados, **sem
  dado pessoal**). Ela é gravada no banco e também exportada a cada exclusão para um arquivo **fora do servidor**, junto do backup
  mais novo. Um backup velho não tem as lápides mais novas: por isso vale a lista de fora.
- **Quando aplicar:** **depois** da conferência de contagens e **antes** de apontar o app, nos **dois** restores, cobrindo banco
  **e** arquivos.
- **Trava:** a prontidão **bloqueia** enquanto houver lápide da lista de fora não aplicada no banco atual.
- **Política:** só promete "os backups expiram em até N meses" se o teto estiver travado (G-18, D-11).

### 4.6 Carência (D-4)

Proposta: o pedido fica **pendente por 7 dias**. Durante a carência:
- o titular ainda compra, abre pós-venda ou contesta. Por isso, na execução, tudo é conferido de novo (§4.3);
- **com conta:** o e-mail diz "pedido de exclusão recebido; para cancelar, entre na conta";
- **sem conta:** não há conta. O cancelamento é por um **link com código** no próprio e-mail (D-4).

### 4.7 Guarda automática (Fase 3; D-3, D-5, D-6)

| O quê | Proposta de prazo |
|---|---|
| Pedido, pagamento, estorno, devolução, nota, etiqueta | fim do 5º ano seguinte ao da venda → anonimizar a foto do cliente e o endereço; apagar arquivos |
| Comprador sem conta **sem** pedido pago | 6 meses → anonimizar |
| Orçamento sem pedido (com fotos) | 12 meses depois de vencer → anonimizar e apagar fotos |
| Conversa e pós-venda sem pedido | 2 anos depois de encerrados → anonimizar texto e apagar anexos (com a migration do §4.4) |
| IP do login do painel | 6 meses + 30 dias → limpar |
| Analytics | 13 meses (já existe) |

O job tem **teto por rodada** e trava (como os outros em `src/jobs/runner.ts`) e **nunca** toca pedido com pagamento ou estorno
desconhecido.

## 5. Procedimento manual (Fase 2, antes dos botões)

1. Pedido chega pelo canal. **Anotar no registro** (G-12): data, tipo e prazo (data + 15 dias). No site, a resposta é neutra.
2. **Confirmar identidade**: responder só para o **e-mail cadastrado**; se veio de outro e-mail, mandar código para o cadastrado.
3. **Confirmação/acesso simplificado:** responder **na hora** que há dados e quais tipos.
4. **Acesso completo/portabilidade:** o técnico roda `pnpm ops:privacy-export --email "<e-mail>" --operador "<nome>"` (PR-L1).
   O arquivo **nunca é mais generoso que a visão da conta**:
   - pelo R-87, quem comprou sem conta pode **não** ser o dono do e-mail;
   - dos pedidos sem conta vai só o que a página do pedido já mostra a quem tem o código;
   - não vão as mensagens de outra pessoa (orçamento que mudou de e-mail);
   - as **notas internas** (`notesInternal`, `internalNote`, `adminNotes`) só entram se o dono decidir (D-15).
   O dono envia o arquivo **só para o e-mail cadastrado**.
5. **Correção** (e-mail, documento): pela equipe, com auditoria. A foto do pedido não muda.
6. **Exclusão:** `pnpm ops:privacy-anonymize --email "<e-mail>" --operador "<nome>"` (PR-L2), no terminal, com uma **palavra
   própria** da ação (como o `ops:fiscal-declare`). O comando recusa pelas pré-condições do §4.3 e mostra o que fica guardado e por
   quê.
7. Responder dentro do prazo com o que foi feito, o que ficou guardado e até quando. **Anotar a resposta.**

## 6. Plano de PRs (cada um com teste antes, análise de impacto, rollback e revisão independente)

| PR | O quê | Toca | Tela? |
|---|---|---|---|
| **PR-L0** | **Parte 1 (§12):** política de privacidade (texto pronto para o dono publicar) + canal "Privacidade" na página + aviso discreto de estatística com "Recusar". O modelo do registro de incidentes (G-11) fica para o próximo | `analytics` (opt-out), loja (faixa e página), `updatePolicy`, docs | **sim** |
| **PR-L0b** | Só o e-mail **mascarado** em `after.to` de `email.sent.*` daqui para a frente (G-16) | `notifications.service.ts` (sem mudar o que é lido como prova) | não |
| **PR-L1** | `ops:privacy-export` (só leitura), com operador | `src/modules/privacy/` novo, script | não |
| **PR-L2** (desenho e entrega: §14) | `ops:privacy-anonymize`; lápide (banco, arquivos e lista de fora); fechar os acessos do §4.2; pré-condições do §4.3; token aleatório e domínio recusado; marca do cupom; reaplicação nos **dois** restores; trava na prontidão | `customers`, `orders` (foto do e-mail), `order-access`, `customer-auth`, `quotes`, `support` (`staffTargetForEntity`), `notifications`, `coupons`, backup/restore, **migrations**: `privacy_tombstones` e a exceção estreita no trigger de `support_messages` | não |
| **PR-L3** | Minha conta: "Seus dados e privacidade" (baixar dados, excluir com carência, trocar e-mail) | storefront, e-mails novos | **sim** |
| **PR-L4** (desenho e entrega: [`R-08_L4_GUARDA_E_REGISTRO.md`](R-08_L4_GUARDA_E_REGISTRO.md)) | Job de guarda (§4.7) + `privacy_requests` no painel + teto de retenção do backup (G-18); junto, o PR-L0b (G-16) e o IP do login de cliente desligado por padrão (D-12) | jobs, painel, prontidão, migration | **sim** |

PR-L2 e PR-L4 mexem com **pedido, dinheiro e acesso**: passam por `infinity-reviewer`, `infinity-financial-review` e
`infinity-security-review`, com ensaio do rollback das migrations num `_test`.

## 7. Roteiro da política de privacidade (o texto final é do dono com o advogado)

Quem é a loja (razão social, CNPJ, contato) · quais dados e de onde vêm (§2.1) · para que serve cada um e a base legal (§1) · com
quem compartilha e se sai do Brasil (§2.4, **com a IA e o que vai para ela**) · cookies (sessão, carrinho, analytics próprio com
opt-out por GPC/DNT) · por quanto tempo guarda (§4.7; o prazo do backup **só** se travado, G-18) · direitos e **como pedir**
(canal, prazo de 15 dias, gratuito) · segurança (em linhas gerais) · incidentes (como avisa) · mudanças na política (versão e
data). **Não prometer o que o sistema não faz** (lição R-90/R-101): enquanto não houver o botão, a política diz "peça pelo canal".

## 8. Decisões do dono (tomadas em 19/10/2026)

O dono respondeu: **"D-2, D-4, D-5, D-8, D-11, D-13, D-14: sim"** e **"LGPD: tudo como recomendado"**. A tabela abaixo é o resultado
(a pergunta original está na coluna da esquerda). Onde a recomendação do desenho era "perguntar ao advogado" (D-12, D-15), o dono
decidiu **sim**; onde ela era "sim, 120 dias" (D-10), o dono decidiu **não bloquear**. Os textos e prazos têm a leitura do advogado
(privacidade) e do contador (guarda fiscal) **recomendada antes de a política ser publicada** (o guia de publicação diz o mesmo): **a decisão
está tomada, a leitura é uma etapa de qualidade, não uma pergunta aberta**.

| # | A pergunta | Decisão |
|---|---|---|
| **D-1** | Quem escreve a política de privacidade? | **Nós escrevemos** (LGPD art. 9º + o que o código faz de verdade); o dono **aprova vendo a página**. Texto pronto em [`docs/07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](../07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md) |
| **D-2** | Por onde o cliente pede os dados? | **E-mail da loja + assunto "Privacidade"**: um lugar só. Aparece na página de privacidade, com o e-mail de Empresa |
| **D-3** | Quanto tempo guardar pedido e nota? | **Até o fim do 5º ano depois da venda** (venda em 2026 → até 31/12/2031) |
| **D-4** | A exclusão espera 7 dias? | **Sim**: 7 dias de carência, com link para cancelar (também para quem comprou sem conta) |
| **D-5** | Quanto tempo guardar o IP do login **do painel**? | **6 meses + 30 dias**, depois apaga |
| **D-6** | Quanto tempo guardar conversas, orçamentos e compradores sem conta? | **Conversas: 2 anos** depois de encerradas · **orçamento que não fechou: 12 meses** depois de vencer · **comprador sem conta e sem pedido pago: 6 meses** |
| **D-7** | Banner de cookies? | **Sem pop-up que bloqueia.** Aviso **discreto** na 1ª visita, com **"Recusar estatística"** (e "Entendi"); escolha lembrada por 1 ano e mudável na página de privacidade. Feito no PR-L0 (§12) |
| **D-8** | Quem atende os pedidos de privacidade? | **O dono**, com o **nome na política** |
| **D-9** | Depois de excluir, um estorno avisa a pessoa? | **O e-mail real é guardado só até o estorno terminar:** a exclusão **espera** o estorno concluir e o aviso do dono (§4.3); depois da exclusão nada é guardado. Com o Checkout Pro o site não manda e-mail de estorno (M-3), então o aviso é do dono, pelo Atendimento |
| **D-10** | Compra recente com cartão impede excluir? | **Não bloquear.** O dono aceita o risco (cupom de primeira compra reusado; conta apagada antes de contestar). Marca pseudônima do cupom: decidir no PR-L2 |
| **D-11** | Prazo máximo dos backups? | **No máximo 12 meses** (teto travado: a prontidão bloqueia acima disso) e dito na política (G-18, PR-L4) |
| **D-12** | Guardar IP de acesso de cliente (Marco Civil)? | **Sim**: IP + hora do login de cliente por **6 meses, sob sigilo**. **O código vem em PR posterior** (G-17). **A política já declara** — honestamente, no futuro: "hoje não guardamos o IP de quando você entra na sua conta; quando passarmos a guardar (6 meses, sob sigilo, Marco Civil art. 15), avisaremos aqui antes de começar". O parágrafo definitivo ("guardamos o IP e a hora… por 6 meses") está na seção "Para acrescentar depois" do texto pronto e só entra quando esse código entrar, para a página nunca dizer o que o sistema ainda não faz |
| **D-13** | O que impede apagar a conta enquanto há pedido? | **Pedido pago não entregue, ou entregue há menos de 7 dias.** Pedido aguardando pagamento sem cobrança em andamento **não** impede (com a validade da cobrança, M-2). Sem "prazo de troca" |
| **D-14** | Os registros de analytics ligados ao pedido são apagados na exclusão? | **Sim** (perde-se esse pedaço da estatística de vendas) |
| **D-15** | O arquivo "seus dados" inclui as notas internas da equipe? | **Sim.** A equipe passa a escrever as notas sabendo que o titular pode lê-las |

**Telas e textos que vão precisar de captura e "sim":** página de privacidade e rodapé (PR-L0); "Seus dados e privacidade" em Minha
conta, confirmação de exclusão, aviso de carência e troca de e-mail (PR-L3); e-mails "pedido de exclusão recebido" (com o link
para cancelar), "exclusão concluída", "seus dados" e "e-mail trocado" (PR-L3); registro de pedidos no painel (PR-L4).

## 9. Impacto, falhas e rollback

**Impacto deste PR:** só documentação (este arquivo e um apontador na linha do R-08). Nenhum código, migration ou tela muda.

**Cenários de falha que os PRs seguintes precisam testar:**
- **Identidade e uso indevido:**
  - outra pessoa pede a exclusão ou a exportação usando o e-mail de alguém, pelo checkout sem conta (R-87): identidade só pelo
    e-mail cadastrado + código, e a exportação não passa do que a conta vê;
  - pedido de exclusão no site revelando se o e-mail tem conta: resposta neutra (R-88);
  - operador anônimo: o comando exige `--operador`;
  - fraudador apaga a conta antes do chargeback (D-10) e reusa o cupom de primeira compra (marca pseudônima).
- **Concorrência:**
  - clique duplo ou duas abas: idempotente, com trava por cliente;
  - compra nova ou pós-venda aberto durante a carência: tudo é conferido de novo na execução.
- **Dinheiro e queda:**
  - exclusão com estorno desconhecido ou pedido aberto: recusa, nada é apagado;
  - queda no meio: uma transação só; o armazenamento tem nova tentativa.
- **Acesso que continua aberto:**
  - cookie de pedido de 90 dias já emitido: `canAccessOrder` recusa pela lápide;
  - e-mail reutilizado: a conta nova não vê pedidos, orçamentos nem conversas antigos (§4.2).
- **Backup e restauração:** restaurar um backup antigo, pelos dois caminhos e com os arquivos: lápide da lista de fora, e a
  prontidão bloqueia.
- **Dados que vão para fora:**
  - endereço anonimizado previsível ocupado por terceiro: token aleatório e domínio recusado;
  - IA recebendo dado de cliente (G-9).

**Rollback:** deste PR, reverter o commit. Dos próximos: reverter o código e rodar o script de rollback das migrations (ensaiado).
A anonimização é **irreversível por natureza**, e é isso que a lei pede. Por isso existem a carência (D-4), a palavra digitada no
terminal, o operador nomeado, as pré-condições conferidas de novo e o teste num banco `_test` antes do merge.

## 10. Fontes consultadas (conferir no texto oficial)

- Lei 13.709/2018 (LGPD), art. 6º, 7º, 9º, 11, 14–20, 33, 39, 41, 46, 48 e 52.
- Resolução CD/ANPD nº 2/2022 (pequeno porte: canal sem encarregado, prazo em dobro, política simplificada de segurança). Resumos:
  Demarest (https://www.demarest.com.br/conselho-diretor-aprova-regulamento-de-aplicacao-da-lgpd-para-agentes-de-tratamento-de-pequeno-porte/),
  Felsberg (https://www.felsberg.com.br/no-dia-internacional-da-protecao-de-dados-anpd-publica-nova-resolucao-que-regulamenta-a-aplicacao-da-lgpd-para-agentes-de-tratamento-de-pequeno-porte/).
  **O texto da resolução não foi lido**, só resumos: o advogado confere.
- Resolução CD/ANPD nº 15/2024 (incidente: 3 dias úteis, registro por 5 anos). Resumos: Mattos Filho
  (https://www.mattosfilho.com.br/unico/regulamento-incidente-seguranca/), Cescon Barrieu
  (https://cesconbarrieu.com.br/anpd-aprova-o-regulamento-de-comunicacao-de-incidente-de-seguranca/).
- Lei 12.965/2014 (Marco Civil), art. 15 (fala em "pessoa jurídica": D-12) · CTN art. 173 e 195 · CDC art. 26, 27 e 49.

## 11. O que mudou nesta versão (revisão do #89)

| Achado | Onde foi corrigido |
|---|---|
| **A-1** o pedido "trancado" não trancava (acesso pelo e-mail da foto + cookie de 90 dias; pós-venda, conversa e etiqueta) | §2.1, §4.2, §4.4, G-14, D-9 |
| **A-2** a conta nova herdava orçamentos e a conversa do orçamento; o R-104 não é garantia para isso | §2.3, §4.2, §4.4, G-15 |
| **A-3** a lápide não dizia de onde vinha nem cobria arquivos e os dois restores | §4.5, G-8 |
| **A-4** `support_messages` é imutável por trigger | §2.1, §4.4, §6 (migration no PR-L2) |
| **A-5** a lista de ações com e-mail na auditoria estava errada; `auth.login.failed` é do painel; cliente não tem IP guardado (Marco Civil) | §1, §2.1, §4.4, G-16, G-17, D-12 |
| Médias: inventário incompleto, pré-condições sem estado no código, cupom por cliente, exportação com dado de terceiros, backup sem teto, carência, e-mail anonimizado previsível, operador | §2.1, §4.3, §4.6, §5, G-18 a G-20, D-10, D-11, D-13 a D-15 |
| Baixas: IA (na main, Anthropic) e o que sai para ela; Melhor Envio (só CEP); ViaCEP (também endereço); checkout logado reescreve o cadastro; checkout sem sessão ignora `deletedAt`; `findCustomerOrder` sem uso | §2.1, §2.2, §2.4 |
| §8: cada decisão com pergunta, consequência e quem confirma, mais as decisões novas | §8 |

## 12. PR-L0 (LGPD parte 1): política, canal e aviso discreto de estatística — análise de impacto e rollback

Escrito **antes** do código (regra do `CLAUDE.md`: mexe em dados pessoais). Decisões: §8. Este PR cobre D-1, D-2, D-7 e D-8 (e deixa as
decisões que dependem de código novo para os PRs seguintes).

### 12.1 Como a política é publicada hoje (conferido no código)
- É **conteúdo do banco** (`settings`, chave `policies.privacy_html`), em **texto simples** (até 40 mil caracteres; um parágrafo por linha
  em branco; o React escapa tudo: sem HTML, sem link, sem negrito). Edita-se em **Painel → Políticas → Política de privacidade (LGPD)**,
  botão **Salvar e publicar** (pede o código do celular, `store.policy`).
- A página pública é `/institucional/privacidade`; o rodapé da loja e o checkout já linkam "Privacidade". Sem texto, a página diz que o
  conteúdo está em elaboração.
- A prontidão (`LEGAL_POLICIES`, "Políticas publicadas (CDC/LGPD)") **bloqueia** a abertura enquanto não houver texto.
- Por ser conteúdo do banco, **este PR não grava política nenhuma**: entrega o texto pronto em
  [`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](../07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md), com o passo a passo de onde o dono cola.

### 12.2 O que entra
1. **Texto da política** (D-1), em linguagem simples, escrito a partir do que o código faz (§2.1, §2.4) e dos prazos do §8, e **revisto por uma segunda
   leitura independente contra o código**. Os dados que só o dono sabe (razão social, CNPJ, endereço, nome de quem atende, provedores de hospedagem
   e de backup) e as frases **condicionais** (inteligência artificial, WhatsApp, país da hospedagem) ficam marcados `[PREENCHER: …]`.
   As frases que **ainda não são verdade no sistema** (apagar ou anonimizar a pedido, mandar uma cópia com as anotações internas, teto de 12 meses do backup, IP do
   login de cliente, carência de 7 dias da exclusão) **não estão no texto**: a seção 7 só promete **analisar e responder em até 15 dias**, dizendo o que foi feito, o que
   ficou guardado, por qual motivo e até quando. Elas ficam na seção "Para acrescentar depois" do arquivo (a de apagar/anonimizar só entra com o PR-L2 provado, a da cópia só com o PR-L1 e leitura humana do arquivo antes de enviar), cada uma com a condição para entrar. O e-mail do canal **não** é digitado na política: o
   texto manda olhar o quadro "Pedidos sobre os seus dados", que vem de Empresa.
2. **Trava ao publicar:** `updatePolicy` **recusa** salvar texto que ainda tenha `[PREENCHER` um `PREENCHER:` **em maiúsculas em qualquer lugar** (o campo com os colchetes apagados no meio da frase; os campos são sempre em maiúsculas) ou uma linha que comece com `preencher:` (uma frase legítima como "basta preencher: nome e e-mail" no meio do texto passa), sem gravar nem auditar, para a loja nunca
   publicar a política com campo em branco. A mensagem diz que o texto colado **não fica na caixa** (o painel volta com o texto antigo), então o guia manda
   resolver os campos num bloco de notas antes de colar.
3. **Canal (D-2):** na página `/institucional/privacidade`, um quadro "Pedidos sobre os seus dados" com o **e-mail de Empresa** (`store.email`) e o assunto
   **"Privacidade"** (link `mailto:` com o assunto já preenchido; o link só é montado se o e-mail não tiver `?`, `&` ou `#`). Vem do banco, então acompanha
   qualquer troca do e-mail; sem e-mail configurado, o quadro diz "em configuração".
4. **Aviso discreto de estatística (D-7):** na 1ª visita, uma faixa pequena (celular e computador), **sem bloquear nada**, com **"Recusar estatística"**,
   **"Entendi"** e o link da política. A escolha vira o cookie `infinity_stats` (`off` ou `seen`, 1 ano, `httpOnly`, `SameSite=Lax`). **"Recusar"** passa a
   valer em **toda** a coleta ligada ao navegador do visitante (a mesma chave que já valia para o `Sec-GPC`/`DNT`: `optedOut` em `collect.ts`) e apaga o
   cookie de sessão de estatística (`infinity_sid`). Quem manda `Sec-GPC`/`DNT` já está recusando: não vê a faixa. A escolha pode ser **mudada a qualquer hora**
   na página de privacidade. Nada essencial depende de hover; os botões têm altura de toque de 44 px; o formulário funciona sem JavaScript; com JavaScript a faixa
   some **depois** de a escolha estar gravada (recarregar no meio do envio não perde a escolha) e uma falha de rede não derruba a página. No celular a faixa fica
   **acima do botão de WhatsApp e, nas páginas de produto e carrinho, acima da barra fixa de compra** (`.st-stats`, `globals.css`).

### 12.3 O que NÃO entra (partes seguintes) e o que isso significa
Guardar IP + hora do login de cliente por 6 meses (D-12; hoje o sistema **não** guarda), a limpeza automática pelos prazos do §8 (PR-L4), o teto de 12 meses do
backup (D-11, G-18), "baixar meus dados" (PR-L1) e "excluir minha conta" (PR-L2/L3). **O §5 (procedimento manual) depende de comandos que ainda não existem**
(`ops:privacy-export`, `ops:privacy-anonymize`); não há forma segura de excluir ou limpar à mão (o pedido continua abrindo pelo e-mail da compra, G-14; o atendimento
é imutável por trigger; o cadastro é `Restrict`). Por isso:
- a política **promete os prazos a partir da publicação**: o **PR-L2 e o PR-L4 precisam estar no ar até a data de publicação + 5 meses** (o primeiro prazo a vencer, 6 meses depois, é
  o do comprador sem conta e sem pedido pago; 1 mês de folga), registrado em [`NEXT_STEPS.md`](../00-comece-aqui/NEXT_STEPS.md) (seção "LGPD"). **Alternativa:** só publicar
  a política quando o PR-L1 e o PR-L2 estiverem no ar;
- o R-08 §0 continua mandando ter exportar e anonimizar **antes de abrir a loja**; se um pedido de dados chegar antes, o dono registra, responde em até 15 dias e chama o
  técnico (não se apaga nada no banco à mão).

### 12.4 Impacto
- **Dados:** **um cookie novo** (`infinity_stats`), sem identificador de pessoa (só guarda a escolha); o `infinity_sid` já existia. Sem tabela nova, sem migration, sem
  mudança de schema. Quem recusa deixa de gerar eventos de **navegação** (visualizações, carrinho, busca, conta, pós-venda e atendimento que passam pelo contexto do
  navegador). **Continuam** os registros do **servidor sem contexto de navegador** — venda paga (`purchase_completed`), cancelamento, estorno, devolução e rastreio
  (`cancellation.service.ts`, `refunds.service.ts`, `returns.service.ts`, `tracking.service.ts`) — porque são o fato da venda, não a navegação: sem a sessão de quem recusou,
  mas a venda paga guarda a identificação do pedido. A política diz isso.
- **Telas:** faixa nova no rodapé da loja (não aparece no checkout) e quadro novo na página de privacidade. Capturas para o "sim".
- **E2E:** os testes de ponta a ponta passam a abrir a loja com o cookie `infinity_stats=seen` pelo `storageState` do `playwright.config.ts` (verificado: vale também para os
  contextos criados por `browser.newContext()`), para a faixa não cobrir botões; testes novos cobrem a faixa com navegador "limpo", sem JavaScript e acima da barra de compra.
- **Segurança:** o cookie só aceita os valores da lista (qualquer outro vale como "sem escolha"); a ação é pública mas só grava cookie no próprio navegador; o `mailto:` leva um
  assunto fixo e o e-mail da loja (nenhum dado do visitante); nenhuma rota nova de leitura.

### 12.5 Falhas que os testes cobrem
Cookie forjado ou com valor estranho; nome de cookie parecido (`xinfinity_stats`); recusa e depois "mudei de ideia"; clique duplo; `Sec-GPC`/`DNT` junto com o cookie; navegador sem
JavaScript (E2E com `javaScriptEnabled: false`); recarregar a página logo depois de clicar (E2E); leitor de tela e teclado (E2E: ordem do Tab); faixa sobre o botão de WhatsApp e sobre a
barra de compra no celular (E2E em `/` e na página de produto); política com `[PREENCHER` ou linha começando com `preencher:` recusada, frase legítima com "preencher:" no meio aceita e política completa aceita; a política não promete "apagamos ou anonimizamos" (isso só em "Para acrescentar depois"); e-mail da loja ausente. **Não cobertos por teste
automático:** a faixa fora do checkout (só o teste de posição no código) e o nome do cookie nos ~40 `browser.newContext()` (verificado à mão, uma vez).

### 12.6 Rollback
Reverter o commit **não é neutro**: sem o `optedOut` lendo o cookie, quem já recusou volta a ser contado **em silêncio**, e a política publicada continua prometendo o botão. **Antes de
reverter:** desligar `analytics.enabled` no painel (ou reverter só a tela e manter o `optedOut` lendo o cookie) **e** tirar da política a frase do botão. Os cookies já emitidos
expiram sozinhos. A política publicada (conteúdo do banco) continua valendo. Nenhuma migration a desfazer.

## 13. PR-L1 (LGPD parte 2): exportar os dados do titular — desenho ANTES do código (22/10/2026)

Escrito **antes** do código (mexe em dados pessoais). Cobre o passo 4 do §5 e a D-15. **Só leitura**: o comando não muda nenhum dado
do titular; grava só o arquivo pedido e uma linha de auditoria **sem dado pessoal**.

### 13.1 O comando
`pnpm ops:privacy-export --email "<e-mail>" --operador "<nome>" --saida "<pasta>"`, no servidor.
- **Opções numa lista fechada** (a mesma lição do `ops:fiscal-declare`): opção desconhecida, `--opcao=valor`, repetida, valor que começa
  com `-` e argumento solto são recusados. `--operador` tem de ser um nome de verdade (`src/lib/declarations.ts`).
- **A pasta de saída** tem de existir e ficar **fora do repositório**: o arquivo tem dado pessoal e nunca pode ir para um commit. O
  comando nunca sobrescreve: cria arquivos novos (abertos com "criar, não substituir", só o dono do processo lê) com nome **sem o
  e-mail** (`dados-titular-<data>-<código aleatório>.json` e `.txt`).
- **O terminal mostra só** os nomes dos arquivos e as contagens (pedidos, orçamentos, conversas), **nunca o conteúdo**. Também lembra
  as duas regras do §5: ler o arquivo antes de enviar e mandar **só para o e-mail cadastrado**.
- **Auditoria** `privacy.export`: o operador, se achou cadastro, as contagens e uma referência de 16 caracteres do e-mail, **sem o
  e-mail**. A referência é um HMAC com a chave do servidor (autorrevisão: um hash simples se confirmaria por lista de e-mails). Ela aparece no `pnpm ops:security-audit`. Exportar dado de cliente é ação que o dono precisa enxergar.
- **E-mail sem cadastro:** nenhum arquivo é criado, o terminal diz "nenhum cadastro com esse e-mail" e a auditoria registra a tentativa.

### 13.2 O que vai no arquivo: as mesmas visões que a conta já usa
O arquivo **nunca é mais generoso que a visão da conta** (§5). Por isso ele **reaproveita as funções que montam as telas** em vez de ler o
banco por conta própria:

| Parte | De onde vem | O que fica de fora |
|---|---|---|
| Cadastro | `customers` do e-mail: nome, e-mail, telefone, CPF/CNPJ, razão social, com conta ou sem conta, e-mail confirmado em, criado em, última troca de senha | hash da senha, senha de cadastro pendente, tokens; sessões só pela **quantidade** de sessões ativas |
| Endereços salvos | `listCustomerAddresses` | — |
| Consentimentos | `consents` (hoje vazio) | IP |
| Pedidos | `getCustomerOrderDetail` de cada pedido do cadastro: itens, valores, pagamento, entrega, rastreio, pós-venda, devolução, estornos, documentos | nos pedidos **feitos sem entrar na conta** (R-87), a própria função já tira endereço, observação e nota fiscal, porque quem tem o e-mail pode não ser quem comprou. Links, miniaturas e botões da tela também ficam de fora. Os **arquivos** (fotos, nota em PDF, etiqueta) só são **listados**, não vão anexados |
| Orçamentos | a mesma visão pública que quem prova o e-mail vê (`publicQuoteView`, por e-mail), **mesmo com a consulta pública desligada** (`QUOTE_PUBLIC_ACCESS=closed` desliga a tela, não o direito do titular) | pelo R-72, o texto de quem pediu (mensagem, nome, empresa) **só depois que a loja enviou** o orçamento: antes disso, pode ter sido digitado por outra pessoa com esse e-mail. As fotos só são listadas |
| Conversas | `getCustomerCase` de cada conversa da conta (só mensagens públicas; equipe aparece como "Equipe Infinity", sem nome de funcionário) | numa conversa de orçamento que **mudou de dono** (`support.case.customer_relinked`), só as mensagens **a partir da última troca para este cadastro**: as de antes são de outra pessoa (§5) |

### 13.3 Notas internas (D-15) e o texto livre do pós-venda
A D-15 é **sim**: as notas internas entram. Mas uma nota interna sobre um pedido feito **sem a conta**, ou sobre um orçamento pedido com o
e-mail, pode falar de **outra pessoa**: pelo R-87, quem tem o e-mail pode não ser quem comprou ou pediu. Do lado seguro, entram:
- `orders.notesInternal` e o texto do pós-venda (`details`, o que o cliente escreveu, e `internalNote`, da equipe) **só nos pedidos feitos com a
  conta** (`placedWithoutAccount = false`);
- as **mensagens internas** da conversa só nas conversas da conta que **nunca mudaram de dono** e não são de orçamento;
- a nota interna do orçamento (`adminNotes`) **não entra**: o orçamento não tem marca de "pedido com a conta". Fica registrado como
  decisão a confirmar com o dono no PR (a D-15 foi tomada sem esse caso).

### 13.4 Cenários de falha
- **Dado de outra pessoa no arquivo:** pedido sem conta com o mesmo e-mail, conversa que mudou de dono, nota interna de pedido sem conta.
  Cada um tem teste.
- **Dado de outro cliente** (outro e-mail): nunca entra; teste com um segundo cliente.
- **Segredo no arquivo** (hash de senha, token, código de acesso, caminho de armazenamento): teste procura esses valores no arquivo.
- **Arquivo no lugar errado:** pasta dentro do repositório, pasta inexistente ou arquivo já existente → recusado sem escrever nada.
- **Operador anônimo ou opção errada:** recusado, sem arquivo e sem auditoria de exportação.
- **E-mail com maiúsculas ou espaços:** normalizado como no cadastro.
- **Queda no meio:** a leitura não muda nada; um arquivo pela metade é apagado.

### 13.5 Impacto e rollback
- **Arquivos:** novos `src/modules/privacy/privacy-export.service.ts` e `scripts/ops/privacy-export.ts` (+ `privacy-export-cli.ts`,
  testável); `package.json` (o script); `quotes.service.ts` passa a exportar a visão pública por e-mail para o titular (a mesma regra, sem
  duplicar); `security-audit.ts` ganha `privacy.` num grupo; `customer-auth.service.ts` ganha `auditEmailRef` (o HMAC da referência do
  e-mail mora lá porque o segredo do servidor só é usado nos módulos de permissão e de código: guarda do R-71).
- **Sem** tela, e-mail, migration ou mudança de schema. **Rollback:** reverter o commit. Os arquivos já gerados ficam na pasta escolhida pelo
  técnico e são apagados à mão depois do envio (o §5 manda registrar o envio).
- **Depois deste PR**, a política pode ganhar a frase "mandamos uma cópia dos seus dados" da seção "Para acrescentar depois", com a
  **leitura humana do arquivo antes de enviar** (§12.2).

### 13.6 Autorrevisão de segurança (antes de entregar) e riscos que ficam
- **Achado e corrigido:** a referência do e-mail na auditoria era um hash simples, que se confirma por lista de e-mails. Virou HMAC com
  o segredo do servidor. Ao fazer isso, a guarda do R-71 (`order-access-callers.test.ts`: o segredo só nos módulos de permissão e de
  código) recusou o uso no módulo novo. A função foi para `customer-auth.service.ts`, sem afrouxar a guarda.
- **Achado no teste:** a visão pública do orçamento esconde o texto de quem pediu até o envio (R-72). O arquivo segue a mesma regra
  (§13.2), com teste.
- **Ficam (aceitos):**
  - o comando **não confere a identidade** de quem pediu: isso é o passo 2 do §5, feito antes pelo e-mail cadastrado;
  - um operador mal-intencionado consegue exportar qualquer cadastro, como já consegue quem tem acesso ao banco. A auditoria
    registra (o nome do operador é declarado por ele);
  - o arquivo fica na pasta até ser apagado à mão (o comando lembra);
  - no Windows, a permissão "só o dono lê" não vale (o servidor é Linux).

### 13.7 Revisão do #94: desenho da correção ANTES do código
| # | Achado | Correção |
|---|---|---|
| **A-1** (alta) | O bloco "cadastro" de um **visitante** (`isGuest`, ou e-mail nunca confirmado) entregava nome, telefone e CPF/CNPJ **de quem comprou ou pediu orçamento** ao dono do e-mail. O próprio R-104 apaga esses campos quando a linha vira conta, porque podem ser de outra pessoa | Para visitante ou e-mail não confirmado, o cadastro leva **só** `email`, `comConta` e `criadoEm`. Endereços salvos e consentimentos também não vão. O arquivo e o terminal avisam: "cadastro de visitante: nome, telefone e documento omitidos, porque podem ser de quem comprou". Teste com titular visitante e os dados de outra pessoa |
| **M-1** | A auditoria era gravada **depois** dos arquivos: se ela falhasse, os arquivos ficavam na pasta sem registro | Grava os dois arquivos com **nome temporário**, audita e só então renomeia. Se a auditoria falhar, apaga os temporários e diz isso. Se algo não puder ser apagado, diz **qual** |
| **M-2** | Testes fracos: titular sempre com conta; troca de dono escrita à mão; "sem ids" só procurava dois ids | Teste com **titular visitante**; troca de dono pelo **fluxo real** (`sendStaffConversationMessage` + troca do e-mail do orçamento); nenhum UUID no arquivo (regex genérica); permissão `0o600` (fora do Windows); falha da auditoria; cadastro excluído. **Prova de mutação** em `docs/evidence/lgpd-l1/mutacao.log`: tirar o ocultamento do R-87, o filtro de troca de dono e a restrição das notas internas, e ver o teste falhar |
| Baixa 1 | O `.txt` saía sem as datas das conversas | As conversas passam pela mesma limpeza (data em texto) |
| Baixa 2 | Com troca de dono e **nenhuma** troca para este cadastro, saía tudo; e a 1ª mensagem depois da troca podia ficar de fora (relógio do banco × do app) | Sem troca para este cadastro ⇒ **nenhuma** mensagem. A auditoria da troca (`support.case.customer_relinked`) passa a gravar `desde`, o instante da mensagem que causou a troca, e o arquivo usa esse instante |
| Baixa 3 | Uma pasta chamada `..dados` **dentro** do repositório passava | Comparação exata: `..` ou `..` + separador |
| Baixa 4 | "O arquivo completo foi apagado" aparecia mesmo se não tivesse sido | Com o fluxo de temporários, a mensagem diz o que foi apagado de fato |
| Baixa 6 | No `.txt`, quebra de linha, U+202E ou ESC numa mensagem forjavam uma "Anotação interna da equipe" falsa | Texto do `.txt` sem caractere de controle ou invisível; continuação de linha sempre recuada |
| Baixa 8 | Cortes silenciosos (quantidade de mensagens, pós-vendas, eventos) e o que fica de fora não eram ditos | Uma linha em `avisos`: o arquivo segue os limites das telas e não traz IP do consentimento, e-mails enviados nem carrinho |
| Baixa 9 | `--operador` aceitava "@" (com as opções trocadas, o e-mail iria para a auditoria); sem `AUTH_SECRET`/`APP_ENCRYPTION_KEY`, a referência usava uma chave aleatória; cadastro excluído saía sem aviso | Operador com "@" recusado; comando **recusado sem a chave**; aviso ao operador quando o cadastro está marcado como excluído |

**Para depois** (`NEXT_STEPS.md`):
- e-mail por pergunta no terminal, em vez de opção (baixa 5);
- guarda de quem chama `buildPrivacyExport`/`quotesForDataSubject`, como a do R-71, restrita a `scripts/ops` (baixa 7);
- pasta sincronizada com nuvem, nome 8.3 do Windows e pastas de upload (baixa 3, sub);
- `Promise.all` com milhares de conversas (ideia de ataque d).

## 14. PR-L2 (LGPD parte 3): anonimizar o titular — desenho, impacto e rollback ANTES do código (22/10/2026)

Escrito **antes** do código (regra do `CLAUDE.md`: mexe em acesso, pedido, dado pessoal e migration). Cobre o passo 6 do §5, o §4.2
(fechar os caminhos pelo e-mail antigo), o §4.3 (pré-condições), o §4.4 (o que acontece com cada dado), o §4.5 (lápide e backup),
G-14, G-15, G-16 (a parte da exclusão), G-19 e G-20. **Sem tela e sem e-mail novo**: é um comando de terminal, como o `ops:privacy-export`.
A carência de 7 dias (D-4) e o botão "excluir minha conta" ficam para o PR-L3; a limpeza por prazo, para o PR-L4.

### 14.1 Os comandos

| Comando | Para quê |
|---|---|
| `pnpm ops:privacy-anonymize --email "<e-mail>" --operador "<nome>" --pedido "<referência no registro>" --identidade <como foi conferida>` | anonimizar o titular, no servidor, depois de confirmar a identidade (§5 passo 2; `--identidade` desde a revisão, §14.12) |
| `pnpm ops:privacy-tombstones --exportar` e/ou `--saida "<pasta fora do repositório>"` | mandar de novo a **lista de fora** ao destino do backup, ou gravar uma cópia dela |
| `TARGET_DATABASE_URL=<banco restaurado> pnpm ops:privacy-reapply --lista "<arquivo>" (--pasta "<pasta que contém private/>" \| --sem-pasta) [--marcar-restaurado] [--confirmo-ausentes]` | reaplicar as lápides num banco restaurado (o `restore.sh` chama este) |
| `pnpm ops:backup-restore … --lapides "<arquivo>"` (ou `--sem-lapides`) | o restore do backup fora do PC reaplica a lista antes de liberar o banco |
| `LAPIDES=<arquivo> bash scripts/ops/restore.sh <dump>` (ou `SEM_LAPIDES=1`) | o restore do dump local faz o mesmo |

Regras de todos (as mesmas lições do `ops:fiscal-declare` e do `ops:privacy-export`):
- **opções numa lista fechada**: desconhecida, `--opcao=valor`, repetida, valor começando com `-` e argumento solto são recusados;
- `--operador` com nome de verdade (`src/lib/declarations.ts`) e **sem `@`**; `--pedido` curto, **sem `@`** (é a referência do pedido
  no registro do dono, G-12, nunca o e-mail);
- **palavra própria da ação**: `ANONIMIZAR` (não "SIM"), só digitada num terminal. Sem terminal, só com a variável de ensaio
  `PRIVACY_ANONYMIZE_CONFIRM=ANONIMIZAR`, **nunca em produção** e só num banco `_test`;
- o terminal **não mostra dado pessoal**: só contagens (pedidos, orçamentos, conversas, arquivos), o motivo das recusas e o que fica
  guardado e até quando;
- o comando **recusa sem a chave do servidor** (`AUTH_SECRET`/`APP_ENCRYPTION_KEY`): a referência do e-mail e a marca do cupom
  são HMAC com ela.

### 14.2 O que o comando faz, em ordem

1. **Lê** o titular pelo e-mail (normalizado como no cadastro): o cadastro (`customers`), os pedidos dele (`customer_id`) e os pedidos
   cuja foto tem esse e-mail (`customer_snapshot.email`, mesmo de outro cadastro: é o caminho de acesso pelo e-mail antigo), os
   orçamentos com esse e-mail, as conversas, os pós-vendas e as devoluções.
2. **Confere as pré-condições** (§14.3). Se alguma falhar: **recusa**, diz o motivo (com o número do pedido ou da conversa, nunca o
   nome), **não muda nada** e grava a auditoria `privacy.anonymize.refused` (operador, motivos, referência HMAC do e-mail).
3. **Mostra** o que vai mudar e o que fica guardado (§14.4), lembra a D-9 ("o estorno de todo pedido já foi concluído e o cliente foi
   avisado pelo Atendimento?") e pede `ANONIMIZAR`.
4. **Executa numa transação só**, sob duas travas — a de transação pelo e-mail (`pg_advisory_xact_lock`) e a linha do cadastro
   (`FOR UPDATE`) — e **confere as pré-condições de novo** dentro dela. Se algo mudou (compra nova, pós-venda aberto), recusa sem mudar nada.
5. Depois do commit, **apaga os arquivos** (fotos, anexos). O que não apagar fica em `files_pending` na lápide e o comando diz quantos;
   `pnpm ops:privacy-tombstones --exportar` tenta de novo (e a prontidão avisa enquanto houver pendente).
6. **Exporta a lista de fora** (§14.6) para o destino do backup. Se não der (destino não configurado ou fora do ar), diz isso, e a
   prontidão **bloqueia** até a exportação acontecer.

**Idempotente:** rodar de novo com o mesmo e-mail responde "já anonimizado em <data>" (pela referência HMAC guardada na lápide) e não
cria outra lápide nem outra linha de auditoria de execução.

### 14.3 Pré-condições (todas conferidas de novo na transação; na dúvida, recusa)

A exclusão é **recusada** quando, em qualquer pedido do titular (os do cadastro e os com a foto do e-mail):

| Situação | Onde no código | Por quê |
|---|---|---|
| cobrança em criação ou com resultado desconhecido | `payments.creation_status` em `requesting`/`unknown` | resultado desconhecido nunca vira "não pago" (CLAUDE.md) |
| cobrança em andamento | `payments.status` `in_analysis`; `pending` dentro da validade do Pix + 24 h (`pix_expires_at`, ou criação + `pixExpirationMinutes`) | pagamento pode chegar |
| sessão de pagamento ativa ou desconhecida | `checkout_sessions.state` em `creating`/`unknown`/`env_mismatch`; `open`/`term_elapsed` até `max(term_ends_at, criação + pixExpirationMinutes)` + 24 h | D-13 com o M-2: depois da validade + folga, o pedido aguardando pagamento **não** bloqueia |
| cobrança retida ou disputa aberta | `checkout_charge_observations.status` `held_*`; `dispute_open` | M-1 da revisão do #89 |
| estorno em andamento ou desconhecido | `payment_refunds.status` `processing`/`manual_pending`/`unknown`; `succeeded` com `effects_applied_at` nulo; `provider_refund_observations.status` fora de `approved`/`rejected`/`cancelled`; obrigação do R-38 pendente (`payments.refund_effects_due_at`) | D-9: o estorno tem de estar concluído |
| dinheiro recebido em pedido cancelado e não estornado | pagamento `approved`/`partially_refunded` em pedido `cancelled`/`refunded` | estorno feito no painel do MP ainda não concluído (com `provider_panel` não há linha em `payment_refunds`: a falta de linha **não** é "tudo certo") |
| exceção de pagamento aberta | `payment_exceptions.status = 'open'` | dinheiro recebido que exige ação |
| pedido pago e não entregue, ou entregue há menos de 7 dias | `orders.status` `paid`/`preparing`/`shipped`; `delivered` com `delivered_at` (ou o do envio) há menos de `afterSalesConfig.withdrawalDays` | D-13 (arrependimento) |
| pós-venda, devolução ou conversa abertos | `after_sales_requests.status` em `ACTIVE_AFTER_SALES`; `return_cases.status` fora de `resolved`/`cancelled`; `support_cases.status <> 'resolved'` (conversas do cadastro) | §4.3 |
| orçamento aprovado esperando virar pedido | `quotes.status = 'accepted'` | a loja está no meio de uma venda |

**Não bloqueiam** (decisões do dono): compra recente com cartão (D-10, sem trava); pedido `awaiting_payment` sem cobrança em
andamento e já fora da validade + 24 h (D-13); orçamento novo, em andamento, enviado, recusado ou vencido (o pedido do titular vale mais).
O "cliente avisado do estorno" (D-9) não tem registro no sistema: o comando **pergunta** ao operador antes da palavra.

### 14.4 O que acontece com cada dado (o §4.4, concretizado)

| Dado | Na anonimização |
|---|---|
| `customers` | nome → "Cliente removido"; telefone, documento, razão social, senha, senha de cadastro pendente, confirmação do e-mail e "viu o atendimento" → nulo; e-mail → `removido-<24 hex aleatórios>@anonimizado.invalid` (G-20: aleatório, não o id); `deleted_at` = agora. O e-mail real fica **livre**: um cadastro novo com ele não vê nada do antigo |
| endereços, carrinhos, sessões do cliente | apagados (as sessões caem na hora) |
| `customer_access_codes` e `quote_viewer_sessions` do e-mail | apagados (nenhum código ou consulta de orçamento continua valendo) |
| `orders.customer_snapshot.email` | trocado pelo anonimizado. Nome, documento, endereço, notas, documentos, pagamentos, estornos, devoluções e etiquetas **ficam** (guarda fiscal, D-3) |
| orçamentos com o e-mail | e-mail → anonimizado. Os **sem pedido**: nome → "Cliente removido", telefone, documento, empresa, CEP e mensagem limpos, fotos apagadas (arquivo e linha). Os **com pedido** seguem o pedido |
| pós-venda do cadastro (todos encerrados) | `details` (texto do cliente) → "[removido a pedido do titular]"; fotos apagadas (arquivo e linha). `internal_note` fica (anotação da equipe, defesa) |
| conversas do cadastro (todas encerradas) | mensagens **do cliente** → "[removido a pedido do titular]" (exceção estreita no trigger, §14.7); anexos dessas mensagens apagados. Mensagens da equipe ficam |
| auditoria | `after.to` das ações `email.sent.*` dos pedidos do titular (as 7 do §2.1) → o e-mail anonimizado; o `to` mascarado de `support.case.started_by_staff`/`support.staff_message` das conversas do titular → a máscara do anonimizado; `emailSha256` de `quote.request.rate_limited` com o e-mail → "removido". **Nada mais muda**: `refund.*`, `order.placed`, `email.sent.quote_notice`, `quote.requested` e o resto ficam como estão (prova) |
| `analytics_events` dos pedidos | apagados (D-14) |
| cupom (G-19, D-10) | para cada cupom usado pelo cadastro: marca `coupon_subject_marks` com o HMAC do e-mail (chave do servidor, rótulo próprio), a quantidade de usos e o prazo (fim do 5º ano depois do uso, D-3). `validateCoupon` soma as marcas do e-mail da conta nova ao limite por cliente. **Sem trava na exclusão** (D-10) |
| consentimentos | ficam (prova do que foi aceito) |
| nova linha | lápide em `privacy_tombstones` (§14.6) e auditoria `privacy.anonymized` **sem dado pessoal**: operador, `--pedido`, contagens, referência HMAC do e-mail. O nome é `privacy.anonymized` (e não `customer.anonymized`, como o §4.4 dizia) para cair no grupo `privacy.` do `ops:security-audit` |

O que **não** é anonimizado e por quê fica escrito na saída do comando: pedido, pagamento, estorno, devolução, nota e etiqueta (até o fim
do 5º ano depois da venda, D-3; a limpeza é o PR-L4), `payment_transactions.raw` (resposta do provedor já sem dado do pagador, prova do R-38), os pedidos do
Mercado Livre (`channel_orders`, outro canal, sem ligação com o cadastro).

### 14.5 Fechar os caminhos pelo e-mail antigo (o §4.2, um por um)

| Caminho | Como fecha | Teste |
|---|---|---|
| "Meus pedidos" sem conta (número + código no e-mail da foto) | a foto não tem mais o e-mail; `requestOrderLookupCode` e `verifyOrderLookupCode` recusam pedido com lápide (cadastro excluído ou foto anonimizada), com a mesma resposta neutra | pedir e validar código depois |
| cookie do pedido (90 dias) | `canAccessOrder` recusa pedido cujo cadastro está excluído **ou** cuja foto tem o e-mail anonimizado — vale para página, pós-venda, devolução e etiqueta, conversa e pagamento (todos passam por ele) | cookie emitido antes abre antes e não abre depois, em cada caminho |
| e-mails do pedido | destino no domínio anonimizado → **pulado e registrado** (`email.skipped.*`, motivo `titular_removido`), nunca `email.failed` | aviso de pedido, pós-venda, devolução, estorno, lembrete e aviso de orçamento |
| orçamentos pela conta ou pela consulta por e-mail | o e-mail do orçamento mudou: nenhuma visão (`listCustomerQuotes`, `findCustomerQuote`, permissão de código) o encontra; sessões de consulta apagadas | conta nova com o e-mail real não vê nada (G-15) |
| conversa do orçamento que muda de dono | `staffTargetForEntity` bloqueia o orçamento com e-mail anonimizado (não religa, não cria visitante) | mensagem da equipe recusada |
| checkout sem sessão e pedido de orçamento | o e-mail real cria um cadastro novo. **Corrida:** o checkout sem sessão passa a ler o cadastro com `FOR SHARE` e só se `deleted_at` é nulo, e o com sessão atualiza só cadastro não excluído — uma compra no mesmo segundo da anonimização vira cadastro novo ou espera e entra na reconferência das pré-condições | corrida determinística |
| conta antiga | sessões apagadas, senha nula, e-mail trocado, `deleted_at` (o login e a sessão já o respeitam) | — |
| entrada com o domínio anonimizado | **todo** esquema de e-mail recusa `@anonimizado.invalid` (cadastro, login, Google, códigos, checkout, orçamento, manutenção, painel de usuários, liberar códigos, exportação); no banco, um `CHECK` em `customers` só aceita esse domínio com `deleted_at` e no formato do token | cadastro/checkout/orçamento com o domínio |

### 14.6 Lápide, lista de fora e os dois restores (o §4.5, concretizado)

- **`privacy_tombstones`** (banco): id, cadastro (pode ser nulo: titular só com orçamento), e-mail anonimizado, ids dos orçamentos e dos
  pedidos, chaves dos arquivos apagados, arquivos ainda não apagados, referência HMAC do e-mail (só no banco), criada em, **exportada em**,
  reaplicada em. Sem nome, sem e-mail real, sem texto. As marcas do cupom levam o id da lápide.
- **Lista de fora**: depois de cada anonimização, o comando grava **um objeto novo** no destino do backup (`BACKUP_TARGET`), em
  `infinity-lapides/lapides-<data>-<aleatório>.json`, com **todas** as lápides (sem a referência do e-mail; com as marcas do cupom, que são
  HMAC). Nunca grava por cima (regra do A-1 do R-04). Um backup velho não tem as lápides mais novas: vale a lista mais nova.
- **Os dois restores** reaplicam a lista **depois** da conferência e **antes** de liberar o banco:
  - `ops:backup-restore` exige `--lapides <arquivo>` (a lista mais nova, baixada do painel do provedor) ou `--sem-lapides` (diz que o banco
    **não** pode ir ao ar antes do `ops:privacy-reapply`); reaplica no banco novo e apaga os arquivos listados na pasta nova;
  - `restore.sh` exige `LAPIDES=<arquivo>` ou `SEM_LAPIDES=1` e chama `pnpm ops:privacy-reapply` no banco alvo.
  - Reaplicar = para cada lápide que o banco restaurado ainda não tem: ler o e-mail real **do próprio banco restaurado** (cadastro pelo id
    ou orçamentos pelos ids) e rodar a **mesma** anonimização, **sem** pré-condições (o titular já pediu e foi atendido); gravar a lápide e as
    marcas; apagar os arquivos listados. Idempotente.
- **Trava na prontidão** (`PRIVACY_TOMBSTONES`): **bloqueia** (em produção; aviso fora dela) quando há lápide **não exportada** (a lista de
  fora está velha) ou **restauração marcada e não reaplicada** (`privacy_restore_marks`: os dois restores gravam a marca no banco novo; o
  `ops:privacy-reapply` a fecha). **Avisa** quando há arquivo pendente de apagar.
- **O que continua contornável (franqueza):** um restore feito à mão (`pg_restore` fora dos dois comandos) não grava a marca; quem tem
  escrita no destino pode trocar a lista (o restore mostra quantas lápides e de quando, para o dono conferir com o registro G-12); um backup
  anterior a esta migration não tem as tabelas (a loja ainda não abriu: não há backup de produção anterior a este PR).

### 14.7 Migration `20261028200000_privacy_anonymize` (e rollback ensaiado)

- `privacy_tombstones`, `privacy_restore_marks` e `coupon_subject_marks` (novas, sem dado pessoal em claro).
- `CHECK` em `customers`: o domínio `anonimizado.invalid` só com `deleted_at` e no formato `removido-<24 hex>@anonimizado.invalid`.
- **Exceção estreita** no trigger de `support_messages` (`trg_support_messages_immutable`): só `UPDATE`, só a coluna `body`, só para o
  marcador exato "[removido a pedido do titular]", só em mensagem **do cliente** e só com a flag de transação
  `infinity.privacy_anonymize = on` (`set_config(…, true)`). `DELETE`, outra coluna, outro texto, mensagem da equipe ou sem a flag continuam
  recusados (teste para cada um).
- Rollback: `docs/rollback/20261028200000_privacy_anonymize.down.sql` (volta o trigger original, tira o `CHECK`, apaga as três tabelas),
  **ensaiado num banco `_test`** com log em `docs/evidence/lgpd-l2/`.

### 14.8 B-1 do #94 (troca de dono da conversa)

O `desde` gravado na troca de dono (`support.case.customer_relinked`) vinha do `now` calculado **antes** do `lockCase`: uma mensagem do dono
anterior gravada entre esse instante e a trava (com relógio maior) entrava no arquivo do dono novo. Correção: sob a trava, a troca grava
`desdeMensagem` (o id da mensagem da equipe que causou a troca), `desde` (o `createdAt` dela) e `anterioresAte` (o maior `createdAt` das
mensagens que já existiam, lido **sob a trava**). A exportação usa só as mensagens **posteriores** a `anterioresAte` (ou a própria
`desdeMensagem`); auditoria antiga sem esses campos continua pelo `desde` (como hoje). Teste com a corrida montada.

### 14.9 Cenários de falha (cada um com teste)

- **Identidade:** operador anônimo, com `@`, opção errada ou trocada → recusa sem mudar nada; `--pedido` com `@` → recusa.
- **Dinheiro:** cada linha do §14.3 → recusa, nada muda, auditoria `privacy.anonymize.refused`; pedido aguardando pagamento fora da
  validade + folga → **não** bloqueia.
- **Clique duplo / dois terminais:** a trava pelo e-mail serializa; o segundo responde "já anonimizado" (teste com duas execuções em paralelo).
- **Compra no mesmo segundo:** checkout sem sessão em paralelo → cadastro novo, ou a anonimização recusa pela reconferência; nunca um pedido
  novo preso ao cadastro excluído com o e-mail real (teste determinístico com a trava segurada).
- **Queda no meio:** uma transação só (nada parcial no banco); arquivo que não apagou fica pendente e é tentado de novo; exportação que
  falhou deixa a prontidão bloqueada.
- **Acesso que continua aberto:** cookie de 90 dias, código pedido antes, sessão da conta, sessão de consulta de orçamento, conversa pela
  página do pedido e do orçamento, etiqueta, pagamento → todos recusam depois (teste para cada um).
- **E-mail reutilizado:** a conta nova com o e-mail real não vê pedidos, orçamentos nem conversas antigos; o limite do cupom por cliente
  continua contando os usos antigos (marca).
- **Domínio anonimizado como entrada:** recusado em toda entrada; no banco, o `CHECK`.
- **Restore:** banco restaurado com a lista → titular anonimizado de novo e arquivos apagados; sem a lista → prontidão bloqueada até o
  `ops:privacy-reapply`.
- **Trigger:** as variações proibidas do §14.7 continuam recusadas.

### 14.10 Impacto e rollback

- **Arquivos:** `src/modules/privacy/` (anonimizar, pré-condições, lápide, reaplicar), `scripts/ops/privacy-{anonymize,tombstones,reapply}*.ts`,
  `package.json` (3 scripts), `src/lib/anonymized-email.ts` (domínio, token, recusa), os esquemas de e-mail citados no §14.5,
  `order-access.ts`, `customer-auth.service.ts` (código de pedido; HMAC das referências), `checkout.service.ts` (corrida),
  `staff-target.ts` e `support.service.ts` (B-1), `notifications.service.ts` (pular o domínio), `coupons.service.ts` (marca),
  `backup-restore.ts` e `restore.sh`, `readiness.ts` (`PRIVACY_TOMBSTONES`), `security-audit.ts` (detalhe das ações novas),
  migration + rollback, `tests/db/setup.ts` (as tabelas novas no `truncateAll`).
- **Sem tela e sem e-mail novo** (sem capturas). O texto do terminal é para o técnico.
- **Dados:** nada muda até alguém rodar o comando. A migration só cria tabelas, um `CHECK` (validado: nenhum cadastro tem o domínio hoje) e
  troca a função do trigger.
- **Rollback do código:** reverter o commit **não é neutro** (lição V-24): o `canAccessOrder` antigo volta a abrir, por até 90 dias, o pedido
  de quem foi anonimizado para quem tem o cookie (nome e endereço ficam no pedido). **Antes de reverter:** manter `canAccessOrder` com a lápide
  (reverter só o resto) **ou** girar a chave das permissões de pedido (derruba todos os cookies de pedido: clientes pedem código de novo).
  A anonimização já feita **não volta** (é o que a lei pede: por isso as pré-condições, a palavra e o operador nomeado).
- **Rollback da migration:** o script `.down.sql` (ensaiado). Depois dele, as lápides e as marcas de cupom somem: **antes**, gravar a lista
  (`pnpm ops:privacy-tombstones --saida <pasta>`), porque um restore futuro ainda precisa dela.
- **Política de privacidade:** depois deste PR provado (CI + revisão + merge), a frase de apagar/anonimizar da seção "Para acrescentar depois"
  pode entrar, **sem** a carência de 7 dias (PR-L3).

### 14.11 Autorrevisão de segurança (Opus, cabeça de atacante, antes de entregar) e o que fica

Roteiros percorridos (`infinity-security-review` §4): forjar o link do pedido/orçamento/conversa depois da exclusão, enumerar pelo
"Meus pedidos", ocupar o e-mail anonimizado, reusar cupom com conta nova, plantar ou omitir a lista de fora, restaurar sem reaplicar,
corrida com checkout e com a equipe, vazamento na auditoria e no terminal, abuso do trigger.

**Achado e corrigido na autorrevisão:**
- **A-1** o `canAccessOrder` usava um filtro JSON do Prisma (`NOT … string_ends_with`). Em pedido cuja foto não tem e-mail, o `NOT (NULL)`
  do SQL excluía a linha: do lado seguro, mas **trancava pedido legítimo**. Trocado por uma conferência explícita no código (cadastro
  excluído ou e-mail anonimizado → fecha; o resto abre como antes).
- **A-2** o teste do pedido cancelado com dinheiro e o da corrida com o checkout tinham asserção condicional (`if`): passariam em silêncio
  se o cenário não se montasse. Viraram asserções diretas.

**Conferido e correto:** a resposta de "Meus pedidos" continua neutra (mesmo `sent`); o e-mail anonimizado é aleatório e o domínio é
recusado em toda entrada (inclusive login do painel, Google e "Liberar códigos") e por `CHECK` no cadastro; a flag do trigger vale só na
transação (`set_config(…, true)`) e só para o marcador em mensagem do cliente; `payment_transactions.raw` não leva dado do pagador
(`safeRaw` no adaptador do Mercado Pago); nenhum e-mail real sobra em nenhuma tabela depois da anonimização (teste varre todas).

**Ficam (riscos residuais, registrados como R-138):**
1. Restore feito **à mão** (`pg_restore` fora dos dois comandos) não grava a marca: a prontidão não sabe que precisa reaplicar.
2. Quem tem **escrita no destino do backup** pode trocar a lista: omitir lápide (o titular volta no restore) ou plantar ids (anonimiza
   cadastros no banco restaurado). O restore mostra quantas lápides e de quando, para o dono conferir com o registro (R-08 §5).
3. **Cupom por cliente no checkout sem conta:** hoje não há limite por cliente para quem compra sem entrar (já era assim antes deste PR);
   a marca do cupom só protege a conta nova logada.
4. **`--pedido`** é texto livre (recusa "@" e caractere de controle): um nome digitado ali vai para a auditoria.
5. **Quem comprou sem conta com o e-mail de outra pessoa (R-87)** perde o acesso pelo site ao pedido (já encerrado, pelas pré-condições)
   quando o dono do e-mail pede a exclusão. O pedido continua com a loja; o atendimento resolve.
6. **Corrida rara com a equipe:** uma mensagem da equipe no orçamento no mesmo segundo da anonimização pode criar um visitante novo com o
   e-mail real (sem nenhum dado do antigo; nenhum aviso sai, o orçamento já está anonimizado).
7. O e-mail vai como **opção** no terminal (histórico do shell e lista de processos), como no `ops:privacy-export` (baixa 5 do #94).
8. A busca dos pedidos pela foto do e-mail lê a tabela inteira (escala de MEI: aceitável; índice se crescer).

### 14.12 Revisão do #99 (Revisor 2, `7c134d2`): desenho das correções ANTES do código

Veredito: CORREÇÃO OBRIGATÓRIA, nenhuma ALTA, 7 MÉDIAS. Testes antes: `tests/db/privacy-anonymize-review.test.ts` (log
`docs/evidence/lgpd-l2/before-revisao1.log`).

| # | Achado | Correção |
|---|---|---|
| **A-M1** | Os arquivos só viravam "pendentes" se o apagar depois do commit falhasse; queda entre o commit e o apagar deixava fotos no disco sem pendência, e o armazenamento tratava qualquer erro (EBUSY, EACCES) como "apagado" | A lápide nasce, **dentro da transação**, com `files_pending` = todos os arquivos; só sai da lista o que foi **confirmado** apagado ou ausente. A porta do armazenamento privado ganha `remove(key)`: "deleted", "absent" (só `ENOENT`) ou **lança**. Erro no apagar (inclusive "processo caiu") deixa a pendência; `ops:privacy-tombstones --exportar` tenta de novo e a prontidão avisa |
| **A-M2** | Corrida "Pagar" × anonimização: os pedidos não eram travados e `payOrder`/`openCheckoutSession` não olhavam a lápide | A anonimização trava os pedidos do titular (`FOR UPDATE OF o`, em ordem de id) **antes** das pré-condições. `payOrder` e `openCheckoutSession`, logo depois do `FOR UPDATE` do pedido, recusam pedido com lápide (`order-tombstone.ts`, a mesma regra do `canAccessOrder`) como "pedido não encontrado". Teste determinístico: o "Pagar" fica esperando a trava e depois é recusado, sem cobrança nem sessão |
| **A-M3** | O comando não exigia nem registrava a confirmação de identidade (§5 passo 2) | `--identidade` obrigatória, numa lista fechada: `resposta-do-email-cadastrado` (o pedido veio do e-mail cadastrado, ou o titular respondeu a partir dele) ou `codigo-no-email-cadastrado` (código enviado ao e-mail cadastrado e devolvido pelo titular). Vai para a auditoria (`identidade`). Antes da palavra, o terminal lista os **números** dos pedidos e orçamentos (não são dado pessoal) para cruzar com o pedido do titular. O código pelo próprio comando fica para o PR-L3 (a tela de "excluir minha conta" já terá o código R-88) |
| **B-M1** | A reaplicação gravava a lápide com o conteúdo do banco restaurado (mais pobre) e só as marcas de cupom cujo cupom existisse | A lápide reaplicada é a **união** (lista ∪ banco restaurado) de pedidos, orçamentos e arquivos; **todas** as marcas da lista entram (a chave estrangeira de `coupon_subject_marks` para `coupons` sai: a marca guarda o id do cupom, que pode não existir num backup antigo). Lápide que o banco já tem também recebe a união |
| **B-M2** | Erro ≠ "não existe" ao apagar da pasta restaurada contava como "ausente" e fechava a marca; sem `--pasta`, os arquivos ficavam sem pendência | Só `ENOENT` é ausente; qualquer outro erro deixa o arquivo pendente, a **marca aberta** e o comando sai com erro (a prontidão bloqueia). O `ops:privacy-reapply` exige `--pasta <pasta>` ou `--sem-pasta`; sem pasta, os arquivos da lista ficam pendentes na lápide |
| **B-M3** | Nada conferia que a lista era a mais nova; o nome usava a hora de INÍCIO do comando | O nome e o `geradoEm` usam a hora da **exportação**; a auditoria `privacy.tombstones.exported` grava contagem e SHA-256. Na reaplicação, a lista é **recusada** (marca aberta, saída com erro) se o banco restaurado tiver lápide **exportada** que ela não traz, ou se a última exportação registrada no banco restaurado tinha mais lápides |
| **B-M4** | O `.down.sql` apagava lápides e marcas sem trava | O `.down.sql` **recusa** (`RAISE`) se houver lápide, salvo com `psql -v lista_salva=1` (depois de `pnpm ops:privacy-tombstones --saida`). Caminho de volta documentado e ensaiado: migrate de novo, abrir uma marca `manual` e `TARGET_DATABASE_URL=<banco> pnpm ops:privacy-reapply --lista <cópia> --sem-pasta` |

**Baixas no mesmo push:** a marca de restauração passa a ser **obrigatória** (restaurar num banco sem as tabelas da LGPD sai com erro, nos dois
restores; a mensagem do `restore.sh` não culpa mais o backup); o `ops:privacy-reapply` **só roda com marca aberta** (lista plantada não
anonimiza ninguém num banco que não foi restaurado); o `CHECK` do domínio entra `NOT VALID` (um cadastro antigo com o domínio não trava o
deploy) e o ensaio do rollback passa a ser feito **com dados** e **com lápides**; nomes do Prisma alinhados (`map:`, `ON UPDATE CASCADE`);
o ramo da **sessão** do `canAccessOrder` fecha só por cadastro excluído (A-B1); `verifyOrderLookupCode` confere também a foto anonimizada
(A-B2); cobrança **retida órfã** (sem pedido nem sessão) bloqueia pela referência `INFS-<número>-`/`INF-<número>-` (A-B3); a troca da máscara
do `to` na auditoria só nas conversas **do titular** (A-B5); textos da prontidão, do Manual e do R-04 (a lista também no teste trimestral);
R-138 completo. Os testes do `restore.sh` passam a olhar o **código** (sem comentários nem textos de `echo`) e o do trigger, coluna a coluna.
**Ficam** (R-138): restore à mão sem marca (a ideia de comparar a identidade do banco fica para depois), lista plantada num banco restaurado,
o código pelo próprio comando, o registro antigo de troca de dono sem `desdeMensagem` (A-B4: a loja ainda não abriu, não há registro antigo
em produção).

**Autorrevisão desta rodada (Opus, antes do push) e provas:**
- **Prova de mutação** (`docs/evidence/lgpd-l2/mutacao-revisao1.log`): 17 proteções desligadas uma a uma, inclusive a exceção do trigger
  (direto no banco de teste). Na 1ª rodada, **3 escaparam** — testes fracos: o `catch` do apagar mascarava a "queda" (A-M1), só o `ENOENT`
  era testado no armazenamento (A-M1) e a reaplicação do teste da união caía no ramo "sem dados" (B-M1). Reforçados (o estado gravado no
  instante da queda, uma chave que é pasta, e o cadastro restaurado com o e-mail real); repetidas, as 3 falham.
- **Rollback com dados e com lápides** (`docs/evidence/lgpd-l2/rollback-revisao1.log`): rollback sem lápide passa; a migration de novo
  **sobre um banco com dados** (inclusive um cadastro antigo vivo com o domínio anonimizado) entra sem travar, e uma linha nova viva com o
  domínio é recusada; com lápide, o `.down.sql` **recusa**; com `-v lista_salva=1`, apaga; o caminho de volta (`--marcar-restaurado`) traz a
  lápide de volta (e o reapply sem marca ou sem a escolha da pasta é recusado).
- **Lições novas das skills (V-41..V-53, `main` `507844f`):** os testes estáticos do `restore.sh` e do `.down.sql` comparam **trechos** com
  mensagem curta (V-44: um `toMatch` sobre o arquivo o despejaria inteiro no log ao falhar); as regex novas não têm quantificador sobre
  alternativas que se sobrepõem (V-52); os textos do Manual e do R-04 foram conferidos no código (o teste trimestral também usa a lista).
- **Conferido e correto:** a trava dos pedidos (`FOR UPDATE OF o`, em ordem de id) vem depois do cadastro e antes das pré-condições; o
  "Pagar" e o Checkout Pro conferem a lápide **antes** de devolver a tentativa ou a sessão existente; a exportação da lápide pela conta continua
  com as mesmas exportações do `order-access` (guarda do R-71 intacta); cobranças descobertas depois (dinheiro que chega) seguem o R-37
  (exceção visível), sem cobrança nova.

### 14.13 Conferência do delta do #99 (Revisor 2, `cc31ec7`): desenho das correções ANTES do código

As 7 MÉDIAS do §14.12 ficaram fechadas. Sobraram 1 MÉDIA, 1 pedido de registro e baixas. Testes antes: `tests/db/privacy-anonymize-review2.test.ts`
(log `docs/evidence/lgpd-l2/before-revisao2.log`).

| # | Achado | Correção |
|---|---|---|
| **MÉDIA-1** | `--pasta` errada (a raiz privada do servidor, a pasta de cima) fazia todas as chaves darem `ENOENT`: "ausentes", marca fechada e as fotos do titular no disco sem referência | (1) Com alguma lápide da lista com arquivo, a pasta tem de **conter** `private/`; senão, recusa (código 2) sem mudar nada. (2) Lápide com arquivos em que **nenhum** foi apagado e **todos** deram `ENOENT`: os arquivos ficam pendentes, a marca **aberta** e o comando sai com erro ("nenhum dos N arquivos está nesta pasta — é a pasta certa?"), salvo `--confirmo-ausentes` (o backup pode ser anterior às fotos; no `restore.sh`, `CONFIRMO_AUSENTES=1`). No `ops:backup-restore` a pasta é a que o próprio comando acabou de criar: ele confirma os ausentes sozinho. (3) Textos: "a pasta que contém `private/`" |
| **BAIXA-1** | Ciclo de travas raro: a anonimização travava cadastro → pedidos, e o "Pagar"/aprovação tardia trava pedido → (reserva com chave estrangeira para o) cadastro: o Postgres derrubava uma das duas (`40P01`). Resultado seguro, mas sem registro | A anonimização passa a travar na **mesma ordem** do "Pagar": primeiro os **pedidos** (e os orçamentos), depois o **cadastro**, e relê os pedidos já com o cadastro travado (um pedido criado no meio entra na lista e na trava). Sem ciclo no **dinheiro** ("Pagar", aprovação tardia, webhook, estorno); ficam dois ciclos raros e seguros fora dele (conversa nova e código de orçamento, §14.14). Se o banco derrubar a tentativa (`40P01`/`40001`), o comando diz "o banco derrubou esta tentativa por concorrência; nada foi mudado; rode de novo", sem o erro cru. Teste: o "Pagar" segura o pedido e grava a reserva no meio da anonimização; as duas terminam. Registrado no R-138 (item 12) |

**Baixas no mesmo push:**
- `.down.sql`: liga `ON_ERROR_STOP` na 1ª linha (sem ele o `psql` seguia para os `DROP` depois do `RAISE`) e só libera com `lista_salva` **verdadeiro** (`-v lista_salva=0` não libera mais). Ensaio em `rollback-revisao2.log`.
- `--marcar-restaurado` (marca `manual`, o único caminho para um banco que não veio pelos dois restores): antes de aplicar qualquer lápide, roda as **pré-condições** de cada titular que ainda tem dado no banco; com pedido, cobrança ou conversa em aberto, recusa tudo (lista plantada num banco vivo não anonimiza quem tem pedido em aberto). Um titular sem nada em aberto ainda pode ser anonimizado por uma lista plantada: fica no R-138.
- Pagamento × acesso: o pedido de **outra conta viva** cuja foto tem o e-mail anonimizado abre pela sessão (só fecha por cadastro excluído); o pagamento agora recusa com o motivo ("este pedido não pode ser pago pelo site; fale conosco") em vez de "pedido não encontrado". Pedido de cadastro excluído continua "não encontrado".
- Orçamentos do titular travados (`FOR UPDATE`) junto com os pedidos: uma aprovação no meio espera e, depois, já não tem acesso (o e-mail do orçamento mudou).
- Reaplicação: marca de cupom da lista com o **mesmo id** e dados diferentes dos do banco aparece na saída e na auditoria (`marcasDivergentes`), em vez de sumir no `skipDuplicates`.
- `setPrivateFileStorageForTests` recusa em produção, como as outras costuras de teste de dinheiro.
- Teste do A-B2 isolado (código emitido antes, só a foto anonimizada, cadastro vivo) e as corridas exigem `NotFoundError` (um `40P01` não passa mais por "recusado").
- A migration foi **editada no lugar** nesta revisão (sem a chave estrangeira de `coupons`, `CHECK NOT VALID`): um banco de desenvolvimento ou de E2E que aplicou a versão de `7c134d2` tem de ser **recriado**. A loja não abriu e o PR não está na `main`: nenhum banco real a aplicou.

**Fica (R-138):** o `linked` do orçamento convertido para um cadastro excluído (sub: exige a equipe aprovar e converter à mão um orçamento já anonimizado, digitando um e-mail) e as pré-condições lidas sem a trava do pedido (observação órfã, `provider_refund_observations`, troca de estado da sessão: janela de milissegundos, resultado visível).

**Autorrevisão desta rodada (Opus, antes do push):**
- **Achado ao testar e corrigido:** a 1ª versão da MÉDIA-1 acusava "nenhum arquivo na pasta" também numa **reaplicação repetida** (os arquivos
  já tinham sido apagados na rodada anterior). Agora só contam os arquivos ainda **pendentes** na lápide: o que já foi confirmado apagado não
  é esperado na pasta.
- **Prova de mutação** (`docs/evidence/lgpd-l2/mutacao-revisao2.log`): 7 proteções desta rodada desligadas uma a uma — a pasta sem `private/`,
  "nenhum arquivo na pasta", a ordem das travas (com a ordem antiga o teste do "Pagar primeiro" falha), o motivo no pagamento da outra conta,
  o A-B2 isolado, as pré-condições do `--marcar-restaurado` e a marca divergente: todas pegas.
- **Ensaio** do `.down.sql` (`rollback-revisao2.log`): sem `-v ON_ERROR_STOP` e sem `lista_salva`, recusa e **não** chega aos `DROP`;
  `lista_salva=0` recusa; `lista_salva=1` apaga.
- **Conferido (corrigido no §14.14):** a nova ordem de travas (pedidos → orçamentos → cadastro → pedidos de novo) não cria ciclo no dinheiro — o checkout que tinha o
  cadastro em `FOR SHARE` só insere pedido NOVO (sem trava em pedido existente), e o "Pagar" e a aprovação tardia travam pedido antes do
  cadastro, como a anonimização; no `ops:backup-restore` a pasta é a criada pelo próprio comando (`folderTrusted`), então a conferência de
  `private/` e o "nenhum arquivo" ficam com quem digita a pasta (`ops:privacy-reapply`, `restore.sh`).

### 14.14 Conferência do delta 2 do #99 (Revisor 2, `ce228cb`): desenho das correções ANTES do código

A MÉDIA-1 e a BAIXA-1 do §14.13 ficaram fechadas. Testes antes: `tests/db/privacy-anonymize-review3.test.ts` (log
`docs/evidence/lgpd-l2/before-revisao3.log`).

| # | Achado | Correção |
|---|---|---|
| **M-1** | A igualdade "sem diferenciar maiúsculas" do Prisma (`mode: "insensitive"`) vira `ILIKE` **sem escapar** o `_` (e o `%`): **provado por execução** no `before-revisao3.log`. Na anonimização de `a_b@…`, o orçamento de **outra pessoa** (`axb@…`) entrava no titular, era anonimizado e tinha as fotos apagadas — irreversível —, e os códigos e as sessões de consulta dela eram apagados. **O mesmo padrão estava no PR-L1 (já na `main`):** `accountCaseWhere` (`support.service.ts`), o filtro do que a **conta** vê das conversas iniciadas pela loja — usado pela tela do Atendimento **e** pelo arquivo do `ops:privacy-export`. Caso real: a equipe corrige o e-mail de um orçamento de `a_b@…` para `axb@…`; até a próxima mensagem da equipe a conversa continua com a conta `a_b@…`, que (e cujo arquivo "seus dados") via a conversa do orçamento que já é de outra pessoa | Igualdade **exata** sobre o e-mail normalizado nos três pontos da anonimização (`lower(email) = $1` em SQL, sem curinga) e em `accountCaseWhere` (o e-mail da conta é gravado em minúsculas; o do orçamento também, pelo esquema de entrada). O resto das buscas por e-mail do PR-L1 (`quotesForDataSubject`, o cadastro) já era igualdade exata. O SQL espelho (`ACCOUNT_VISIBLE_SQL`) já usava `lower(q.email) = lower(cu.email)`, exato |
| **V-50** | O §14.13 e o R-138 (12) diziam "sem ciclo": a ordem nova tira o ciclo do **dinheiro**, mas restam dois raros e **seguros** fora dele (conversa nova sobre pedido/orçamento; código de acesso de orçamento), que terminam em `40P01` sem efeito parcial | Texto corrigido no §14.13 e no R-138 (12). A troca para `FOR NO KEY UPDATE` fica de fora desta rodada (mexeria no mapa de travas inteiro, já conferido) |

**Baixas no mesmo push:** o `restore.sh` só confirma ausentes com `CONFIRMO_AUSENTES=1` (antes qualquer valor, até `0`, confirmava); o
reconhecimento do `40P01` reaproveita a regra do 2FA (`P2034` do Prisma em consulta de modelo, `meta.code` `40P01`/`55P03`) e é testado
executando; o `ops:backup-restore` avisa quando o pacote não tem `private/` e a lista tem arquivos (os arquivos ficam pendentes); o Manual
(cap. 10) diz o que fazer quando a lista é recusada por pendência que só existe no backup; o teste do pagamento exige a frase própria
("não pode ser pago pelo site"). **Ficam (R-138):** cadastro legado com e-mail em maiúscula (igualdade exata, já existia); pedido ou código de
orçamento enviado durante a anonimização grava depois com o e-mail real (resíduo até a limpeza do PR-L4).

**Autorrevisão desta rodada (Opus, antes do push):** procurei o mesmo padrão (`mode: "insensitive"` sobre e-mail) em todo o `src`: só os três pontos da
anonimização e o `accountCaseWhere`; os outros usos são busca de texto do painel (nome, SKU), sem dado de outra pessoa. As buscas por e-mail do
PR-L1 (`quotesForDataSubject`, cadastro, `listCustomerQuotes`) já eram igualdade exata — o **PR-L1 estava afetado só pelo caminho das conversas**
(`accountCaseWhere`), no caso estreito descrito acima, e esse caminho também valia para a **tela** do Atendimento da conta. Prova de mutação
(`docs/evidence/lgpd-l2/mutacao-revisao3.log`): cada ponto devolvido ao `ILIKE` faz o teste dele falhar. Suítes afetadas em
`after-revisao3.log`.

## 15. PR-L3 (LGPD parte 4): "Seus dados e privacidade" em Minha conta — desenho, impacto e rollback ANTES do código (23/10/2026)

Escrito **antes** do código (regra do `CLAUDE.md`: acesso, autenticação, dados pessoais e migration). Cobre a linha PR-L3 do §6, a D-4
(carência de 7 dias com link para cancelar), o §4.3 (pré-condições na hora da execução) e os requisitos 1–7 do comentário da auditoria do
Google (#100, `6358468592`, "Requisitos para o PR-L3"). A anonimização em si é a do PR-L2 (`executeAnonymization`): **nada de regra nova de
apagar**; este PR só dá ao titular o botão, a carência e a troca de e-mail.

### 15.1 A tela (`/minha-conta/privacidade`, aba "Privacidade" na navegação da conta)

Três quadros, cada um com o seu formulário (`#baixar-dados`, `#trocar-email`, `#excluir-conta`: os E2E miram o formulário e o atributo,
nunca um rótulo repetido — V-29, V-47):

| Quadro | O que faz | Prova pedida |
|---|---|---|
| **Baixar meus dados** | gera na hora o **mesmo** arquivo do `ops:privacy-export` (`buildPrivacyExport` pelo e-mail da conta: a regra "nunca mais generoso que a conta" já mora ali — §13); `.txt` legível ou `.json` completo | a **sessão** (conta com e-mail comprovado: `resolveCustomerSession` já recusa conta não comprovada) |
| **Trocar e-mail** | troca o e-mail da conta (§15.3) | código no e-mail **atual** + código no e-mail **novo** (G-5; requisito 1 da auditoria) |
| **Excluir minha conta** | pede a exclusão com carência de 7 dias (§15.4) | código no e-mail da conta + digitar `EXCLUIR` |

Com uma exclusão **pendente**, a página mostra "Exclusão marcada para dd/mm" e o botão **Cancelar exclusão**; a troca de e-mail fica
bloqueada até a exclusão sair ou ser cancelada.

### 15.2 Baixar meus dados

- POST (rota `/minha-conta/privacidade/baixar`, mesma origem conferida) com a sessão; sem sessão → 401 sem arquivo.
- **A auditoria é gravada ANTES do arquivo** (lição do #94): `privacy.export` com `by: "titular (Minha conta)"`, contagens e a referência HMAC
  do e-mail (nunca o e-mail). Falhou a auditoria → nenhum arquivo.
- **Limite:** 3 por conta em 24 h, contados **na auditoria** (sobrevive a reinício; o limitador em memória é por processo). No teto: "você já
  baixou seus dados 3 vezes hoje".
- **Aviso por e-mail** ("Você baixou os seus dados na Infinity"), sem o arquivo: se a sessão foi roubada, o dono do e-mail fica sabendo.
- Cabeçalhos: `Content-Disposition: attachment`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.

### 15.3 Trocar e-mail

**Passo 1 — pedir.** O cliente digita o e-mail novo. O servidor, sob as travas `privacy_anonymize|<e-mail>` **dos dois endereços em ordem
alfabética** (as mesmas da anonimização) e o cadastro `FOR UPDATE`:
- recusa se: o novo é igual ao atual, tem o domínio anonimizado (o esquema já recusa), a conta tem exclusão pendente, houve troca concluída
  nas últimas 24 h, ou os limites estouraram (por conta: 3 pedidos a cada 15 min; os tetos do R-88 por endereço);
- **R-99/R-104 (requisito 2 da auditoria):** o e-mail novo **não pode existir em nenhuma linha** de `customers` (comprovada, visitante,
  não confirmada ou excluída) **nem em orçamento** (`quotes.email`, igualdade exata — V-55). Se existir, a resposta é a **mesma** ("enviamos
  códigos"), o código para o atual sai igual, mas **nenhum código vai ao novo**: vai um aviso "alguém tentou usar este e-mail numa conta da
  Infinity; nada mudou" (como o `signup_existing`). Assim a conta nunca herda compra sem conta nem orçamento de outra pessoa, e a tela não
  revela se o e-mail tem cadastro;
- grava a troca pendente (`customer_email_changes`: conta, e-mail novo, 15 min) e manda **dois códigos**: `email_change_current` para o atual
  (o texto diz "alguém pediu para trocar o e-mail da sua conta para n•••@…; se não foi você, não informe o código e troque a senha" — é o
  aviso no antigo) e `email_change_new` para o novo. Os dois presos à **sessão** (SHA-256 do token no HMAC do código) e com todas as regras
  do R-88.

**Passo 2 — confirmar** (os dois códigos). Cada código é consumido na sua transação (a tentativa errada persiste). Depois, numa transação
só, sob as mesmas travas: reconfere tudo do passo 1 (o novo continua livre; nenhuma exclusão pendente; a troca pendente é desta conta, não
venceu e é a mais recente) e então:
- `customers.email` = novo; `pending_signup_*` nulo;
- **requisito 5 da auditoria (o rastro do e-mail antigo):** os orçamentos **da conta** com o e-mail antigo (`customer_id` = a conta **e**
  e-mail exato = antigo) e a **foto dos pedidos da conta** (`customer_id` = a conta e `customer_snapshot.email` exato = antigo) passam para o
  novo. Assim a anonimização futura (que procura pelo e-mail ATUAL + `customer_id`) acha tudo, os avisos de pedido vão para o e-mail novo e o
  "Meus pedidos" pelo e-mail antigo deixa de abrir os pedidos da conta (o endereço antigo pode ter mudado de dono). **A foto do pedido muda só
  no e-mail**, pelo próprio titular e com prova dos dois endereços (nome, documento e endereço da foto ficam: guarda fiscal). Pedido de
  **outro** cadastro com a foto do e-mail antigo (compra sem conta de outra pessoa, R-87) **não** muda;
- códigos e sessões de consulta de orçamento do e-mail **antigo** apagados; **todas as outras sessões da conta revogadas** (fica só esta);
- auditoria `customer.email_changed` com as referências HMAC dos dois e-mails (rótulo próprio) e as contagens — nunca os e-mails;
- a troca fica "concluída" com um **token de "não fui eu"** (SHA-256 no banco) válido por **7 dias**; o e-mail antigo fica guardado nessa linha
  **só** durante esses 7 dias (é o que permite desfazer) e é apagado pelo job depois do prazo (ou na anonimização).

Depois do commit: e-mail ao **antigo** ("o e-mail da sua conta foi trocado para n•••@…; não foi você? [Não fui eu]") e ao **novo** ("e-mail
trocado").

**"Não fui eu"** (`/conta/nao-fui-eu`, link do e-mail antigo): a página mostra um botão (o GET não muda nada — leitor de e-mail que abre
links não desfaz nada). O POST, sob as travas dos dois e-mails e o cadastro `FOR UPDATE`, com o token válido e ainda não usado:
- se o e-mail antigo continua livre: volta o e-mail, os orçamentos e as fotos de pedido que foram para o novo voltam ao antigo, **todas** as
  sessões são revogadas e a **senha é apagada** (quem trocou pode tê-la; o dono cria outra pelo "esqueci minha senha", que exige o e-mail);
  auditoria `customer.email_change_reverted`; e-mail ao antigo "desfizemos a troca; crie uma nova senha";
- se o antigo já foi ocupado (uma compra sem conta criou outra linha com ele): não desfaz; **revoga todas as sessões**, marca a troca como
  "contestada" e avisa o dono (e-mail de aviso da loja, sem dado pessoal) — o atendimento resolve com o titular.

**Conta criada pelo Google (requisitos 6 e 7 da auditoria):** a conta pode não ter senha; a prova é sempre o código nos e-mails (a sessão
sozinha nunca troca e-mail — requisito 1). A tela avisa: "depois da troca, entrar com o Google usando o e-mail ANTIGO cria uma conta nova,
vazia; use o e-mail novo (se for de uma conta Google) ou crie uma senha". Durante a carência de uma exclusão, entrar pelo Google não cancela
nem duplica nada (a linha é a mesma).

### 15.4 Excluir minha conta (D-4: carência de 7 dias)

**Pedir.** (1) O cliente lê o que é apagado e o que fica guardado (pedidos e notas por 5 anos — D-3) e clica "Enviar código". O servidor
roda as **pré-condições do §14.3** (`anonymizationBlockers`, as mesmas do comando) já aqui: se alguma bloqueia, não emite código e mostra
uma mensagem **genérica** ("ainda há pedido, pagamento, devolução ou conversa em andamento; quando tudo terminar — e 7 dias depois da
entrega —, você pode pedir de novo"), sem números de pedidos que podem ser de outra pessoa (R-87). (2) Código `account_delete` no e-mail
da conta, preso à sessão. (3) Código + digitar `EXCLUIR` → numa transação, com o cadastro `FOR UPDATE`: cria a exclusão **pendente**
(`account_deletion_requests`: conta, pedida em, executar depois de = +7 dias, SHA-256 do token de cancelar), no máximo **uma pendente por
conta** (índice único parcial: clique duplo e duas abas viram uma só), auditoria `privacy.deletion.requested` sem dado pessoal. Depois do
commit: e-mail "pedido de exclusão recebido" com a data e o **link para cancelar** (`/conta/cancelar-exclusao`), que funciona sem entrar na
conta (D-4).

**Cancelar.** Na conta (botão, com a sessão) ou pelo link (página com botão; o GET não muda nada). Marca "cancelada", auditoria
`privacy.deletion.cancelled` (`via: conta|link`). O token vale só enquanto a exclusão está pendente.

**Durante a carência:** a conta funciona normalmente (comprar, pós-venda, conversar). Nada disso cancela a exclusão: a **execução** reconfere
tudo. A troca de e-mail fica bloqueada.

**Executar** (job `privacy-deletions`, a cada hora, trava própria do runner, no máximo 10 por rodada, `FOR UPDATE SKIP LOCKED`): para cada
pendente vencida, lê o e-mail ATUAL da conta e chama **o mesmo** `executeAnonymization` do PR-L2 (operador `titular (Minha conta)`, pedido
`conta:<8 primeiros do id>`, identidade `codigo-no-email-cadastrado`, `via: conta`), que trava, **reconfere o §14.3 na hora** e anonimiza.
A exclusão vira "concluída" **dentro da mesma transação** da anonimização (gancho novo `alsoInTx`): uma queda entre os dois não deixa a
exclusão pendente para sempre nem a roda duas vezes.
- **Concluída:** e-mail "exclusão concluída" ao endereço lido **antes** (o único momento em que ele ainda existe; se a queda vier entre o
  commit e o envio, o e-mail se perde — fica escrito); exporta a lista de fora (`exportTombstones`); se não der, a prontidão já bloqueia
  (`PRIVACY_TOMBSTONES`).
- **Bloqueada** (o §14.3 recusou na hora): a exclusão fica "bloqueada" com os motivos (só números de pedido/conversa, como a auditoria do
  L2), **e-mail ao cliente** ("não conseguimos concluir porque há pedido/pagamento/conversa em andamento; quando terminar, peça de novo") e
  **aviso ao dono** pelo e-mail de avisos da loja (`notifications.owner_email`), sem dado pessoal. Nunca vira "concluída" por tempo. O cliente
  pode pedir de novo depois.
- **Já anonimizada** (o dono rodou o comando no meio) ou conta sumida: "concluída", sem e-mail (o endereço já não existe).

### 15.5 Migration `20261028210500_privacy_account` (e rollback ensaiado)

- `account_deletion_requests` e `customer_email_changes` (novas). Sem dado pessoal, exceto `customer_email_changes.new_email` (até concluir
  ou vencer: é o destino do código) e `old_email` (só nos 7 dias do "não fui eu").
- As listas fechadas de finalidade (`customer_access_codes` e `access_code_failures`) ganham `account_delete`, `email_change_current` e
  `email_change_new` — e `login` (do PR do Google M-1, `20261028210000`, que entra antes; repetir aqui não faz mal).
- A anonimização (L2) passa a apagar as `customer_email_changes` da conta (o e-mail antigo e o novo saem junto) e a cancelar uma exclusão
  pendente da conta, se o dono anonimizar pelo comando no meio da carência.
- `tests/db/setup.ts`: as duas tabelas no `truncateAll`.
- Rollback: `docs/rollback/20261028210500_privacy_account.down.sql`, **ensaiado** num `_test` com dados, log em
  `docs/evidence/lgpd-l3/rollback.log`.
- **Coordenação com o PR-L4** (`privacy_requests` no painel, migration `20261028220000`): as exclusões pedidas pela conta ficam na tabela
  própria deste PR (o L4 pode mostrá-las ou espelhá-las no registro). Nenhum arquivo do L4 é tocado; o `runner.ts` ganha uma linha (job novo).

### 15.6 Cenários de falha (cada um com teste)

- **Acesso de outra pessoa:** sessão roubada sem o e-mail → não troca e-mail nem exclui (falta o código); baixar dados → sai o aviso por
  e-mail; código certo de outra sessão → não vale; token de cancelar/"não fui eu" errado ou de outra conta → nada muda.
- **R-99/R-104:** e-mail novo de visitante, de conta não confirmada, de conta excluída, de orçamento sem conta → mesma resposta, nenhum código
  ao novo, nada herdado; a conta só passa os orçamentos e fotos **dela**.
- **Clique duplo / duas abas:** duas exclusões ao mesmo tempo → uma pendente; dois pedidos de troca → só a última troca pendente vale (só o
  último código vale); confirmar duas vezes → a segunda não acha a troca pendente.
- **Concorrência:** compra sem conta com o e-mail novo no meio da troca (ou a compra cria a linha antes e a troca recusa na reconferência, ou a
  compra vem depois e liga à conta já com o e-mail novo); anonimização pelo comando no meio da carência (a exclusão vira concluída sem
  e-mail); job e cancelamento ao mesmo tempo (a linha da exclusão é travada: ou cancela antes, ou o job conclui e o cancelamento responde
  "já concluída").
- **Atraso / resposta perdida:** código vencido → "inválido"; o job que cai depois de anonimizar não roda de novo (a exclusão concluiu na mesma
  transação); recarregar a tela de confirmação não confirma de novo.
- **Dinheiro (§4.3):** pedido pago não entregue, entregue há menos de 7 dias, cobrança desconhecida, estorno em andamento, disputa → o pedido
  de exclusão nem começa; se surgir na carência → a execução recusa, nada é apagado, cliente e dono avisados.
- **Provedor fora:** e-mail que não sai não muda o resultado (a troca e a exclusão ficam gravadas; o código pode ser pedido de novo); destino
  do backup fora → a prontidão bloqueia até a lista de fora ser gravada.

### 15.7 Impacto e rollback

- **Arquivos:** `src/modules/privacy/` (`privacy-account.service.ts` novo: baixar, excluir, cancelar, executar; `email-change.service.ts` novo),
  `privacy-anonymize.service.ts` (gancho `alsoInTx`, `via`, e as duas tabelas novas), `customer-auth.service.ts` (finalidades novas e o vínculo
  do código à sessão), `notifications.service.ts` (e-mails novos), `owner-notices.ts` (aviso de exclusão bloqueada), `src/jobs/` (job novo +
  uma linha no `runner.ts`), telas `minha-conta/privacidade`, `conta/cancelar-exclusao`, `conta/nao-fui-eu`, a navegação da conta, migration +
  rollback, documentos.
- **Telas e e-mails novos** → capturas em `coordenacao\capturas\lgpd-l3` (claro/escuro, computador/celular), LEIA-ME conferido contra cada
  imagem (V-40), para o "sim" do dono.
- **Dados:** nada muda até um cliente usar a tela. A migration só cria tabelas e amplia duas listas.
- **Rollback do código:** reverter o PR tira os botões e o job. **Exclusões pendentes ficam paradas** (não executam: do lado seguro) e o cliente
  não consegue mais cancelá-las pela tela — antes de reverter, contar as pendentes (`SELECT count(*) FROM account_deletion_requests WHERE
  status = 'pending'`) e avisar quem tiver (ou executar pelo `ops:privacy-anonymize`). Trocas concluídas **não** voltam sozinhas (o "não fui
  eu" para de funcionar).
- **Rollback da migration:** o `.down.sql` (ensaiado). Ele **recusa** se houver exclusão pendente ou troca com "não fui eu" ainda válido, salvo
  `-v confirmo_perda=1`.
- **Política de privacidade:** depois do merge, a seção "Para acrescentar depois" pode ganhar a frase dos botões (baixar, trocar e-mail, excluir
  com 7 dias). O texto é do dono.

### 15.8 Autorrevisão de segurança (Opus, cabeça de atacante, antes de entregar) e o que fica

Roteiros percorridos (`infinity-security-review` §4): sessão roubada (sem o e-mail), CSRF nos botões e no download, link de e-mail aberto por
leitor automático, token de link adivinhado ou reaproveitado, enumeração de e-mail pela troca, troca para e-mail de visitante/orçamento
(herdar dado de outra pessoa), corrida job × cancelamento, corrida troca × compra sem conta, anonimização pelo comando no meio da carência,
banco restaurado de antes da migration, deadlock com o "Pagar".

**Pegos ao escrever o código (antes do 1º teste verde):**
- A **ordem de travas** da troca de e-mail: o `UPDATE` do e-mail (coluna com índice único) pega trava forte no cadastro, que conflitaria com a
  reserva de estoque do "Pagar" (chave estrangeira para o cadastro) — a troca trava pedidos → orçamentos → cadastro, a mesma ordem da
  anonimização (§14.13), nunca cadastro → pedidos.
- O **job** não pode segurar a linha da exclusão numa transação de fora enquanto chama a anonimização (que a atualiza): travaria nela mesma. A
  conferência "ainda pendente" é o `guard`, **dentro** da transação da anonimização, já com o titular travado.
- A **reaplicação** num banco restaurado de antes desta migration não tem as tabelas novas: `applyAnonymization` confere `to_regclass` antes.

**Achado e corrigido na autorrevisão (depois dos testes verdes):**
- Download com auditoria que falha (ou banco fora) virava 500: agora volta à página com "não foi possível gerar o arquivo agora".
- Textos dos e-mails de código: a frase "não informe este código… e troque sua senha" caía na regra do teste "pede dado sensível"; reescrita
  ("ignore este código… e troque a senha").

**Prova de mutação** (`docs/evidence/lgpd-l3/mutacao.log`): 10 proteções desligadas uma a uma (o `guard`, a pré-condição no pedido, o limite de
3 downloads, o e-mail novo já usado, o rastro só da conta, o código preso à sessão — emitir e conferir —, a senha apagada no "não fui eu", a
anonimização apagando as trocas, as sessões de fora na troca): **as 10 pegas**. Rollback ensaiado com dados (`rollback.log`): recusa com exclusão
pendente ou "não fui eu" válido, inclusive com `confirmo_perda=0`; com `=1` apaga e volta as listas; a migration volta por cima.

**Ficam (riscos residuais, registrados como R-140 — número reservado pela coordenação):**
1. Os tokens de "cancelar" e "não fui eu" vão na **URL** do e-mail (como todo link de e-mail): podem ficar em log de proxy. A página não manda
   Referer (`no-referrer`), o GET não muda nada, o token tem 256 bits, vale só enquanto a exclusão está pendente / 7 dias, e o "não fui eu" só
   desfaz para o e-mail antigo (quem tem o link já tem a caixa antiga).
2. O e-mail **"exclusão concluída"** se perde se o processo cair entre o commit da anonimização e o envio (o endereço já não existe depois).
3. **Oráculo pequeno de tempo** na troca de e-mail (um código a mais quando o novo está livre) — mesma classe do R-95. A resposta e a tela são iguais.
4. **"Não fui eu" contestado** (o e-mail antigo foi ocupado por uma compra sem conta nesses dias): resolvido à mão pelo atendimento, com aviso ao dono.
5. Uma compra **sem conta de outra pessoa** feita com o e-mail da conta (R-87) fica na mesma linha; na troca, o e-mail da foto dela também
   passa para o novo (o dono do e-mail é o titular).
6. Se a lista de fora não puder ser gravada depois de uma exclusão pelo job, a prontidão já bloqueia (`PRIVACY_TOMBSTONES`), mas ninguém é avisado
   na hora: o técnico vê na prontidão.

### 15.9 Revisão do #103 (`0d54d16`, comentário 6362086644): desenho das correções ANTES do código

Veredito: CORREÇÃO OBRIGATÓRIA (2 ALTAS, 5 MÉDIAS). Decisões da coordenação, do lado seguro, aplicadas aqui. Testes antes em
`tests/db/lgpd-l3-review.test.ts` (log `docs/evidence/lgpd-l3/before-revisao1.log`). A branch passou a conter o #101 (merge `1782939`): a ordem
de merge obrigatória é **#101 → #103 → #102**.

| # | Achado | Correção |
|---|---|---|
| **ALTA-1** | "Baixar meus dados" entregava o arquivo do comando (CPF/CNPJ completo, razão social, anotações e mensagens internas), na hora, sem leitura humana e só com a sessão | O arquivo **da conta** traz só o que a conta mostra: CPF/CNPJ só com o final, sem razão social, sem anotação interna de pedido e de pós-venda, sem o texto livre do pós-venda e sem mensagem interna de conversa (`buildPrivacyExport(…, { view: "account" })`; o comando continua com o arquivo completo). Antes de baixar, **código no e-mail**, preso à sessão (finalidade nova `data_export`, uso único: um código = um arquivo). A tela e o arquivo dizem que o arquivo completo (documento inteiro e anotações da equipe) é pedido pelo atendimento, que o lê antes de enviar |
| **ALTA-2** | Com o e-mail novo ocupado, nenhuma troca pendente era gravada: a tela do passo 2 mostrava "o e-mail novo" (e não `m***@…`) e, ao recarregar, voltava ao passo 1 — e o código novo errado só chegava a "bloqueado" com o e-mail livre | A troca pendente é gravada **nos dois casos** (o e-mail novo fica nela; ocupado = nenhum código vai a ele, só o aviso). `pendingEmailChange` e a tela são **iguais**; o confirmar consome o código do atual **e** o do novo nos dois casos (a tentativa errada conta igual); a reconferência sob as travas recusa o ocupado. Teste: as duas respostas, a troca pendente e a tela (o passo e o alvo mascarado) comparadas |
| **M-1** | O "não fui eu" não cancelava uma exclusão pendente (invasor troca o e-mail, pede a exclusão; a vítima desfaz a troca e perde a conta em 7 dias) | O desfazer **cancela a exclusão pendente** na mesma transação (`cancelled_via = link`, auditoria) e o e-mail "exclusão cancelada" (B-A3) avisa o titular, além do de "troca desfeita" |
| **M-2** | Uma exceção numa exclusão parava a rodada (e a exportação da lista de fora e a purga) | `try/catch` por linha (o erro é registrado só pelo nome e a linha fica pendente para a próxima rodada), a exportação no `finally`, a purga das trocas depois, no mesmo job (passa a rodar mesmo com falha na rodada: §15.10) |
| **M-3** | Os códigos de sessão dividiam o teto de 20 emissões/24 h com o "esqueci minha senha" | Grupos separados (feito no merge): conta (`verify_email`, `password_reset`, `login`) × sessão (`account_delete`, `email_change_*`, `data_export`). O aviso "e-mail já usado" passa a ter limite por destino (3 por 24 h, por processo) |
| **M-4** | O desfazer avisava só o e-mail antigo | Avisa também o e-mail **novo** ("a troca para este endereço foi desfeita") e o **dono** (aviso sem dado pessoal). Desfazer automático × revisão humana fica para o dono decidir; hoje é automático (como estava) |
| **M-5** | Orçamento pedido **sem conta** (`customer_id` nulo) com o e-mail antigo ficava para trás (a exclusão não o achava depois) | A troca move também os orçamentos com `customer_id` nulo e o e-mail antigo exato; o desfazer devolve só os da conta (um orçamento sem conta do e-mail novo, de quem tem a caixa nova, fica — lado seguro; corrigido na §15.10) |

**Baixas da mesma rodada:**
- **B-A1:** `not_found`/`already` só concluem a exclusão se o cadastro da exclusão estiver de fato excluído; senão, fica "bloqueada" e o dono é avisado.
- **B-A3:** cancelar a exclusão (conta, link ou "não fui eu") manda um e-mail "exclusão cancelada" ao e-mail da conta.
- **B-A5:** a data da exclusão e a escolha das vencidas usam o relógio do **banco** (`now()`), não o do app.
- **B-B1:** `P2002` (o índice único do e-mail) no meio da troca ou do desfazer vira "indisponível"/"contestada", nunca erro 500 (teste com uma compra sem conta criando a linha no meio).
- **B-B3:** os códigos da troca ficam presos à **troca** (o id dela entra no comprovante do código, com a sessão): o código de uma aba velha não confirma a troca pedida na outra.
- **B-4 (textos, V-50):** a tela e os e-mails diziam que a exclusão "espera tudo terminar" (o código recusa) e que "apagamos o CPF/CNPJ" (ele fica nos pedidos guardados): corrigidos.
- **B-B5:** o aviso sobre o Google aparece para todos na troca de e-mail (antes, só para conta sem senha).
- Teste de que **todo valor de `PURPOSES`** está nas listas fechadas de `customer_access_codes` e de `access_code_failures` (lê o `CHECK` do banco).
- A migration `20261028210500` foi **editada no lugar** (acrescenta `data_export` às duas listas; o `.down.sql` também): ela não está na `main` nem em banco real; um banco de teste que a aplicou tem de ser recriado.

**Ficam para o dono decidir (sem registro aqui):** desfazer automático × revisão humana no "não fui eu"; recusar × esperar quando há algo em
andamento na exclusão (hoje recusa e o texto diz isso); se as ações da conta entram no registro `privacy_requests` do PR-L4.

**Resultado (depois do código):** a suíte da revisão, a da conta, a do Google M-1 e os textos de e-mail passam
(`docs/evidence/lgpd-l3/after-revisao1.log`). Prova de mutação em `docs/evidence/lgpd-l3/mutacao-revisao1.log`: cada correção desligada
uma por vez faz os testes falharem. Na primeira rodada a B-B1 **escapou** — o gancho do teste criava a linha antes da reconferência, que a
pegava sem passar pelo índice único; o gancho foi para logo antes do `UPDATE` (a janela real da corrida) e a B-B1 passou a ser pega. O
teste da M-3 (cotas separadas) foi escrito junto com o código do merge, não antes: a mutação prova que ele falha sem a separação.

### 15.10 Revisão do delta do #103 (`f71d59a`, comentário 6366557509): desenho da correção ANTES do código

Veredito: CORREÇÃO OBRIGATÓRIA (1 MÉDIA). As duas ALTAS ficaram fechadas. Decisões da coordenação aplicadas aqui; testes antes em
`tests/db/lgpd-l3-review2.test.ts` (log `docs/evidence/lgpd-l3/before-revisao2.log`).

**MÉDIA-1 — "não fui eu" CONTESTADO deixava a exclusão do invasor correr.** Ataque: sessão roubada troca o e-mail para o do invasor → pede a
exclusão (o código vai ao e-mail dele) → alguém ocupa o e-mail antigo sem login (cadastro, compra sem conta, Google com Gmail) → a vítima
clica "Não fui eu", que cai em "contestada" e não tocava na exclusão → a conta seria anonimizada em 7 dias. Correção (lado seguro):

1. **`contest()` cancela a exclusão pendente**, na mesma transação, com auditoria (`privacy.deletion.cancelled`, via `nao_fui_eu`), e o aviso
   ao dono ("troca contestada") diz que uma exclusão pendente, se havia, foi cancelada. Nenhum e-mail ao endereço atual da conta (pode ser o
   do invasor); a tela do link diz o que aconteceu.
2. **Troca de e-mail "aberta" segura a exclusão.** Aberta = `done` com o "não fui eu" ainda valendo (`revert_until > agora` e o e-mail antigo
   guardado) **ou** `contested` com o e-mail antigo ainda guardado (até o atendimento resolver; a purga o apaga 30 dias depois do prazo do
   link). Com troca aberta: **pedir** a exclusão (`requestDeletionCode`) e **confirmar** (`confirmDeletion`, conferido de novo dentro da
   transação, depois da trava do cadastro — a mesma trava da troca e do desfazer) são recusados com motivo próprio (`recent_change`) e uma
   mensagem própria na tela: "Seu e-mail foi trocado há pouco. Por segurança, a exclusão só pode ser pedida 7 dias depois da troca. Se
   precisar antes, fale com o nosso atendimento."
3. **A mesma regra no `guard` do job**: na hora de executar, troca aberta → a exclusão fica **bloqueada** (motivo registrado) e o dono é
   avisado; nenhum e-mail ao endereço atual (o texto de "bloqueada" fala de pedido/pagamento em andamento, que não é o caso).
4. **A espera de 24 h entre trocas conta também a `contested`** (contestar não abre caminho para trocar de novo na hora).
5. Testes: troca → exclusão pedida → `signUp` com o e-mail antigo → "não fui eu" ⇒ "contestada" **e nenhuma exclusão pendente**; pedir e
   confirmar a exclusão com troca aberta (`done` no prazo e `contested`) ⇒ recusado; o job com troca aberta ⇒ bloqueada; a espera de 24 h
   depois de uma contestada; e (B-8) o e-mail antigo ocupado **no meio** do desfazer (índice único) ⇒ contestada e a exclusão cancelada.

**Texto da página do link (V-40/V-50):** a lista diz agora "se alguém pediu a exclusão da conta, o pedido é cancelado (também quando não der
para desfazer a troca sozinho)", o que vale nos dois ramos; a mensagem do ramo contestado diz que a exclusão pendente, se havia, foi cancelada.

**Baixas da mesma rodada:**
- **B-1 (tempo da ALTA-2):** o código ao e-mail novo livre sai sem a resposta esperar por ele (como o aviso "já usado" no ocupado); nenhum
  código de mentira é emitido.
- **B-4:** a purga das trocas passa a rodar mesmo se a rodada de exclusões falhar (`finally` no job); o lote de 10 que falha sempre fica
  registrado no R-140 como resíduo.
- **B-5:** o `.down.sql` também recusa com troca **contestada** que ainda guarda o e-mail antigo.
- **B-6:** os e-mails de código `account_delete`, `email_change_current` e `data_export` ganham o aviso "se alguém pedir este código a você, é
  golpe"; o e-mail ao endereço ANTIGO depois da troca diz para não criar conta nem comprar com ele antes de usar o "Não fui eu".
- **B-7:** o §15.9 dizia que o desfazer devolve orçamentos "da conta ou sem conta"; o código devolve só os da conta (lado seguro) — corrigido.
- **B-2, B-3, B-9:** ficam no R-140 (negação de serviço resolvida por `ops:unlock-codes`; limite do aviso em memória).

Muda tela e e-mail: capturas refeitas **só** do que mudou (a página do link, a mensagem nova da exclusão e os e-mails 40, 44, 47, 52, 53),
com o LEIA-ME conferido contra cada imagem.

**Resultado (depois do código):** `docs/evidence/lgpd-l3/after-revisao2.log` (revisão 2, revisão 1, conta e textos de e-mail verdes);
`mutacao-revisao2.log` — as 6 proteções novas desligadas uma por vez, **6 pegas**; `rollback-revisao2.log` — o `.down.sql` recusa com troca
contestada. O teste M-1 da revisão 1 passou a gravar a exclusão pendente direto (a tela agora a recusa com a troca aberta): o desfazer a
cancela mesmo assim. O B-1 segue o padrão do código de orçamento (`settleEmailChangeIssuesForTests`, só para os testes). Novo aviso ao
dono `deletion_held` (exclusão segura por troca aberta: nenhum e-mail ao cliente, porque o endereço atual pode ser de quem trocou).


## Armazenamento do navegador sem dado pessoal: aviso de compra em quantidade (Arq 44, 06/12/2026)

O X do balão de compra em quantidade grava **uma chave** em `sessionStorage`: `infinity.wa-note` = `closed`. Não é cookie, não identifica a pessoa, não vai ao servidor e acaba quando a aba fecha. Não exige consentimento (funcional); fica registrada aqui para transparência. Ver `docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md` §3.1.
