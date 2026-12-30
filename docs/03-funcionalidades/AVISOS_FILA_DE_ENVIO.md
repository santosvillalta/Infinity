# Fila de envio dos avisos por e-mail (R-241)

Vale para todo aviso que passa pela fila `notification_deliveries` (atendimento, avisos ao dono, alertas, avaliações). O texto dos e-mails **não muda**. Sem migration.

Regra do dono (29/12, via coordenação): **na dúvida, enviar** (aceitar raramente em dobro; nunca perder). Exceções: pedido que deixou de estar pago não envia, e aviso com mais de 48 h não envia e fica visível (isso é do B-2).

## Parte B-1 — o aviso que já saiu não sai de novo (este PR)

### O defeito
`deliver()` envia o e-mail e depois grava "enviado". Se a gravação falhava (banco sem conexão livre por mais de ~8 s), o `catch` tratava como **falha de envio**: gravava `failed/send_failed` (recuperável) e o job mandava **de novo**. Prova da revisão r270: duas mensagens iguais de venda ao dono.

### O que mudou
1. **Falha de envio e falha de gravação são coisas diferentes.** Depois que `send()` deu certo, o código nunca mais usa o caminho de falha. A gravação de "enviado" é repetida **uma vez, depressa** (config `emailRetry.recordRetryMs`, hoje 2 s; eram 2 s, 10 s e 30 s no primeiro envio do PR — ver "Acertos da revisão r288").
2. **Trava curta antes de enviar.** O *claim* empurra `next_attempt_at` para daqui a `emailRetry.sendLockMs` (**1 h**) antes de chamar o provedor. Se o envio falha de verdade, o próprio `deliver()` traz a linha de volta para "daqui a `minDelayMs`" (5 min). Se o processo cai **entre a trava e o envio**, o aviso atrasa até 1 h (nunca some). Se o envio deu certo e **nenhuma gravação** foi possível, o job não reenvia por 1 h.
3. **Chave de idempotência no provedor.** O Resend aceita o cabeçalho `Idempotency-Key` em `POST /emails` (conferido na documentação oficial em 30/12: 1 a 256 caracteres, guardada por 24 h, repetição com o mesmo conteúdo devolve a resposta original sem enviar de novo, conteúdo diferente com a mesma chave dá 409). A chave é `<event_key>:<hash do conteúdo>`: mesmo aviso e mesmo conteúdo → o provedor não envia de novo; se o conteúdo mudou (o texto é montado na hora), a chave muda e o aviso sai (na dúvida, enviar). O destinatário só entra no hash, nunca na chave em claro.
4. **Resíduo aceito:** envio ok + nenhuma gravação por mais de 1 h + conteúdo igual → o provedor ainda barra por até 24 h; conteúdo diferente ou passadas 24 h → pode sair em dobro. É o "na dúvida, enviar".

### Impacto
- Toca fila de avisos (dados pessoais em trânsito, não guardados). Não toca pagamento, pedido, estoque nem acesso.
- `deliver()` é usado por: atendimento, avisos ao dono, alertas de segurança, convites e avisos de avaliação/pergunta, reenvio manual do painel. Todos passam a ter a trava de 1 h (antes 5 min) **só durante o envio**; falha volta a 5 min como antes.
- Reenvio manual (`force`) continua ignorando a espera, nunca o "já enviado".
- Nada novo é gravado: continua só template, entidade, status e código. Código novo de erro: nenhum visível ao usuário; o registro de "enviado e não gravado" é só um aviso no log (template + código, sem destinatário).

### Cenários de falha cobertos por teste (tests/db/r241-b1-deliver.test.ts)
| Cenário | Antes | Depois |
|---|---|---|
| envio ok, gravação cai uma vez | 2 envios | 1 |
| envio ok, gravação cai por mais de 8 s (todas as tentativas) | 2 envios (o job reenvia) | 1; o job não reenvia na hora |
| envio ok, nenhuma gravação possível e o job roda de novo antes de 1 h | 2 | 1 |
| envio falha de verdade | volta em 5 min | igual (recuperável) |
| processo cai entre a trava e o envio | volta em 5 min | volta em 1 h (nunca some) |
| dois `deliver()` ao mesmo tempo | 1 | 1 |
| reenvio manual de aviso já enviado | recusado | recusado |
| conteúdo igual / diferente na mesma chave | — | chave igual / diferente |

