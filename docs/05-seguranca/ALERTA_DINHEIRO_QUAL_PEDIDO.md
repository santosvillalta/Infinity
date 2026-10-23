# Alerta "atenção no dinheiro": dizer QUAL pedido e levar ao pedido (M-2 da revisão do #86)

> [Índice da documentação](../README.md) › **Segurança** · e-mail de alerta: [`ALERTAS_SEGURANCA_EMAIL.md`](ALERTAS_SEGURANCA_EMAIL.md) §3

## O problema
O e-mail "Alerta de segurança: atenção no dinheiro (pagamento ou webhook)" trazia **só contagens por tipo** ("2 × valor do pagamento diferente do esperado") e o
botão **"Abrir o Centro de atenção"**. O Centro de atenção **não mostra pagamento** (Manual, capítulo 3): quem segue o e-mail cai numa tela sem o dinheiro e
precisa adivinhar qual pedido é. Num alerta de dinheiro, perder tempo é o risco: o dono pode preparar e enviar um pedido cujo pagamento está em dúvida.

## O que muda
Só o **e-mail** do alerta `payment_anomaly` (nenhuma regra de quando avisar, nenhum limite de leitura, nenhuma janela, nenhum destino):
1. **O resumo "N × motivo" continua sobre TODAS as ocorrências**, como sempre foi: nenhum motivo raro (cobrança em disputa, pago sem estoque) some atrás de uma
   enxurrada de sinais barulhentos (M-1 da revisão do #97).
2. **Por cima do resumo, uma linha por pedido e motivo**, com a hora da ocorrência mais recente e a contagem, nas **200 ocorrências mais recentes**
   (`alertConfig.maxOrderLookups`); só as 10 linhas mais recentes são escritas (`alertConfig.maxListed`) e o resto entra em "… e mais N ocorrência(s)".
3. **Três estados por linha**, nunca um no lugar do outro (M-2 da revisão do #97):
   - **"Pedido #N: motivo"**: o pedido foi achado;
   - **"Sem pedido ligado (veja o Status da loja): motivo"**: a auditoria **não cita pedido** (cobrança sem pedido, cobrança retida por conflito);
   - **"Pedido não identificado — procure em Pedidos: motivo"**: a auditoria **cita** um pedido (direto, por pagamento ou por sessão), mas a consulta falhou ou não
     achou a linha. É "desconhecido", nunca "não tem pedido".
4. **O botão** é **"Abrir o pedido #N"** (`/admin/pedidos/<id>`) do pedido da ocorrência **mais recente que tem pedido**; sem nenhum pedido achado, **"Abrir Pedidos"**
   (`/admin/pedidos`). O Status da loja não é o botão de reserva porque exige permissão de configuração; ele aparece só na frase das linhas "sem pedido ligado".
5. A instrução manda **conferir o pagamento em cada pedido citado** (e, onde não há pedido, no Status da loja) antes de preparar ou enviar.

**De onde vem o pedido** (a auditoria só tem o pedido direto em alguns tipos), em ordem: a própria **entidade `order`** (exceções de pagamento, divergência de estorno);
`after.orderId` (criação desconhecida, ambiente, estorno sem liquidação, efeitos retidos); entidade `payment` → o pedido do pagamento (valor diferente no webhook e na
conferência); entidade `checkout_session` → o pedido da sessão (aprovada em sessão que falhou, cobrança retida e em disputa, exceto retida por conflito, que não tem
pedido ligado). A entidade vence o `orderId` solto no detalhe. Os ids vêm validados como UUID e o número só com dígitos. Um teste lê o código dos gravadores da auditoria e
falha se algum deixar de gravar a entidade ou o detalhe que o e-mail espera.

## O que NÃO muda
O e-mail continua sem senha, token, CPF/CNPJ, e-mail ou telefone de cliente, IP completo, valores de pagamento, ids do provedor ou texto livre: **só o número do
pedido** é novo (o mesmo número que o dono vê no painel e que o cliente recebe). O alerta continua só informativo (nada é bloqueado ou alterado por ele). O botão só
abre o site da loja e **sempre pede login** no painel.

## Impacto
- Código: `alert-rules.ts` (funções puras que dizem de onde sai o pedido), `alert-orders.ts` (3 leituras curtas, só de leitura, para trocar ids por número), uma chamada em
  `alerts.service.ts` e `alert-email.ts` (resumo, linhas e botão). Sem schema, migration, dado novo, job novo ou mudança de fila/envio (o caminho de envio de e-mails não
  é tocado).
- Docs: `ALERTAS_SEGURANCA_EMAIL.md` §3 e o capítulo 8.5 do Manual (que descrevia o botão antigo).
- Tela: um e-mail (capturas claro/escuro para o "sim" do dono).

## Cenários de falha (todos com teste)
- Falha nas consultas que acham o número do pedido: o e-mail **sai**, com o resumo por motivo, **sem número** e dizendo **"pedido não identificado — procure em Pedidos"**
  (nunca "sem pedido ligado"); o botão é "Abrir Pedidos".
- Pedido da auditoria que não existe mais ou id estranho (não UUID): "pedido não identificado" e nenhum link inventado.
- Várias ocorrências do mesmo pedido e motivo (webhook repetido): uma linha com a contagem.
- Enxurrada: o resumo por motivo conta **todas** as ocorrências lidas; só as 200 mais recentes têm o pedido procurado; as linhas escritas são 10; "… e mais N" fecha a conta.
  Se a leitura bateu no teto de linhas (`capped`), o aviso de corte aparece no lugar do "e mais N" (a contagem é "N ou mais").
- Cobrança sem pedido (órfã) sozinha: "sem pedido ligado" e botão para Pedidos.
- Acesso de outra pessoa: o link só abre com login no painel (como qualquer `/admin/*`); o e-mail só vai ao destino de alertas já configurado.

## Rollback
Reverter o commit: o e-mail volta ao formato anterior (contagens por tipo e botão para o Centro de atenção). Sem dado a desfazer.
