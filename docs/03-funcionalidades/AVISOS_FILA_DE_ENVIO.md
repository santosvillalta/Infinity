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

## Parte B-2 (PR seguinte, empilhado neste)
Gravar o aviso de pagamento aprovado (cliente) e de venda (dono) **na mesma transação** que liquida o pagamento, espaçar as tentativas até o teto de 48 h (sem migration) e mostrar no painel o que passou do teto. Ver `coordenacao/analises/R-241.md`.
