# Fila de envio dos avisos por e-mail (R-241)

Vale para todo aviso que passa pela fila `notification_deliveries` (atendimento, avisos ao dono, alertas, avaliações). O texto dos e-mails **não muda**. Sem migration.

Regra do dono (29/12, via coordenação): **na dúvida, enviar** (aceitar raramente em dobro; nunca perder). Exceções: pedido que deixou de estar pago não envia, e aviso com mais de 48 h não envia e fica visível (isso é do B-2).

## Parte B-1 — o aviso que já saiu não sai de novo (este PR)

### O defeito
`deliver()` envia o e-mail e depois grava "enviado". Se a gravação falhava (banco sem conexão livre por mais de ~8 s), o `catch` tratava como **falha de envio**: gravava `failed/send_failed` (recuperável) e o job mandava **de novo**. Prova da revisão r270: duas mensagens iguais de venda ao dono.

### O que mudou
1. **Falha de envio e falha de gravação são coisas diferentes.** Depois que `send()` deu certo, o código nunca mais usa o caminho de falha. A gravação de "enviado" é repetida (config `emailRetry.recordRetryMs`, hoje 2 s, 10 s e 30 s).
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

## Parte B-2 — o aviso nasce junto com o dinheiro (PR empilhado no B-1)

### O defeito
Depois que o banco confirma "pago", o código chamava, **fora da transação**, `sendOrderEmail(…, "payment_approved")` e `notifyOwnerSale(…)`, os dois com `.catch(() => undefined)`, e só quando o pagamento **acabou de mudar** (`settlement.moved`). Sem conexão naquele instante, o e-mail ao cliente não saía e **nada o lembrava depois** (o aviso repetido do provedor encontra o pedido já pago). Se o provedor de e-mail falhava, o `sendOrderEmail` só gravava `email.failed` e também não havia nova tentativa. O pedido ficava certo; o aviso, não.

### O que muda
1. **Na transação da liquidação** (`settleApprovedPayment`, quando o pedido vira pago **e** há estoque) entram até três linhas na fila `notification_deliveries`, com `INSERT … ON CONFLICT DO NOTHING` (chave repetida **não** lança erro e não derruba a transação do pagamento): `order.payment_approved:<pedido>` (cliente), `owner.sale:<pedido>` (dono, só se houver e-mail do dono) e `owner.partner_sale:<pedido>` (parceiro com aviso ligado). As chaves do dono são as mesmas de hoje.
2. **Logo depois do commit** o envio é tentado (como antes), cada aviso **independente** dos outros (a falha de um não segura o outro). Se falhar ou o processo cair, o job `retry-notifications` cumpre.
3. O e-mail do cliente passa a sair por `deliver()` (template `order_payment_approved`), montado na hora com **a mesma função** que `sendOrderEmail` usa (`buildOrderEmail`, extraída sem mudar uma vírgula). O registro `email.sent.payment_approved` na auditoria continua sendo gravado; se já existir (versão antiga), o cliente **não** recebe outro.
4. O caminho "exceção de estoque resolvida depois" (`payment-exceptions.service.ts`) grava as **mesmas chaves** na transação da resolução: um aviso por pedido, venha de onde vier.
5. **Pedido que deixou de estar pago não envia**: na hora do envio, só `paid`, `preparing`, `shipped` e `delivered` saem; cancelado, estornado ou aguardando pagamento terminam em `failed/entity_missing` (código que já existe para "o aviso deixou de valer"), sem e-mail. Titular removido/anonimizado e pedido sem e-mail: `failed/no_recipient`, sem e-mail (e `email.skipped` na auditoria como antes).
6. **Teto de 48 h e tentativas espaçadas** (só avisos de pedido pago; os demais mantêm 4 tentativas): esperas de 5 min, 15 min, 1 h, 3 h, 6 h, 12 h e 24 h, sempre dentro de 48 h do nascimento do aviso (`orderNoticeRetry` em `config/support.ts`). Passou das 48 h sem sair: o job **não envia mais**, deixa a linha como `failed` (visível), a tira da fila e grava `notification.expired` na auditoria do pedido. Nada some.

### Remetente de console
A fila **não finge envio**: com o remetente de console (desenvolvimento, sem provedor configurado) o aviso fica `failed/not_configured` e é tentado de novo até as 48 h — o envio antigo "simulava" e gravava `simulated: true`. Em produção com o provedor configurado nada muda; sem provedor, o aviso do cliente agora fica **visível** em vez de parecer enviado.

### Sem migration
A tabela tem `CHECK` nos códigos de erro (`not_configured, send_failed, no_recipient, no_public_url, entity_missing`). Por isso o B-2 **não cria código novo**: "deixou de valer" usa `entity_missing` (já é o que o aviso de venda ao dono usa) e "passou do teto" usa `failed/send_failed` com `next_attempt_at` marcado como encerrado e a auditoria `notification.expired`. Códigos próprios (`not_applicable`, `expired`) pedem uma migration de uma linha no `CHECK`; fica como melhoria, junto com o painel.

### Impacto
- Toca **pagamento e pedido** (a transação que liquida), dados pessoais em trânsito e a fila. Revisão independente **e financeira** obrigatórias.
- Tempo extra dentro do *lock* do pedido: uma leitura do e-mail do dono, uma do parceiro e uma inserção de até 3 linhas. Se a inserção falhar, a transação inteira volta e o pagamento é refeito pelo aviso do provedor (comportamento já existente para o resto da liquidação).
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
Reverter o PR (sem migration). Linhas já gravadas ficam inertes: o código antigo trata template desconhecido como `entity_missing` e não envia; as chaves `owner.*` continuam as mesmas, então nada sai em dobro na troca.

### O que fica para o painel (B-3, espera o "sim" do dono)
Mostrar para a equipe os avisos de pedido que não saíram ou passaram do teto de 48 h. Precisa de texto novo de tela; não entra neste PR.