### Reversão
Reverter o PR. Sem migration; nenhuma linha gravada muda de formato. Linhas com `next_attempt_at` de 1 h à frente, se existirem, voltam a ser lidas pelo job normalmente depois desse prazo.

### Acertos da revisão r288 (impacto e reversão escritos ANTES do código)

A revisão independente r288 pediu correção (1 média, 3 baixas, 3 observações). Texto dos e-mails: **não muda**. Sem migration.

**Impacto, ponto a ponto**
1. **M1 — venda do Mercado Livre cancelada com o aviso da venda "reservado".** Hoje o aviso de cancelamento só sai se a venda está `sent`. Com a reserva de 1 h do B-1, "e-mail saiu mas a gravação de enviado não passou" deixa a venda `pending` por até 1 h e o cancelamento **nunca sai** (o dono viu a venda e não soube do cancelamento). Passa a sair também quando a venda está `pending` e **já teve tentativa de envio** (`attempts > 0`); venda que falhou (`failed`) ou nunca foi tentada continua sem cancelamento. Ordem trocada: cancelamento que chega **antes** de qualquer tentativa (`attempts = 0`) continua sem aviso nenhum (a venda também não sai: ela confere o pedido na hora do envio e vê "cancelado"); cancelamento durante o envio (tentativa em curso, `attempts > 0`) sai — "na dúvida, enviar"; nesse caso raro a venda, que confere o pedido na hora do envio e o vê cancelado, pode não sair, e o dono recebe só o cancelamento (que diz o número do pedido e os itens). Quem é afetado: só o aviso ao dono de venda do Mercado Livre; nenhum dinheiro, pedido ou estoque.
2. **B1 — quem espera as novas tentativas de gravação.** Antes: `deliver()` esperava 2 s + 10 s + 30 s (até 74 s por aviso, com a espera do próprio envio) **dentro** de quem o chamou: o cliente que abre uma dúvida de produto (2 avisos: 84 s), o aviso do Mercado Pago (66 s antes de responder 200), o pedido de orçamento e os alertas. Pior: a fila de tarefas roda **uma de cada vez**, então a espera da tarefa `retry-notifications` parava **também** a expiração de reserva e a consulta de pagamentos. Agora: **uma só repetição curta (2 s)** em todos os caminhos, inclusive no worker. O resto quem acerta é a reserva de 1 h, a chave de idempotência do provedor e a fila (a linha volta a ser lida depois da reserva). O worker ainda ganha um **teto de tempo por rodada** (`emailRetry.workerBudgetMs`, 30 s): estourou, para de pegar avisos novos e deixa o resto para a rodada seguinte (5 min), assim nunca segura a expiração de reserva nem a consulta de pagamentos. Efeito colateral aceito: com o banco em falha, a linha fica "Pendente" até 1 h depois (O2); reenviar pelo painel não duplica (chave).
3. **B2 — convite para avaliar saía em dobro.** O link leva a validade em segundos, calculada na hora do envio; a cada nova montagem o texto muda e a chave do provedor também. Agora a validade parte da **criação do aviso** (`created_at` da linha), então a mesma mensagem gera a mesma chave. Prazo do cliente: o link vale 30 dias a partir da criação; o convite sai na hora da criação (o job enfileira e envia no mesmo passo). Só encurta se o envio atrasar (tentativas de volta a cada 5 min, no máximo 4 — poucas horas de 30 dias, e só se o provedor estiver fora). O limite de "link forjado" da verificação não muda (um link nunca vale mais que 30 dias à frente).
4. **B3 — a chave não olhava a parte visual.** A chave passa a incluir **também o HTML e os cabeçalhos** (hash do conjunto). Efeito: foto do produto trocada entre duas tentativas = chave nova = o aviso pode sair uma segunda vez (na dúvida, enviar), em vez de o provedor responder 409 três vezes e o painel mostrar "falhou" para um e-mail que saiu.
5. **O3 — falha de envio + falha de gravação da falha.** Se o envio falha e a gravação dessa falha também, a linha só volta em 1 h (a reserva), e não em 5 min como antes. Não some: o job pega depois.
6. **Outras tarefas.** O pior caso anterior parava a expiração de reserva e a consulta de pagamentos por até 84 s; com o teto, a tarefa de avisos não passa de ~30 s + um envio.

