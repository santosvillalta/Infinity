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

## Parte B-2 (PR seguinte, empilhado neste)
Gravar o aviso de pagamento aprovado (cliente) e de venda (dono) **na mesma transação** que liquida o pagamento, espaçar as tentativas até o teto de 48 h (sem migration) e mostrar no painel o que passou do teto. Ver `coordenacao/analises/R-241.md`.
