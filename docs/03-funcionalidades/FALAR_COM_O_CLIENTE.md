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
  para responder. Abrir o bloco marca a conversa como lida.
- Na conta, a conversa aparece no Atendimento **só** se o cliente poderia ver a entidade pela conta: pedido feito com a
  conta (R-87: pedido feito sem conta não aparece — abre pela página do pedido, com código) e orçamento com o e-mail atual
  igual ao da conta.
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

- "Viu" = abriu a conversa (no Atendimento da conta ou no bloco da página do pedido/orçamento) — o marcador de leitura que
  o Atendimento já tem (`customer_last_read_at`). "Último aviso" = o último e-mail desta conversa (`notification_deliveries`).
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
- Cliente do caso: pedido → o cliente do pedido; orçamento → o cliente do orçamento, ou o do e-mail do orçamento (criado
  como visitante se não existir, como o checkout faz).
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
- **Painel de impacto:** o registro `ACTION_IMPACT` é do PR #59, ainda aberto — aqui a ação entra no catálogo que já existe
  na `main` (`config/admin-actions.ts` + `ImpactPanel`); quando o #59 entrar, a incorporação move a entrada para o registro.

## 6. Cenários de falha

| Cenário | Resultado |
|---|---|
| Clique duplo / retry / timeout ao enviar (equipe ou cliente) | chave de idempotência por mensagem (`client_key`) — a mesma mensagem, nunca duas |
| Dois atendentes abrem a conversa ao mesmo tempo | índice único por entidade: o segundo reaproveita o caso criado pelo primeiro (P2002 → relê) |
| Provedor de e-mail fora | a mensagem fica gravada; o aviso vira `failed` e o job tenta de novo (sem duplicar) |
| E-mail digitado errado no pedido/orçamento | o e-mail não leva o texto; abrir exige o código enviado a esse e-mail; o painel mostra o destino antes de enviar (C1) — residual no **R-120** |
| Acesso de outra pessoa (sem código/conta, outro pedido/orçamento, número trocado) | recusado: a leitura e a resposta exigem o mesmo acesso da página (cookie assinado do pedido/da consulta ou conta dona); o caso é resolvido no servidor pela entidade, nunca por id vindo do navegador |
| Conta tenta ver conversa de pedido feito sem conta (R-87) | não aparece na conta; só pela página do pedido com código |
| E-mail do orçamento trocado depois | o aviso segue o e-mail ATUAL; na conta, a conversa só aparece para a conta do e-mail atual |
| Mensagem da equipe em sequência | um aviso (regra do §3) |
| Conversa altera valores/estado? | não: só texto; orçamento, pedido, pagamento, devolução intocados (teste) |
| Legado | casos existentes não mudam (`origin` antigo); nenhum caso antigo vira "da loja" |

## 7. Rollback

- **Com deploy:** reverter o PR e rodar `docs/rollback/20261028170000_support_staff_conversation.down.sql`: os casos da loja
  viram `origin = 'account'` (as conversas e mensagens ficam; só perdem a separação), os índices e os CHECKs novos saem e o
  CHECK antigo volta. Atômico (`psql -v ON_ERROR_STOP=1 -f`).
- **Sem deploy:** não há chave; para parar de abrir conversas, retirar a permissão `support.reply` de quem não deve usar.
- **Incidente** (aviso indevido): os avisos estão em `notification_deliveries` (template `staff_conversation`), as mensagens
  no caso; nada foi alterado em pedido/orçamento.

## 8. Testes (escritos antes do código)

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

Escrito **antes** do código da parte 2 (rito completo: acesso e dados pessoais). Branch `claude/staff-conversation-part2`,
empilhada sobre a parte 1 (#62). Sem migration nova: os índices únicos da parte 1 já valem para a pós-venda.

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
