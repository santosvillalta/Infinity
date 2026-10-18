# "Falar com o cliente" — conversa iniciada pela loja

Pedido do dono (12/10/2026), regras decididas pela coordenação (o dono foi avisado e pode mudar). Toca **acesso e dados
pessoais** → rito completo: este documento (impacto, falhas e rollback) vem **antes** do código; teste antes; revisão
independente; capturas para o "sim" do dono. Risco residual: **R-120**.

## 0. Entrega em duas partes

| Parte | O que entra |
|---|---|
| **1 (este PR)** | o serviço único no módulo `support`; o componente único do painel; **orçamento** e **pedido**; a separação no Atendimento (abas e vínculo); a migration (já com as regras de unicidade das quatro entidades) |
| **2 (PR seguinte — §10)** | solicitação de pós-venda (cancelamento ou devolução) — que já cobre a devolução e o estorno dela; mesmo serviço, mesmo componente, só o vínculo muda |

## 1. O que a equipe vê e faz

- Em cada tela com cliente (parte 1: `/admin/orcamentos/[id]` e `/admin/pedidos/[id]`), o bloco **"Conversa com o
  cliente"**:
  - sem conversa: botão **"Falar com o cliente"** → campo da mensagem + **"O aviso vai para x@y — confira com o cliente."**
    (C1, R-111) + painel de impacto da ação (`support.staff_message` em `config/admin-actions.ts`);
  - com conversa: as mensagens daquela entidade (só dela), o campo para escrever de novo e o link **"Abrir no Atendimento
    #N"** (lá ficam notas internas, responsável, situação).
- **Uma conversa por entidade:** reaproveita a existente; nunca junta dois pedidos/orçamentos no mesmo caso (índice único
  no banco, §4). Um orçamento que virou pedido mantém a conversa no orçamento; o pedido tem a sua, se a equipe abrir.
- Permissões: ver o bloco = `support.read`; escrever = `support.reply`. O e-mail do destino aparece inteiro para quem tem
  `customers.read`; para os demais, mascarado (`m***@exemplo.com`).
- **Nada na conversa altera** orçamento (R-102), pedido, pagamento, estorno, devolução ou estoque — é só texto (regra do
  Atendimento, Etapa 26).
- Bloqueios (o botão não aparece; o motivo, sim): conta do cliente excluída; orçamento com a consulta do site fechada
  (`QUOTE_PUBLIC_ACCESS=closed` — o cliente não teria como abrir; combinar diretamente).

## 2. O que o cliente recebe e como abre

- **E-mail SEM o texto da mensagem** (mesmo motivo do R-111/C1: e-mail digitado errado não entrega o conteúdo):
  - orçamento — assunto "Mensagem da equipe sobre o seu orçamento nº N"; "A equipe que está preparando o seu orçamento nº N
    precisa de mais algumas informações. Toque para ver a mensagem e responder.";
  - pedido — assunto "Mensagem da equipe sobre o seu pedido nº N"; "A equipe da Infinity enviou uma mensagem sobre o seu
    pedido nº N. Toque para ver a mensagem e responder."
  - (parte 2: "sobre a sua solicitação…", "sobre a sua devolução…").
- **Para quem:** orçamento → o e-mail ATUAL do orçamento; pedido → o e-mail do cliente do pedido (o mesmo que o painel
  mostra no aviso C1 — uma função só decide o destino das duas coisas).
- **O link nunca dispensa o código** (nada de link portador):
  - **com conta** (pedido feito com a conta — regra do R-87; orçamento cujo e-mail é o da conta comprovada) → a conversa em
    **Minha conta → Atendimento** (`/minha-conta/suporte/N`);
  - **sem conta** → pedido: "Meus pedidos" com o número preenchido (código por e-mail → página do pedido, R-71); orçamento:
    a consulta do orçamento (`/orcamento?numero=N`, código por e-mail do SEC-01/R-72).
