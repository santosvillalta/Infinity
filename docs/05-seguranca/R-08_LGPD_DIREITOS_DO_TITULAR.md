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
| Google (login com Google, se ligado) | o Google **envia** nome e e-mail | controlador próprio | sim |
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
| E-mails do pedido (estorno, cancelamento, devolução) vão para o e-mail da foto | `notifications.service.ts` | Com o e-mail anonimizado não saem mais. **Decidir** se um aviso de **dinheiro** (estorno) depois da exclusão vai para algum lugar (D-9). |
| Lista de orçamentos pelo e-mail da sessão ou da conta, **inclusive os que viraram pedido** | `quotes.service.ts` (`listCustomerQuotes`) | Anonimizar o e-mail de **todos** os orçamentos do titular, ou tirá-los da listagem. |
| Sessão de consulta de orçamento (24 h) | `quote_viewer_sessions` | Apagar as do e-mail. |
| Conversa do orçamento muda de dono pelo e-mail **atual**, com o histórico antigo | `support.service.ts` (`relinked`), `staff-target.ts` (`staffTargetForEntity`) | Respeitar a lápide: não religar o caso nem criar visitante. |
| Checkout sem sessão e pedido de orçamento ligam ao registro pelo e-mail sem olhar `deletedAt` | `checkout.service.ts` (`upsertCustomer`) | Com o e-mail anonimizado, o e-mail real fica livre e cria um registro novo. Conferir que nada mais procura pelo e-mail antigo. |

### 4.3 Pré-condições (do lado seguro; com o estado que existe no código)

A exclusão é **recusada**, com o motivo e sem apagar nada, e o pedido fica registrado para ser refeito, quando houver:

- pagamento em criação ou com resultado **desconhecido** (`payments.creation_status`, `checkout_sessions.state`), estorno em
  andamento ou desconhecido (`payment_refunds.status`) ou exceção de pagamento aberta (`payment_exceptions.status`);
- pós-venda, devolução ou atendimento **abertos** (`after_sales_requests.status`, `return_cases.status`, `support_cases.status`);
- pedido pago e **não entregue**, ou entregue há menos de **7 dias** (arrependimento; `config/after-sales.ts`). **"Prazo de
  troca" não existe no código**: só se usar como trava depois de definido (D-13);
- pagamento com **cartão** nos últimos **N dias** (janela de contestação; não existe no código; D-10).

**Pedido aguardando pagamento:** `awaiting_payment` **nunca é cancelado sozinho** (expira a reserva de estoque, não o pedido).
Se ele bloqueasse, a exclusão ficaria bloqueada **para sempre**. Proposta: pedido aguardando pagamento **sem cobrança em
andamento** e já fora do prazo da reserva **não bloqueia** e fica trancado como os outros. Com cobrança em andamento, bloqueia
(D-13).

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
| **PR-L0** | Política de privacidade (texto) + canal no rodapé + modelo do registro de incidentes | configuração da loja (texto do dono) e docs | **sim** |
| **PR-L0b** | Só o e-mail **mascarado** em `after.to` de `email.sent.*` daqui para a frente (G-16) | `notifications.service.ts` (sem mudar o que é lido como prova) | não |
| **PR-L1** | `ops:privacy-export` (só leitura), com operador | `src/modules/privacy/` novo, script | não |
| **PR-L2** | `ops:privacy-anonymize`; lápide (banco, arquivos e lista de fora); fechar os acessos do §4.2; pré-condições do §4.3; token aleatório e domínio recusado; marca do cupom; reaplicação nos **dois** restores; trava na prontidão | `customers`, `orders` (foto do e-mail), `order-access`, `customer-auth`, `quotes`, `support` (`staffTargetForEntity`), `notifications`, `coupons`, backup/restore, **migrations**: `privacy_tombstones` e a exceção estreita no trigger de `support_messages` | não |
| **PR-L3** | Minha conta: "Seus dados e privacidade" (baixar dados, excluir com carência, trocar e-mail) | storefront, e-mails novos | **sim** |
| **PR-L4** | Job de guarda (§4.7) + `privacy_requests` no painel + teto de retenção do backup (G-18) | jobs, painel, prontidão, migration | **sim** |

PR-L2 e PR-L4 mexem com **pedido, dinheiro e acesso**: passam por `infinity-reviewer`, `infinity-financial-review` e
`infinity-security-review`, com ensaio do rollback das migrations num `_test`.

## 7. Roteiro da política de privacidade (o texto final é do dono com o advogado)

Quem é a loja (razão social, CNPJ, contato) · quais dados e de onde vêm (§2.1) · para que serve cada um e a base legal (§1) · com
quem compartilha e se sai do Brasil (§2.4, **com a IA e o que vai para ela**) · cookies (sessão, carrinho, analytics próprio com
opt-out por GPC/DNT) · por quanto tempo guarda (§4.7; o prazo do backup **só** se travado, G-18) · direitos e **como pedir**
(canal, prazo de 15 dias, gratuito) · segurança (em linhas gerais) · incidentes (como avisa) · mudanças na política (versão e
data). **Não prometer o que o sistema não faz** (lição R-90/R-101): enquanto não houver o botão, a política diz "peça pelo canal".