**Cenários de falha novos (tests/db/r241-b1-r288.test.ts)**: venda do Mercado Livre — e-mail saiu, gravação não passou, cancelada 10 min depois (o caso 7 da revisão); cancelamento antes de qualquer tentativa; gravação falhando com tempo medido (um aviso ≤ ~2,5 s; fila com vários avisos respeita o teto); convite montado duas vezes tem o mesmo texto e a mesma chave, e resposta perdida não reenvia; conteúdo visual diferente dá chave diferente.

**Reversão**: reverter o commit dos acertos (o #279 volta ao estado 52525299). Sem migration, sem dado novo: nada gravado muda de formato.

## Parte B-2 — o aviso nasce junto com o dinheiro (PR empilhado no B-1)

### O defeito
Depois que o banco confirma "pago", o código chamava, **fora da transação**, `sendOrderEmail(…, "payment_approved")` e `notifyOwnerSale(…)`, os dois com `.catch(() => undefined)`, e só quando o pagamento **acabou de mudar** (`settlement.moved`). Sem conexão naquele instante, o e-mail ao cliente não saía e **nada o lembrava depois** (o aviso repetido do provedor encontra o pedido já pago). Se o provedor de e-mail falhava, o `sendOrderEmail` só gravava `email.failed` e também não havia nova tentativa. O pedido ficava certo; o aviso, não.

### O que muda
1. **[substituído pela r291: ver "Acertos da revisão r291" — as linhas agora são gravadas logo DEPOIS do commit e, se faltarem, pela tarefa]** Na primeira versão do PR, na transação da liquidação (`settleApprovedPayment`, quando o pedido vira pago **e** há estoque) entravam até três linhas na fila `notification_deliveries`, com `INSERT … ON CONFLICT DO NOTHING` (chave repetida **não** lança erro e não derruba a transação do pagamento): `order.payment_approved:<pedido>` (cliente), `owner.sale:<pedido>` (dono, só se houver e-mail do dono) e `owner.partner_sale:<pedido>` (parceiro com aviso ligado). As chaves do dono são as mesmas de hoje.
2. **Logo depois do commit** o envio é tentado (como antes), cada aviso **independente** dos outros (a falha de um não segura o outro). Se falhar ou o processo cair, o job `retry-notifications` cumpre.
3. O e-mail do cliente passa a sair por `deliver()` (template `order_payment_approved`), montado na hora com **a mesma função** que `sendOrderEmail` usa (`buildOrderEmail`, extraída sem mudar uma vírgula). O registro `email.sent.payment_approved` na auditoria continua sendo gravado; se já existir (versão antiga), o cliente **não** recebe outro.
4. O caminho "exceção de estoque resolvida depois" (`payment-exceptions.service.ts`) grava as **mesmas chaves** (depois da resolução, r291): um aviso por pedido, venha de onde vier.
5. **Pedido que deixou de estar pago não envia**: na hora do envio, só `paid` e `preparing` saem (r291: enviado e entregue também não); cancelado, estornado ou aguardando pagamento terminam em `failed/entity_missing` (código que já existe para "o aviso deixou de valer"), sem e-mail. Titular removido/anonimizado e pedido sem e-mail: `failed/no_recipient`, sem e-mail (e `email.skipped` na auditoria como antes).
6. **Teto de 48 h e tentativas espaçadas** (só avisos de pedido pago; os demais mantêm 4 tentativas): esperas de 5 min, 15 min, 1 h, 3 h, 6 h, 12 h e 24 h, sempre dentro de 48 h do nascimento do aviso (`orderNoticeRetry` em `config/support.ts`). Passou das 48 h sem sair: o job **não envia mais**, deixa a linha como `failed` (visível), a tira da fila e grava `notification.expired` na auditoria do pedido. Nada some.

### Remetente de console
A fila **não finge envio**: com o remetente de console (desenvolvimento, sem provedor configurado) o aviso fica `failed/not_configured` e é tentado de novo até as 48 h — o envio antigo "simulava" e gravava `simulated: true`. Em produção com o provedor configurado nada muda; sem provedor, o aviso do cliente agora fica **visível** em vez de parecer enviado.

### Sem migration
A tabela tem `CHECK` nos códigos de erro (`not_configured, send_failed, no_recipient, no_public_url, entity_missing`). Por isso o B-2 **não cria código novo**: "deixou de valer" usa `entity_missing` (já é o que o aviso de venda ao dono usa) e "passou do teto" usa `failed/send_failed` com `next_attempt_at` marcado como encerrado e a auditoria `notification.expired`. Códigos próprios (`not_applicable`, `expired`) pedem uma migration de uma linha no `CHECK`; fica como melhoria, junto com o painel.

### Impacto
- Toca **pagamento e pedido** (a transação que liquida), dados pessoais em trânsito e a fila. Revisão independente **e financeira** obrigatórias.
- (Substituído pela r291.) Na primeira versão, a gravação ficava no *lock* do pedido e, se falhasse, desfazia a confirmação — por isso o desenho mudou.
- Pedido não pago, pedido sem estoque (`stockMissing`) e pedido cancelado **não** geram linha (como hoje não geravam e-mail).
- `recordPurchase` (analytics) não muda.
- Textos dos e-mails **não mudam**.

### Cenários de falha (tests/db/r241-b2-aviso-no-pagamento.test.ts)
| Cenário | Antes | Depois |
|---|---|---|
| provedor de e-mail fora na hora do pagamento, volta depois | cliente nunca recebe | sai pelo job |
| processo cai depois do commit (nada enviado) | cliente nunca recebe | as linhas já existem; o job envia |
| webhook repetido / dois webhooks juntos | 1 | 1 |
| pedido cancelado antes do envio | (e-mail já tinha saído) | nada sai; `failed/entity_missing` |
| titular removido / sem e-mail | pula | pula (`no_recipient`), sem e-mail |
| estoque faltando | nenhum aviso | nenhum aviso e nenhuma linha; depois de resolvida a exceção, 1 de cada, mesma chave |
| um aviso falha, o outro não | — | o outro sai |
| passou de 48 h | — | não envia, fica visível, `notification.expired` |
| tentativas espaçadas | 4 em ~20 min | até 7 em 48 h |
| registro antigo `email.sent.payment_approved` | — | cliente não recebe de novo |
| texto do e-mail | — | idêntico ao de `sendOrderEmail` |

### Reversão
Reverter o PR (sem migration). Ver a reversão da r291 abaixo (o código antigo encerra a linha do cliente como `entity_missing`: listar os pendentes antes). As chaves `owner.*` continuam as mesmas, então nada sai em dobro na troca.

### Acertos da revisão r291 (dinheiro — impacto e reversão escritos ANTES do código)

A revisão r291 achou que, no desenho acima, **um problema na fila de avisos desfazia a confirmação do pagamento** (fila recusando a linha, travada por 15 s ou com defeito além do prazo da reserva: o pedido voltava a "aguardando pagamento", com o estoque liberado e o dinheiro já no Mercado Pago; e "Alocar estoque agora" falhava com a exceção aberta). A decisão da coordenação: **um problema no aviso nunca segura nem desfaz um pagamento.** O texto dos e-mails não muda. Sem migration.

**O desenho (o mais simples; aceito pela coordenação às 04h30)**
1. **A transação do pagamento não toca mais a fila.** Saem as chamadas `enqueueOrderPaidNotices(tx, …)` de `settleApprovedPayment` (`payments.service.ts`) e de `allocateStockForException` (`payment-exceptions.service.ts`). Esses são os dois únicos pontos que deixam o pedido pago com estoque (conferido no mapa e no código).
2. **Logo depois do commit** (`noticesAfterPayment`): uma transação pequena grava as até três linhas (cliente, dono, parceiro) com `SET LOCAL lock_timeout = '1s'`; **a espera por uma conexão livre também tem teto** (2 s no total para gravar; 3 s para a tentativa de envio). Estourou ou deu erro → o erro é engolido (só um aviso no log, sem dado pessoal), o pagamento já está confirmado e **a parte do aviso nunca passa de ~5 s** (a resposta inteira ao Mercado Pago ainda pode demorar quando o conjunto de conexões está cheio, porque depois dela a loja precisa de conexão para anotar que tratou a notificação; o Mercado Pago repete e o efeito continua um só): nunca espera 12–60 s por causa do aviso (a origem de tudo foi o conjunto cheio, r270).
3. **A rede de segurança fica no job `retry-notifications`** (nenhuma tarefa nova e nenhuma trava nova no runner): a cada rodada, antes dos envios, `sweepMissingOrderNotices` procura pedidos `paid` ou `preparing` (enviado/entregue não recebe "Pagamento aprovado") confirmados nas últimas 48 h a quem falta **algum** dos três avisos (cliente, dono, parceiro — cada um por si) e grava o que falta com as mesmas chaves (`ON CONFLICT DO NOTHING`). Ficam de fora: pedido que já tem `email.sent.payment_approved` na auditoria (versão antiga já avisou), pedido com exceção "pago sem estoque" **aberta**, e pedido confirmado **antes da instalação** (marcador `notifications.order_notice_since`, gravado na tabela `settings` na primeira rodada, sem migration). Lote de 25 por rodada.
4. **Exceção "pago sem estoque" resolvida dias depois:** `paid_at` é a hora da confirmação, então no 3º dia o pedido já passou de 48 h. Para esses, o prazo (da busca **e** do teto de envio de 48 h) conta de `resolved_at` da exceção (`stock_allocated`). A linha criada pela tarefa nasce com `created_at` = o fato (pagamento ou resolução), então o teto de 48 h não "recomeça" quando a tarefa grava tarde.
5. **Não envia em estorno ou cancelamento em andamento (B1)** nem em `shipped`/`delivered` (B2): na hora do envio, o aviso ao cliente, o de venda ao dono e o do parceiro conferem `orderFulfillmentBlocks` (estorno não concluído, cobrança retida do Checkout Pro) e o pedido de cancelamento em andamento (`shippingHold`). Em andamento = o aviso fica **reservado e volta depois** (nada de e-mail; se o estorno concluir, vira "estornado" e fecha; se não, sai); não vira "falha". Em dúvida (trava ou erro ao conferir) também segura e tenta de novo, dentro das 48 h.
6. **O dono volta a ser alertado (M2):** a falha do aviso de pagamento ao cliente grava `email.failed` (uma vez, na 1ª tentativa que falha por `send_failed` ou `not_configured`; sem destinatário) e `notification.expired` entra na lista de operação dos alertas (`opsActions` de `config/security-alerts.ts`). O Histórico do pedido continua mostrando `notification.expired` como código até o dono aprovar o nome em português (ver "Texto pendente").
7. **Vencimento e registro juntos (O2):** a linha vai a "encerrada" e `notification.expired` é gravado **na mesma transação**; se o registro falhar, nada muda e a próxima rodada repete. **O1** (na instalação, avisos de venda antigos que já tinham falhado e têm mais de 48 h ganham `notification.expired` uma vez cada) fica **só documentado**: separar "antigo" de "novo" exigiria olhar o marcador em mais um ponto, e o efeito é um registro a mais, sem e-mail.

**Impacto (dinheiro, pedido, dados pessoais)**
- **Pagamento:** o resultado da confirmação deixa de depender da fila. Antes: fila recusando/travada = pedido `awaiting_payment` com dinheiro no provedor e erro ao Mercado Pago. Depois: pedido pago, aviso gravado depois (ou pela tarefa). Menos tempo dentro do *lock* do pedido (some a inserção das linhas e as duas leituras).
- **Quem espera:** a requisição que confirmou o pagamento espera no máximo ~2 s (gravar) + ~3 s (tentar enviar). Nada espera pela tarefa.
- **Custo aceito:** em defeito raro o aviso pode atrasar até uma rodada da tarefa (5 min). O aviso é conferido de novo na hora do envio (cancelado/estornado/enviado não sai).
- **Marcador da instalação (honesto):** pedido pago entre a troca de versão e a **primeira rodada** da tarefa, com a gravação do aviso falhando nesse intervalo, pode ficar de fora (o marcador nasce na primeira rodada). Janela de minutos, só com defeito simultâneo; o pedido e o pagamento estão certos. **Nova instalação:** banco vazio, o marcador nasce na 1ª rodada e nada é varrido. **Volta para a versão antiga e nova subida:** o marcador antigo continua valendo; pedidos pagos com a versão antiga e avisados por ela têm `email.sent.payment_approved` e não recebem de novo; um pedido pago na versão antiga cujo e-mail falhou lá pode receber o aviso atrasado se estiver dentro das 48 h.
- **Peso da busca:** roda a cada rodada. Usa o índice `(status, placed_at)` de `orders` (só pedidos `paid`/`preparing`, um conjunto pequeno) e a chave única `event_key`; conferido com `EXPLAIN` (ver a prova em `docs/evidence/R-241/b2-r291-explain.txt`). Sem índice novo.
- **Dados pessoais:** nada novo guardado. Falha de envio grava só código; `email.failed` sem destinatário.

**Medido (banco de teste, fila travada por outra transação durante 9 s):** a confirmação do pagamento levou **1,3 s** (antes: ~9,6 s, a trava inteira). Provas em `docs/evidence/R-241/b2-r291-{antes,depois,explain}.txt`.

**Cenários de falha novos (tests/db/r241-b2-r291.test.ts)**: fila recusando a gravação (pedido continua pago; a tarefa grava depois); fila travada por outra transação (corta em ~1 s, pedido pago); queda entre o commit e o aviso (a tarefa grava); conexão livre esgotada (a parte do aviso corta em ~5 s; a resposta inteira pode demorar mais); exceção resolvida no 3º dia com a fila recusando; "pago sem estoque" aberto: nenhum aviso; pedido pago antes da instalação: nenhum aviso; pedido já avisado pela versão antiga: nenhum aviso; só falta o aviso do dono ou do parceiro: grava só esse; app e tarefa ao mesmo tempo: um aviso de cada; estorno e cancelamento em andamento: reserva sem e-mail e volta depois; enviado/entregue: nada; falha do e-mail do cliente: `email.failed` e alerta; vencimento: linha e registro juntos.

**Reversão (em duas formas)**
- *Normal:* reverter o PR (sem migration). Volta ao B-1 + envio antigo direto: nada de dado muda de formato.
- *De emergência para a versão ANTIGA com avisos pendentes:* o código antigo **não reconhece** a linha `order_payment_approved` e a **encerra como `entity_missing`** (o cliente não recebe, e nem voltando à versão nova ela é tentada de novo — a tarefa só repete `send_failed` e `not_configured`). Antes de voltar, listar os pedidos com aviso pendente para avisá-los depois: `SELECT entity_id FROM notification_deliveries WHERE template = 'order_payment_approved' AND status <> 'sent'`. (Os de venda ao dono usam as mesmas chaves de antes e saem normalmente.) Isto corrige a frase anterior de que as linhas "ficam inertes".

**Texto pendente do dono ("sim")**: o nome em português de `notification.expired` no Histórico do pedido. Proposta: **"E-mail não enviado em 48 horas"**. Fica em `config/labels.ts` (`HISTORY_EXACT`), **não ligado** até o "sim": a linha pronta para entrar é `"notification.expired": "E-mail não enviado em 48 horas",`.

### Acertos da revisão r294 (impacto e reversão escritos ANTES do código)

A revisão r294 aprovou o desenho e pediu três acertos pequenos, mais uma frase no documento. **Textos dos e-mails não mudam; sem migration.**

1. **B1 — o dono é alertado na PRIMEIRA falha, não na 1ª tentativa.** O registro `email.failed` (que vira alerta ao dono) só era gravado quando `attempts === 1`. Se a 1ª tentativa tinha sido só uma espera (estorno ou cancelamento em andamento, ou dúvida na conferência), ela já contava como 1 e a primeira falha de verdade, depois, não alertava ninguém: o dono só saberia pelo vencimento, em 48 h. Agora a falha grava o registro **se o pedido ainda não tem um** (uma vez por pedido, sem destinatário). Se a conferência do registro der erro, grava mesmo assim (um alerta a mais é melhor que nenhum).
2. **B2 — a tarefa que completa os avisos não espera sem limite.** A gravação depois do pagamento tem `lock_timeout` de 1 s; a da tarefa (`sweepMissingOrderNotices`) não tinha, e o limite de 10 s da transação não corta uma espera dentro do banco. Com a fila travada para gravação, a tarefa ficava presa e, como as tarefas rodam uma de cada vez, parava a expiração de reserva e a consulta de pagamentos. Agora a busca e cada gravação da varredura usam o mesmo `SET LOCAL lock_timeout` (1 s, `config/support.ts › orderNoticeRetry.afterCommit.lockTimeoutMs`) e a rodada **para na primeira trava ou falta de conexão** (o que faltou é completado na rodada seguinte; um erro que é só daquele pedido não para a rodada: ver r298 M2). No pior caso a varredura leva ~2 s.
3. **r290 O3 — o envio ao provedor de e-mail tem limite de tempo próprio** (`config/support.ts › emailRetry.sendTimeoutMs`, 12 s; o teto da rodada da tarefa é 30 s). O adaptador do Resend aborta a chamada e o serviço também espera no máximo esse tempo, para qualquer adaptador. **Estourou = falha de envio** (a linha volta para a fila e tenta de novo) **mesmo que o e-mail possa ter saído**: a chave de idempotência do provedor (`<chave do aviso>:<hash do conteúdo>`, 24 h) faz o provedor barrar a repetição do mesmo conteúdo. Se o conteúdo mudar entre as tentativas, a chave muda e o cliente pode receber dois e-mails parecidos: é o preço de nunca perder o aviso, e só acontece com o provedor lento.
4. **O3 da r294 — o que o dono precisa saber.** Quem cadastra o e-mail de avisos do dono, ou liga o aviso de venda de um parceiro, depois da instalação **recebe de uma vez os avisos das vendas ainda em aberto das últimas 48 h** (pedidos `paid`/`preparing` que não tinham aviso para aquele destinatário). Antes não chegava nada. É de propósito (na dúvida, avisar), mas surpreende: ligue o aviso sabendo disso.

**Impacto:** só a tarefa `retry-notifications` e o envio ao provedor. A transação do pagamento, os textos e o que já saiu não mudam. **Falhas consideradas:** fila travada para gravação (tarefa e rodada terminam em poucos segundos; liberada a trava, o que faltou sai), provedor que aceita a conexão e não responde (vira falha de envio dentro do limite; mesma chave no reenvio), 1ª tentativa segurada e 2ª recusada (alerta uma vez), alerta repetido (não repete), erro ao conferir o registro (grava). **Reversão:** reverter o commit; sem dado novo, sem migration.

**Testes (tests/db/r294-acertos.test.ts, mais um caso em src/integrations/email/__tests__/resend-idempotency.test.ts):** B1 (espera e depois falha; falha de sempre; sem repetição), B2 (3 pedidos sem aviso com a fila travada em modo de gravação: varredura e rodada < 4 s; liberada, os 3 saem), provedor pendurado (falha dentro do limite; mesma chave no reenvio), e o adaptador aborta a chamada.

### Acertos da revisão r298 (nada pode ficar pior que na main; impacto e reversão escritos ANTES do código)

A revisão r298 pediu correção no que o PR acima piorava. **Textos e dados não mudam; sem migration.**
1. **M1 — o alerta é um por AVISO, não por pedido.** O registro `email.failed` agora é procurado só entre os do tipo `payment_approved`. "Pedido recebido" que falhou ontem não esconde o "pagamento aprovado" que falha hoje (o endereço errado do cliente falha nos dois). Cada aviso alerta uma vez.
2. **M2 — um pedido que falha sempre não deixa os outros sem aviso.** A varredura só PARA em erro de trava ou de falta de conexão (`55P03`, `40P01`, `P2034`, `P2024`, `P2028`; `isLockOrPoolError`). Qualquer outro erro é daquele pedido: registra no log (só o nome do erro, sem dado do cliente), pula e segue. O pedido defeituoso continua tentado a cada rodada até completar 48 h.
3. **B1 — o mesmo limite de 1 s na reserva da linha (`deliver`) e no encerramento por idade.** Fila travada: `deliver` devolve "skipped" (a linha continua vencida e entra na rodada seguinte) e o encerramento por idade para na primeira trava. O orçamento da rodada continua limitando o resto.
4. **O1 — o envio nunca passa do que resta do teto de 30 s.** Cada envio leva no máximo o MENOR entre `sendTimeoutMs` (12 s) e o que resta da rodada; restando menos de `minSendMs` (3 s), o aviso fica para a rodada seguinte **sem ser reservado nem contado como falha**. A rodada fica perto de 30 s (e não ~42 s).
5. **O2 — alerta de e-mail que saiu.** Se o provedor entregar o e-mail e só responder depois do limite (12 s ou o que restava), o envio conta como falha e o dono recebe o alerta "e-mail ao cliente que não saiu" mesmo tendo saído; a chave de idempotência do provedor evita que o cliente receba dois. É o preço de nunca perder um aviso.

**Impacto:** só a tarefa `retry-notifications` e o envio ao provedor; a transação do pagamento não muda. **Falhas consideradas:** o aviso de outro tipo já falhou; um pedido que falha sempre; fila travada na reserva e no encerramento; provedor pendurado com vários avisos vencidos. **Reversão:** reverter o commit; sem dado novo.
**Testes (tests/db/r294-acertos.test.ts, 5 novos, todos falham no código anterior):** M1, M2, B1 (reserva e encerramento), O1.

### O2 da r294 — marcador da instalação estragado
O marcador `notifications.order_notice_since` guarda quando os avisos de pagamento pela fila começaram; a varredura nunca olha pedido confirmado antes dele. Se o valor ficasse ilegível (texto qualquer, número, vazio), o código lia "agora"
a cada rodada **sem regravar**: o corte andava com o relógio e a varredura (a rede de segurança dos avisos de pagamento) não achava mais nenhum pedido, em silêncio. Agora o valor ilegível é **regravado** com o horário atual (uma vez) e
o log diz `[aviso] marcador da instalação ilegível; reiniciado com o horário atual` (sem o valor e sem dado pessoal); as rodadas seguintes usam o horário gravado. **Impacto:** só a leitura do marcador na varredura; pedidos confirmados
antes do reinício não são varridos (como já era no primeiro uso). **Falhas consideradas:** valor texto/vazio/número/nulo/objeto; duas rodadas ao mesmo tempo (as duas gravam "agora", segundos de diferença); marcador bom e ausente (nada muda).
**Reversão:** desfazer o commit; o marcador regravado continua válido para o código anterior. **Teste:** `tests/db/r294-o2-marcador.test.ts` (5 casos falham antes; o 6º, marcador bom/ausente, já passava).

### B1 da r302 — falta de conexão com o banco no meio da varredura
`isLockOrPoolError` não reconhecia o erro que o driver devolve de verdade, sem código: "timeout exceeded when trying to connect"; também não conexão cortada ("Connection terminated", "connection error"), banco recusando ("not currently accepting connections", "Can't reach database server") nem os códigos P1001, P1002, P1008, P1017 e 57P03. Com as conexões acabando depois do 1º pedido, a varredura tentava todos (cerca de 8 s cada; 88 s em 12 pedidos). Agora esses erros param a rodada na primeira vez, como a trava, **na varredura e no encerramento por idade** (que também gravam); o que faltou sai na rodada seguinte (nada se perde). **Em `deliver` não** (r305 B1): ali só a trava (`isLockError`) vira "pulado"; falta de conexão sobe como antes, para a rodada não terminar como se estivesse tudo certo (1 enviado, 2 pulados). Antes do acerto, 8 avisos vencidos com a conexão acabando no 1º envio terminavam sem erro; teste `tests/db/r305-deliver-conexao.test.ts` (5 casos de conexão falham antes; os 4 de trava seguem pulando). Erro de UM pedido (restrição, valor inválido, texto qualquer) continua pulando só aquele pedido. **Teste:** `src/modules/notifications/__tests__/lock-or-pool-error.test.ts` (a lista de erros de conexão falha antes). **Reversão:** desfazer o commit; só amplia o que para a rodada.

### O que fica para o painel (B-3, espera o "sim" do dono)
Mostrar para a equipe os avisos de pedido que não saíram ou passaram do teto de 48 h. Precisa de texto novo de tela; não entra neste PR.