- Na **página do pedido** e na **consulta do orçamento** (as que já exigem o código ou a conta), o bloco **"Conversa com a
  loja"** mostra só a conversa daquela entidade (só mensagens públicas; a equipe aparece como "Equipe Infinity") e o campo
  para responder. O bloco não é recolhível: **qualquer visita** a essas páginas (com o acesso) mostra a conversa e a marca
  como lida — conta como "viu" no §3 (revisão do PR #62, B-4; efeito registrado no R-120). Um scanner de e-mail ou o link do
  aviso sozinhos não marcam (a leitura exige o mesmo acesso da página).
- **Aviso fixo de segurança** (revisão do PR #62, M-3) em toda página de conversa com a loja — o bloco do pedido/orçamento e a
  conversa pela conta: "A Infinity nunca pede senha, código de acesso ou pagamento por aqui. Pagamento, só no checkout do
  site." (fonte única: `STAFF_CONVERSATION_SAFETY_NOTE`, `support-model.ts`). O texto da equipe aparece numa página legítima
  da loja; o aviso tira de quem tomar uma sessão da equipe a chance de usar a página para golpe.
- Na conta, a conversa aparece no Atendimento **só** se o cliente poderia ver a entidade pela conta: pedido feito com a
  conta (R-87: pedido feito sem conta não aparece — abre pela página do pedido, com código) e orçamento com o e-mail atual
  igual ao da conta. Se o e-mail do orçamento mudar depois de aberta a conversa, a próxima mensagem da equipe passa o caso ao
  cliente do e-mail novo (revisão do PR #62, M-1; §4).
- A resposta do cliente aparece no Atendimento (fila "Iniciados pela loja") e no bloco da tela de origem.
- Parte 1: resposta pela página do pedido/orçamento é **só texto** (pela conta continua com anexos, como hoje).

## 3. Limite de e-mails (por conversa)

| Situação quando a equipe escreve | E-mail? |
|---|---|
| Primeira mensagem da equipe na conversa | **sim** |
| O cliente **respondeu** depois do último aviso ("a contagem recomeça") | **sim** |
| O cliente não viu nem respondeu desde o último aviso e já passaram **12 h** desde ele | **sim** |
| O cliente não viu nem respondeu e o último aviso tem menos de 12 h (mensagens em sequência) | não |
| O cliente **viu** a conversa depois do último aviso, mas não respondeu | não — a nova mensagem aparece na conversa que ele já abriu (**regra literal mantida** pela coordenação em 15/10; vai ao dono junto com as capturas — ele pode pedir aviso também nesse caso) |

- "Viu" = abriu a conversa no Atendimento da conta **ou visitou a página do pedido/orçamento** (o bloco aparece aberto) — o
  marcador de leitura que o Atendimento já tem (`customer_last_read_at`). Efeito da leitura literal: depois de o cliente abrir a
  página do pedido por qualquer motivo, nenhuma mensagem seguinte gera e-mail até ele responder (decisão do dono pendente,
  R-120).
- Caso de orçamento que passou ao cliente de um e-mail novo (M-1): a próxima mensagem **avisa** — é o primeiro aviso a esse
  endereço, e a leitura do cliente anterior não conta como "viu" (o marcador é zerado na troca). "Último aviso" = o último e-mail desta conversa (`notification_deliveries`).
- Decisão numa função PURA (`staffNoticeDecision`), dentro da mesma transação que grava a mensagem (atendimento travado
  com `FOR UPDATE`); o envio vem depois do commit pela fila que já existe (`notification_deliveries` + `retry-notifications`,
  sem duplicar o mesmo aviso).
- As conversas abertas pelos clientes continuam com a regra atual ("sem empilhar").

## 4. Separação no Atendimento e modelo de dados

- `support_cases.origin = 'staff'` = **iniciado pela loja** (hoje: `account`, `order`, `return` = abertos pelos clientes).
- `/admin/atendimento`: abas **"Abertos pelos clientes"** × **"Iniciados pela loja"**; dentro de "Iniciados pela loja",
  filtro por vínculo (Pedidos, Orçamentos; parte 2: Pós-venda, Devoluções). As abas de situação (Precisa responder,
  Aguardando cliente…) continuam dentro de cada uma, com contagens da aba. Cada caso iniciado pela loja mostra o vínculo em
  destaque ("Orçamento #3", "Pedido #8") com link para a tela de origem, também no detalhe do caso.
- Caso iniciado pela loja: assunto gerado no servidor ("Orçamento #3", "Pedido #8"), categoria `other` (orçamento de
  manutenção: `maintenance`), tipo "dúvida"; nasce "aguardando cliente" (a equipe escreveu); a resposta do cliente o leva
  para "precisa responder", como qualquer conversa.
- Cliente do caso: pedido → o cliente do pedido; orçamento → o cliente do **e-mail ATUAL** do orçamento (criado como
  visitante se não existir, como o checkout faz). **M-1 (revisão do PR #62):** se o e-mail do orçamento mudar depois de aberta
  a conversa, a próxima mensagem da equipe passa o caso ao cliente do e-mail novo, na mesma transação e auditado
  (`support.case.customer_relinked`, antes/depois). Até lá, o link do aviso só aponta para a conta se o cliente do caso for o
  do e-mail atual (`staffLinkInAccount`); senão, é o da consulta com código — nunca uma conta que ainda não vê a conversa.
  Hoje o painel não tem tela para trocar o e-mail do orçamento (só a conversão em pedido usa um e-mail digitado, que vai para
  o pedido); a regra cobre correção manual no banco e uma tela futura.
- **Migration `20261028170000_support_staff_conversation`** (aditiva):
  - `origin` aceita `'staff'` (CHECK ampliado);
  - caso da loja tem **no máximo um vínculo raiz** (orçamento OU pedido — CHECK);
  - **índices únicos parciais** — uma conversa da loja por orçamento, por pedido, por solicitação de pós-venda e por
    devolução (os dois últimos já valem para a parte 2).

## 5. Impacto

- **Código:** `src/modules/support/support.service.ts` (serviço único: abrir/reaproveitar, mensagem da equipe, leitura e
  resposta do cliente pela entidade; regra de visibilidade na conta), `support-model.ts` (decisão do aviso),
  `notifications/templates.ts` + `deliveries.service.ts` (e-mail novo, destino e link), componente do painel, blocos nas
  páginas do pedido e do orçamento, rotas de resposta do cliente (pedido: `/pedido/[id]/conversa`; orçamento:
  `/orcamento/conversa` — dentro do caminho do cookie da consulta), lista e detalhe do Atendimento, `config/admin-actions.ts`.
- **Banco:** a migration acima. Nenhuma coluna nova em pedido/orçamento.
- **Telas que mudam (capturas):** painel do orçamento e do pedido (bloco novo), lista do Atendimento (abas/filtro), detalhe
  do caso (vínculo), página do pedido e consulta do orçamento (bloco do cliente), Atendimento da conta, e-mails.
- **Painel de impacto:** o #59 entrou; a action está no registro `ACTION_IMPACT` (`atendimento/staffConversationAction` →
  `support.staff_message`, `config/admin-action-impact.ts`) e o texto da ação (`config/admin-actions.ts`) cita os limites do §6.1.

## 6. Cenários de falha

| Cenário | Resultado |
|---|---|
| Clique duplo / retry / timeout ao enviar (equipe ou cliente) | chave de idempotência por mensagem (`client_key`) — a mesma mensagem, nunca duas |
| Dois atendentes abrem a conversa ao mesmo tempo | índice único por entidade: o segundo reaproveita o caso criado pelo primeiro (P2002 → relê) |
| Provedor de e-mail fora | a mensagem fica gravada; o aviso vira `failed` e o job tenta de novo (sem duplicar) |
| E-mail digitado errado no pedido/orçamento | o e-mail não leva o texto; abrir exige o código enviado a esse e-mail; o painel mostra o destino antes de enviar (C1) — residual no **R-120** |
| Acesso de outra pessoa (sem código/conta, outro pedido/orçamento, número trocado) | recusado: a leitura e a resposta exigem o mesmo acesso da página (cookie assinado do pedido/da consulta ou conta dona); o caso é resolvido no servidor pela entidade, nunca por id vindo do navegador |
| Conta tenta ver conversa de pedido feito sem conta (R-87) | não aparece na conta; só pela página do pedido com código |
| E-mail do orçamento trocado depois de aberta a conversa (M-1) | a próxima mensagem da equipe passa o caso ao cliente do e-mail novo (auditado) e o avisa; a conta nova vê e responde com o próprio nome; a antiga deixa de ver (teste) |
| Aviso na fila e e-mail do orçamento trocado antes da entrega (M-1) | o aviso vai ao e-mail atual com o link da consulta com código, não o da conta (o caso ainda é do cliente antigo) (teste) |
| Sessão da equipe tomada e usada para golpe em massa (M-3) | só o e-mail já ligado à entidade (a entrada recusa destinatário digitado); tetos diários no banco; recusa auditada; aviso fixo de segurança na página do cliente (§6.1) |
| Rollback, ou só reverter o código, com conversas da loja no banco (M-2) | o rollback **recusa** (fail-closed) e manda para o rollback para a frente (§7) — o código anterior mostraria essas conversas na conta |
| Mensagem da equipe em sequência | um aviso (regra do §3) |
| Conversa altera valores/estado? | não: só texto; orçamento, pedido, pagamento, devolução intocados (teste) |
| Legado | casos existentes não mudam (`origin` antigo); nenhum caso antigo vira "da loja" |

### 6.1 Freios contra golpe em nome da Infinity (revisão do PR #62, M-3)

Antes do PR a equipe só **respondia** a conversas abertas pelo cliente; agora pode **iniciar** contato, e cada primeira
mensagem gera um e-mail legítimo da loja com link para o site da loja, onde o texto da equipe aparece. Quem tomar uma sessão
de atendimento poderia escrever "para concluir, pague no Pix X" para centenas de clientes. Freios:

- **Só o e-mail já ligado à entidade:** o destino é sempre o e-mail atual do orçamento ou o do cliente do pedido (uma função
  só, `staffTargetForEntity`); a entrada é estrita e recusa qualquer campo de destinatário (`to`, `email`…) — teste.
- **Tetos em 24 h corridas, contados no BANCO** (valem entre processos e reinícios; `config/support.ts`,
  `staffConversation.limits`): **30 conversas novas por pessoa**, **100 da loja** e **20 mensagens da equipe por conversa**
  (pelo bloco e pela resposta no detalhe do Atendimento; notas internas e mensagens do cliente não contam). A abertura é
  serializada por uma trava curta (duas aberturas ao mesmo tempo não passam juntas do teto). Conversa nova acima do teto é
  recusada antes de criar qualquer coisa (nem o cliente visitante do orçamento). Continua valendo o limite em memória de 120
  ações por 10 min por pessoa.
- **Auditoria:** abrir (`support.case.started_by_staff`) e escrever (`support.staff_message`) registram quem, o vínculo e o
  destino **mascarado** — nunca o texto; a recusa por teto registra `support.staff_conversation.limit_reached` (qual teto, o
  valor), a trilha que o alerta ao dono pode ler (próxima ação no R-120).
- **Aviso fixo de segurança** nas páginas de conversa do cliente (§2).

## 7. Rollback

**O que o código ANTERIOR faz com os dados que este grava** (revisão do PR #62, M-2): ele lista, abre, conta e deixa responder
pela conta usando **só** o `customer_id` do caso. Uma conversa da loja que virasse `account` apareceria na "Minha conta" de quem
a sessão não prova ser o dono — pedido feito sem conta (R-87: a linha de visitante vira conta depois, R-104) e orçamento cujo
e-mail foi trocado ou digitado errado (R-111/R-120). Por isso:

- **Rollback do banco é FAIL-CLOSED:** `docs/rollback/20261028170000_support_staff_conversation.down.sql` trava
  `support_cases` e, se existir alguma conversa `origin = 'staff'`, **recusa** (`RAISE EXCEPTION`) sem mudar nada — mesmo
  padrão do rollback do R-87. Sem conversas da loja, remove os índices e o CHECK novos e devolve o CHECK antigo. Atômico
  (`psql -v ON_ERROR_STOP=1 -f`). **Ensaio** em banco `_test` descartável:
  [`docs/evidence/falar-com-o-cliente/rollback-rehearsal.sh`](../evidence/falar-com-o-cliente/rollback-rehearsal.sh)
  (`rollback-before.log`: o script antigo convertia em silêncio e deixava a conversa visível pela regra antiga; `rollback.log`:
  o novo recusa, e passa depois que o destino das conversas é decidido).
- **Reverter SÓ o código, sem o script, tem o mesmo efeito de exposição** — proibido enquanto houver conversa `staff`.
- **Rollback para a frente** (o caminho com conversas da loja no banco): um commit novo que esconde o bloco "Falar com o
  cliente" do painel e recusa `sendStaffConversationMessage`, **mantendo** a regra de visibilidade da conta
  (`accountCaseWhere`/`ACCOUNT_VISIBLE_SQL`) e as abas do Atendimento. O destino das conversas existentes (exportar, resolver,
  ou mantê-las só no painel) é decisão do dono; só depois o script acima pode rodar.
- **Sem deploy:** não há chave; para parar de abrir conversas, retirar a permissão `support.reply` de quem não deve usar
  (também tira a resposta às conversas abertas pelos clientes — medida de incidente).
- **Incidente** (aviso indevido): os avisos estão em `notification_deliveries` (template `staff_conversation`), as mensagens
  no caso; nada foi alterado em pedido/orçamento.

## 8. Testes (escritos antes do código)

- **Revisão do PR #62 (M-1, M-3) — `tests/db/staff-conversation-review.test.ts`** (antes: 6 de 7 falham): e-mail do orçamento
  trocado depois de aberta → o caso passa ao cliente do e-mail novo (auditado), a conta nova vê e responde com o próprio nome,
  recebe o aviso dentro das 12 h, a antiga não vê; aviso na fila e e-mail trocado antes da entrega → link do código; entrada
  recusa destinatário digitado; tetos por pessoa, da loja e por conversa (recusa auditada, nada gravado nem enviado; fora da
  janela não conta; conversa aberta continua); auditoria com destino mascarado e sem o texto. Unidade:
  `src/modules/support/__tests__/staff-conversation-safety.test.ts` (aviso fixo, fonte única, nas duas páginas).
- **M-2:** ensaio do rollback (§7).

- **Puros:** `staffNoticeDecision` (cada linha do §3, limites de 12 h); assunto/texto do e-mail por vínculo **sem o texto
  da mensagem**; link com conta × sem conta.
- **Banco (`tests/db/staff-conversation.test.ts`):** abrir conversa no orçamento e no pedido (caso `staff`, vínculo certo,
  aviso enfileirado); reaproveitar (duas chamadas, e duas ao mesmo tempo → um caso); mensagens em sequência → um e-mail;
  12 h depois sem leitura → outro; cliente respondeu → aviso de novo; cliente viu → nenhum; **e-mail sem o conteúdo**;
  destino = e-mail atual do orçamento; **acesso sem código recusado** (pedido e orçamento: sem cookie, cookie de outro
  pedido, conta de outra pessoa); com código/conta dona → lê e responde; pedido feito sem conta não aparece na conta;
  resposta do cliente aparece no caso e marca "precisa responder"; nada muda no orçamento/pedido; bloqueios (conta excluída,
  consulta fechada); permissão (`support.reply`); lista do Atendimento separa as abas e filtra por vínculo.
- Capturas (painel, e-mail, tela do cliente, lista do Atendimento com as abas; computador e celular):
  pasta da coordenação `capturas/conversa-orcamento/`.

## 9. Implementação e evidência

- Ordem: este documento (`ab19837`) → testes (`4f7dd98`) → **antes** → código → **depois**
  ([`docs/evidence/falar-com-o-cliente/`](../evidence/falar-com-o-cliente/README.md)).
- Arquivos: `src/modules/support/support.service.ts` (serviço único, visibilidade na conta, fila), `staff-target.ts` (destino C1
  e link), `support-model.ts` (regra do aviso), `notifications/templates.ts` + `deliveries.service.ts` (e-mail),
  `components/admin/staff-conversation.tsx` (bloco único do painel), `components/store/account/entity-conversation.tsx` (bloco do
  cliente), rotas `/pedido/[id]/conversa` e `/orcamento/conversa` (`src/lib/entity-conversation-route.ts`), lista e detalhe do
  Atendimento, migration `20261028170000` + rollback, `config/admin-actions.ts` (`support.staff_message`).
- No detalhe do caso iniciado pela loja: "Iniciada pela loja em …", sem o selo de tipo (Dúvida/Problema/Reclamação, que é do
  cliente) e "Aberta a partir de: Iniciada pela loja — Orçamento #N".

## 10. Parte 2 — pós-venda (cancelamento e devolução)

Escrito **antes** do código da parte 2 (rito completo: acesso e dados pessoais). Primeiro numa branch empilhada sobre a parte 1;
**refeita sobre a `main` com o #62 já integrado** (`claude/staff-conversation-part2-v2`, §10.4). Sem migration nova: os índices únicos
da parte 1 já valem para a pós-venda.

### 10.1 Decisões
- **Âncora = a solicitação de pós-venda** (`after_sales_requests`: cancelamento ou devolução). A devolução (`return_cases`)
  pertence a **uma** solicitação (`after_sales_request_id` único) — a conversa da solicitação cobre também a devolução e o
  estorno dela. **Não** se abre uma segunda conversa para a devolução (o histórico não se parte em dois); o índice único
  "uma conversa da loja por devolução" da migration fica reservado, sem uso.
- **Uma conversa por solicitação**, separada da conversa do pedido (o pedido pode ter a sua). Caso da loja com
  `order_id` (o pedido da solicitação) + `after_sales_request_id`; assunto gerado no servidor: "Cancelamento do pedido #N" /
  "Devolução do pedido #N".
- **Painel:** o mesmo bloco "Conversa com o cliente" em `/admin/pos-venda/[id]` (mesmo componente, mesma ação
  `support.staff_message` do painel de impacto, mesmas permissões).
- **Destino e link = os do pedido da solicitação** (a mesma função do C1): e-mail do cliente do pedido; pela **conta** se o
  pedido foi feito com ela (R-87), senão "Meus pedidos" com o número (código por e-mail → página do pedido).
- **E-mail sem o texto:** assunto "Mensagem da equipe sobre a sua solicitação de cancelamento do pedido nº N" (ou "de
  devolução"); corpo "A equipe da Infinity enviou uma mensagem sobre a sua solicitação de cancelamento do pedido nº N. Toque para
  ver a mensagem e responder." Mesma regra de limite de e-mails (§3).
- **Cliente:** na **página do pedido** (mesmo acesso: cookie assinado do pedido neste navegador ou conta dona), um bloco
  "Conversa com a loja — sua solicitação de cancelamento/devolução" para cada solicitação que tem conversa; resposta pelo
  mesmo endereço do pedido (`/pedido/[id]/conversa`) levando o id da solicitação — o servidor confere que a solicitação é
  **deste** pedido. Com conta: no Atendimento da conta (mesma regra de visibilidade do pedido).
- **Atendimento:** na aba "Iniciados pela loja", o filtro ganha **"Pós-venda"**; o vínculo mostra "Cancelamento do pedido #N"
  / "Devolução do pedido #N" com link para `/admin/pos-venda/[id]`.
- **Nada na conversa altera** a solicitação (situação, versão), a devolução, o estorno ou o estoque — só texto (teste).

### 10.2 Cenários de falha (além do §6)
| Cenário | Resultado |
|---|---|
| Id de solicitação de **outro** pedido no envio do cliente (com o acesso do meu pedido) | "não encontrado": o caso é procurado pela solicitação **e** pelo pedido do acesso |
| Solicitação de pedido feito **sem conta**, vista por quem tem a conta do mesmo e-mail (R-87) | não aparece na conta; só pela página do pedido com código |
| Dois atendentes abrem a conversa da mesma solicitação ao mesmo tempo | índice único (`support_cases_staff_after_sales_uq`): o segundo reaproveita |
| Conversa do pedido × conversa da solicitação | casos diferentes (o filtro do pedido exige `after_sales_request_id` nulo); nenhum se mistura |
| Solicitação concluída/recusada | a conversa continua possível (a equipe pode precisar explicar); nada muda na solicitação |
| Conta do cliente excluída | bloqueado, como na parte 1 |

### 10.3 Impacto e rollback
- Código: `staff-target.ts` (alvo, destino, link e vínculo da solicitação), `support.service.ts` (entidade nova no serviço
  único, conversas da página do pedido), `support-model.ts` (assunto), `templates.ts` (texto do e-mail), `deliveries.service.ts`
  (alvo pelo caso), ação do Atendimento (aceita a solicitação), página `/admin/pos-venda/[id]`, página do pedido e a rota de
  resposta, filtro da lista do Atendimento.
- Rollback: reverter o PR — sem migration; casos já abertos continuam "iniciados pela loja" com o vínculo da solicitação (a
  lista mostra o pedido); o rollback da parte 1 (`docs/rollback/20261028170000_…down.sql`) continua válido.
- Testes (antes do código): abrir/reaproveitar pela solicitação; separada da conversa do pedido; destino e texto do e-mail
  (cancelamento × devolução, sem o texto da mensagem); cliente lê e responde pela página do pedido e é recusado com o pedido
  errado/sem acesso; R-87 na conta; nada muda na solicitação/devolução; filtro "Pós-venda" e vínculo na lista.

### 10.4 Refeita sobre a `main` (17/10)
Os três commits (desenho, testes antes, código) foram reaplicados sobre a `main` `257a31a`, que já tem as correções da revisão do
#62. O que a parte 2 herda delas, sem código novo:
- **M-1** — a conversa abre pela conta só se o cliente do caso for o do e-mail atual (`staffLinkInAccount`); a pós-venda usa o
  cliente do PEDIDO da solicitação, então o link segue a mesma regra do aviso do pedido.
- **M-3** — os tetos diários no banco (conversas novas por pessoa e da loja, mensagens por conversa), a recusa e o destino mascarado
  na auditoria e o aviso fixo "a Infinity nunca pede senha, código de acesso ou pagamento por aqui" valem também para a conversa da
  solicitação (mesmo serviço e mesmo componente; o aviso fixo continua no bloco da página do pedido).
Conflitos resolvidos: o bloco do cliente (`entity-conversation.tsx`) junta o título da solicitação com o aviso fixo do M-3; o aviso por
e-mail (`deliveries.service.ts`) usa o link e a regra de conta do M-1 e o tipo da solicitação. Testes: a parte 2 (9) e a parte 1
(`staff-conversation`, `staff-conversation-review`) verdes sobre a `main`.
### 10.5 Empilhada no PR #68 (17/10, decisão da coordenação)
Para o aviso por e-mail da solicitação já sair no layout e nas regras do #68, a parte 2 foi reaplicada sobre o `claude/email-brand-layout`
(`4171dd2`); a base do PR é o #68 e troca para a `main` quando ele entrar. Nos arquivos de e-mail do #68, **só acréscimos**:
- `templates.ts`: a variante "sobre a sua solicitação de cancelamento/devolução do pedido nº X" em `staffConversationEmail`, sem o texto
  da conversa — o resto (layout da marca, "por que você recebeu", aviso de segurança, link só do site) é o do #68;
- `deliveries.service.ts`: o campo `afterSalesType` ao lado do `brand` sem contatos de Empresa que o #68 já usa (M-3 do #62) — a
  conversa pode falar de estorno, então não leva contatos; a ajuda é a página do pedido (o botão).
- prévias (`scripts/dev/email-previews.ts`, 32 e 33) e o teste das regras de texto do #68 (`email-texts.test.ts`) com a variante nova.
Testes: parte 2 (9), parte 1 (18 + 7), devoluções (20) e os de texto de e-mail verdes sobre o #68 (`docs/evidence/falar-com-o-cliente/parte2-after.log`).

### 10.6 Estorno e dados bancários na conversa (revisão independente do PR #79, M-1; decisão da coordenação, 17/10/2026)
A conversa da solicitação de pós-venda vira o canal natural de falar de **estorno**. Para a pessoa errada (e-mail digitado errado, R-111) ou
para o golpe do "falso reembolso" não encontrarem um roteiro pronto, ficam escritas estas regras (decisão da coordenação, pela delegação do dono):
- **A equipe NÃO coleta dados bancários pela conversa** — chave Pix, conta, CPF para depósito, nem "taxa" ou depósito "para liberar o estorno".
  O estorno volta **pelo mesmo meio de pagamento da compra**; quando o estorno for **manual** (sem gateway para aquele pagamento), ele só vai
  **ao pagador** (titular do pagamento conferido por uma pessoa), **nunca** a uma chave ou conta informada na conversa.
- **O aviso fixo** das telas do cliente (`STAFF_CONVERSATION_SAFETY_NOTE`, fonte única, em todas as páginas de conversa com a loja) agora diz:
  "O estorno volta pelo mesmo meio de pagamento da compra: a Infinity nunca cobra taxa nem pede Pix, depósito ou dados bancários para estornar ou devolver."
- **O e-mail da variante da pós-venda** (`staffConversationEmail`, `kind: "after_sales"`) leva a mesma frase ("Se o assunto for estorno: o estorno volta
  pelo mesmo meio de pagamento da compra, e a Infinity nunca cobra taxa nem pede Pix, depósito ou dados bancários para estornar."). As variantes de
  orçamento e de pedido não falam de estorno (teste).
- **Testes:** `staff-conversation-safety.test.ts` (o aviso fixo), `email-texts.test.ts` (o e-mail, e que só a pós-venda fala de estorno) e
  `email-single-layout.test.ts` (B-2: a prévia 32 usa o link real `/meus-pedidos?numero=N`, nunca `/pedido/N`) — falhavam antes
  (`docs/evidence/falar-com-o-cliente/parte2-texto-before.log`) e passam depois (`parte2-texto-after.log`).
- **Rollback:** reverter o commit (só texto: o aviso volta à frase antiga e o e-mail perde o parágrafo); sem migration.
- **Regra para a equipe (processo, não código):** estorno manual só ao pagador; dados bancários não vão pela conversa nem ficam em `support_messages`.

### 10.7 Junção com a `main` `64a0c07` (17/10/2026)
A `main` já tem o #68 (layout único), o #69 (2FA do painel), o #72 e o #80 (estilo único de link). A parte 2 foi atualizada por **merge** (sem rebase): o único conflito de
código foi o bloco de `import`s de `admin/pos-venda/[id]/page.tsx` (ficam os dois lados: `StaffConversationPanel` e `StepUpField`/`stepUpView`) e a
`<Section>` da conversa (`staff-conversation.tsx`: a descrição da pós-venda da parte 2 + o `ui-link` do #80). **I-3 da revisão:** o painel de impacto de
`support.staff_message` agora cita a solicitação de pós-venda. Falar com o cliente **não** pede o código do 2FA (não move dinheiro). Provas:
`docs/evidence/falar-com-o-cliente/parte2-main-before.log` (1 falha) e `parte2-main-after.log`.