## 8. Decisões do dono (cada uma precisa do seu "sim")

Para cada decisão: a pergunta, as opções com o que acontece em cada uma, a recomendação e **quem precisa confirmar**.

| # | A pergunta | Se "sim" / opção A | Se "não" / opção B | Recomendação | Quem confirma |
|---|---|---|---|---|---|
| **D-1** | Quem escreve o texto da política de privacidade? | Você, com o advogado, a partir do §7. A loja só abre depois que o texto estiver publicado | — (não é sim/não: sem o texto, a loja não abre) | com o advogado | **advogado** + você |
| **D-2** | Por onde o cliente pede os dados dele? | E-mail da loja + assunto "Privacidade" no atendimento: um lugar só para você olhar | Um e-mail só para privacidade: mais organizado, mas é mais uma caixa para vigiar | e-mail da loja + assunto | você |
| **D-3** | Por quanto tempo guardar pedido e nota depois da venda? | Até o fim do 5º ano seguinte à venda (venda em 2026 → até 31/12/2031) | Menos: risco com o fisco. Mais: guarda dado sem motivo | 5 anos seguintes | **contador** |
| **D-4** | Quando a pessoa pede para apagar a conta, o site espera 7 dias antes de apagar? | Espera 7 dias: dá para desfazer se a conta foi invadida ou foi engano | Apaga na hora: mais rápido, mas uma conta invadida some sem volta | 7 dias, com link para cancelar (também para quem comprou sem conta) | você |
| **D-5** | Por quanto tempo guardar o IP do login **do painel** (sua equipe)? | 6 meses + 30 dias, depois apaga | Guardar mais: ajuda a investigar invasão antiga, mas guarda mais dado | 6 meses + 30 dias | você (advogado, se D-12 = sim) |
| **D-6** | Por quanto tempo guardar conversas, orçamentos e compradores sem conta? | 2 anos / 12 meses depois de vencer / 6 meses sem compra paga | Mais tempo: ajuda em reclamação antiga, mas guarda mais dado | os da coluna "sim" | você + **advogado** |
| **D-7** | A loja mostra aviso de cookies (banner)? | Não, enquanto só houver cookies próprios e analytics com opt-out | Sim: mais um passo para o cliente | não, por enquanto | **advogado** |
| **D-8** | Quem atende os pedidos de privacidade? | Você mesmo (o nome vai na política) | Alguém da equipe, com acesso só ao necessário | você | você |
| **D-9** (novo) | Depois de apagar a conta, se sair um **estorno** daquele pedido, a pessoa é avisada? | Sim, para o e-mail real **uma única vez**, guardado fora da foto do pedido. Avisa do dinheiro, mas guarda o e-mail mais um tempo | Não: nenhum e-mail sai. A pessoa pode não saber que recebeu o dinheiro de volta | sim, só para aviso de dinheiro | você + **advogado** |
| **D-10** (novo) | Uma compra recente com cartão impede apagar a conta? | Sim, por **N dias** (ex.: 120): protege contra quem apaga a conta antes de contestar a compra | Não: a pessoa apaga quando quiser, mas o fraudador fica com o e-mail livre e o cupom de primeira compra de novo | sim, 120 dias, e marca pseudônima do cupom | você + **advogado** |
| **D-11** (novo) | Qual o prazo máximo dos backups? | Travar em 12 meses (a prontidão bloqueia acima disso) e dizer isso na política | Sem teto: a política não pode prometer prazo | 12 meses travados | você (técnico configura) |
| **D-12** (novo) | O Marco Civil (guardar IP de acesso por 6 meses) vale para a loja, que é MEI? | Sim: o site passa a guardar IP + hora do login de cliente por 6 meses, sob sigilo (G-17) | Não: nada muda (hoje não guarda) | perguntar | **advogado** |
| **D-13** (novo) | O que impede apagar a conta enquanto há pedido? | Pedido pago não entregue, ou entregue há menos de 7 dias (arrependimento). Pedido aguardando pagamento sem cobrança em andamento **não** impede | Incluir um "prazo de troca": precisa definir quantos dias, porque hoje não existe | sim, sem prazo de troca por enquanto | você |
| **D-14** (novo) | Os registros de analytics ligados ao pedido são apagados quando a conta é apagada? | Sim: perde-se esse pedaço da estatística de vendas | Não: ficam até os 13 meses; o número do pedido identifica a pessoa | sim | você |
| **D-15** (novo) | O arquivo "seus dados" inclui as **notas internas** da equipe sobre a pessoa? | Sim: mais completo, mas a equipe precisa escrever sabendo que o cliente pode ler | Não: só o que o cliente vê na conta | perguntar ao advogado; até lá, não | **advogado** |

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
