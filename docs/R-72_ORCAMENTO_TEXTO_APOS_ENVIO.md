# R-72 — texto de quem pediu só aparece na consulta depois do envio do orçamento

> Decisão do dono do projeto (10/10/2026, sessão do arquiteto): fazer. Análise de impacto e rollback escritos ANTES da
> implementação (regra do `CLAUDE.md`). Risco: `RISK_REGISTER.md` R-72 (resíduo).

## Problema
O pedido de orçamento é público e o e-mail é digitado por quem pede, como em qualquer formulário de contato. O limite por
IP/e-mail (R-72) reduz o volume, mas **um** pedido basta. Quem souber o e-mail de um cliente faz um pedido com esse e-mail e
o texto que escreveu aparece na consulta dele, numa página da loja ("Seus orçamentos"). Por exemplo: "Promoção: pague no
link…", um item descrito com um telefone de golpe ou o nome "Equipe Infinity Oficial". Prova:
`tests/db/r72-quote-pending-view.test.ts`, que falha no código anterior (`docs/evidence/r72/before.log`).

## Regra nova
Na visão do CLIENTE (`listCustomerQuotes` e `findCustomerQuote`, lista e detalhe), o que o **visitante escreveu** só aparece
depois que a equipe **enviou** o orçamento (`sentAt` preenchido):
- observações (`message`);
- itens descritos à mão (sem produto do catálogo);
- nome e empresa.

Antes do envio aparecem:
- número, data e situação;
- quantidades e valores;
- itens do catálogo, com o nome que vem da loja.

Itens descritos à mão aparecem como "Item descrito no seu pedido", com uma nota explicando por quê. A mudança vale para
todas as situações sem envio: recebido, em análise, recusado ou vencido sem envio. Ela vale também para pedido falso que a
equipe recusa direto, que nunca mostra o texto.

Por que o critério é "enviado", e não "aberto pela equipe": a equipe pode recusar direto um pedido falso (`new_ →
rejected`). Com "aberto", o texto plantado apareceria justamente no pedido falso.

## Impacto
- **Onde muda:** só a visão do cliente. O painel continua mostrando tudo. O pedido, a conversão em pedido, os e-mails, os
  valores e a decisão (aprovar ou recusar, que só existe depois do envio) não mudam.
- **Cliente legítimo:** até o orçamento ser enviado, não vê na consulta as próprias observações nem os itens que descreveu à
  mão. Ele mesmo os escreveu, e eles aparecem assim que a proposta chega. Quantidades e itens do catálogo continuam visíveis.
- **Dados:** a regra é aplicada no SERVIÇO; a tela não recebe o texto escondido. Sem migration, sem schema e sem
  configuração.
- **Resíduo que fica:** a vítima ainda vê na lista um pedido que não fez, mas sem nenhum texto de quem pediu: "Recebido",
  ou "Recusado" se a equipe recusar. A lista não esconde orçamentos recusados. O texto só apareceria se a equipe ENVIASSE o
  orçamento falso, e ela lê o pedido inteiro no painel antes de precificar e enviar.

## Rollback
Reverter o commit. Não há dado novo, migration nem configuração; a visão anterior volta inteira.

## Provas
- `tests/db/r72-quote-pending-view.test.ts`:
  - pedido com o e-mail de outra pessoa: nada do texto plantado na lista nem no detalhe;
  - recusa direta: nunca mostra;
  - pedido legítimo enviado: mostra tudo.
- Capturas da tela do cliente, antes e depois, para a aprovação visual do dono.
