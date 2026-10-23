# Alerta "atenção no dinheiro": dizer QUAL pedido e levar ao pedido (M-2 da revisão do #86)

> [Índice da documentação](../README.md) › **Segurança** · e-mail de alerta: [`ALERTAS_SEGURANCA_EMAIL.md`](ALERTAS_SEGURANCA_EMAIL.md) §3

## O problema
O e-mail "Alerta de segurança: atenção no dinheiro (pagamento ou webhook)" traz **só contagens por tipo** ("2 × valor do pagamento diferente do esperado") e o
botão **"Abrir o Centro de atenção"**. O Centro de atenção **não mostra pagamento** (Manual, capítulo 3): quem segue o e-mail cai numa tela sem o dinheiro e
precisa adivinhar qual pedido é. Num alerta de dinheiro, perder tempo é o risco: o dono pode preparar e enviar um pedido cujo pagamento está em dúvida.

## O que muda
Só o **e-mail** do alerta `payment_anomaly` (nenhuma regra de quando avisar, nenhum limite, nenhuma janela, nenhum destino):
- cada ocorrência vira uma linha com o **número do pedido** ("Pedido #1234: valor do pagamento diferente do esperado"), agrupada por pedido e motivo, com a hora
  da mais recente e a contagem; os mais recentes primeiro, até o limite de linhas que o e-mail já tinha (`alertConfig.maxListed`); o resto entra em "… e mais N";
- o botão passa a **"Abrir o pedido #N"** e leva a `/admin/pedidos/<id>` do pedido da ocorrência **mais recente que tem pedido**;
- ocorrência **sem pedido ligado** (cobrança sem pedido, cobrança em conflito) aparece como "sem pedido ligado: veja o Status da loja". Se **nenhuma** ocorrência
  tem pedido, o botão é **"Abrir o Status da loja"** (`/admin/status`), onde o Manual diz que esse caso aparece;
- o texto de "o que fazer" deixa de citar o Centro de atenção: "abra o pedido e confira o pagamento antes de preparar ou enviar".

**De onde vem o pedido** (a auditoria só tem o pedido direto em alguns tipos): `after.orderId` ou a própria entidade `order` (exceções de pagamento, divergência de
estorno, criação desconhecida, ambiente, estorno sem liquidação, efeitos retidos); entidade `payment` → o pedido do pagamento (valor diferente no webhook e na
conferência); entidade `checkout_session` → o pedido da sessão (aprovada em sessão que falhou, cobrança retida e em disputa, exceto retida por conflito, que não tem
pedido ligado). Os ids vêm validados como UUID; o número vem da tabela de pedidos.

## O que NÃO muda
O e-mail continua sem senha, token, CPF/CNPJ, e-mail ou telefone de cliente, IP completo, valores de pagamento, ids do provedor ou texto livre: **só o número do
pedido** é novo (o mesmo número que o dono vê no painel e que o cliente recebe). O alerta continua só informativo (nada é bloqueado ou alterado por ele).

## Impacto
- Código: `alert-rules.ts` (funções puras que dizem de onde sai o pedido), `alerts.service.ts` (3 consultas curtas, só de leitura, para trocar ids por número),
  `alert-email.ts` (linhas e botão). Sem schema, migration, dado novo, job novo ou mudança de fila/envio (o caminho de envio de e-mails não é tocado).
- Docs: `ALERTAS_SEGURANCA_EMAIL.md` §3 e o capítulo 8.5 do Manual (que hoje descreve o botão antigo).
- Tela: um e-mail (capturas claro/escuro para o "sim" do dono).

## Cenários de falha (todos com teste)
- Falha nas consultas que acham o número do pedido: o e-mail **sai igual**, sem número e com o botão "Abrir o Status da loja" (o alerta nunca se perde por isso).
- Pedido da auditoria que não existe mais ou id estranho (não UUID): tratado como "sem pedido ligado"; nada vira link.
- Várias ocorrências do mesmo pedido e motivo (webhook repetido): uma linha com a contagem.
- Enxurrada (mais ocorrências que o limite lido): só as mais recentes são resolvidas; o resto vai na contagem ("… e mais N"), nunca some em silêncio.
- Cobrança sem pedido (órfã) sozinha: sem número, botão para o Status da loja.
- Acesso de outra pessoa: o link só abre com login no painel (como qualquer `/admin/*`); o e-mail só vai ao destino de alertas já configurado.

## Rollback
Reverter o commit: o e-mail volta ao formato anterior (contagens por tipo e botão para o Centro de atenção). Sem dado a desfazer.
