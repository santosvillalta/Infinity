# R-72 — texto de quem pediu só aparece na consulta depois do envio do orçamento

> [Índice da documentação](../README.md) › **Segurança**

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
- itens do catálogo, com o nome que vem da loja;
- o item do pedido de **manutenção** ("Avaliação técnica de painel de LED (manutenção)"), que é fixo da loja
  (`config/maintenance.ts`) e não escrito pelo visitante. O relato do visitante fica nas observações, que seguem a regra.

Os outros itens sem produto do catálogo aparecem como "Item do pedido", com uma nota explicando por quê. Isso vale também
para um item livre que a equipe incluiu antes de enviar. A nota diz "aparece aqui quando a equipe enviar o orçamento"
enquanto o pedido está aberto, e "não aparece nesta consulta, porque o orçamento não chegou a ser enviado" quando ele foi
recusado ou venceu sem envio.

A mudança vale para todas as situações sem envio: recebido, em análise, recusado ou prazo encerrado sem envio. Ela vale
também para pedido falso que a equipe recusa direto, que nunca mostra o texto. Depois do envio, o texto continua visível
nos estados seguintes (aprovado, recusado pelo cliente, virou pedido), porque o critério é `sentAt`, e não o status.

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
  "Em análise", "Recusado" (se a equipe recusar) ou "Prazo encerrado" (o job vence o pedido depois da validade). A lista
  não esconde esses orçamentos. O texto só apareceria se a equipe ENVIASSE o orçamento falso, e ela lê o pedido inteiro no
  painel antes de precificar e enviar.
- **Observação preexistente (fora deste PR):** a tela promete "avisar por e-mail quando o orçamento estiver pronto", mas o
  sistema não manda e-mail no envio (o único e-mail do fluxo é o do código de acesso). Hoje o aviso depende da equipe. Com
  esta regra, o cliente depende ainda mais desse aviso para voltar à consulta. Registrado para decisão do dono: e-mail
  automático de "orçamento pronto", ou mudar o texto da tela.

## Rollback
Reverter o commit. Não há dado novo, migration nem configuração; a visão anterior volta inteira.

## Provas
- `tests/db/r72-quote-pending-view.test.ts` (4 testes):
  - pedido com o e-mail de outra pessoa: nada do texto plantado na lista nem no detalhe, e nenhum id interno ou tipo do
    orçamento na saída;
  - recusa direta: nunca mostra;
  - pedido legítimo enviado: mostra tudo, e continua mostrando depois do aceite;
  - manutenção: o item fixo da loja aparece antes do envio; o relato do visitante, não.
- Antes/depois: `docs/evidence/r72/before.log` (3 falhas no código anterior a `8023d38`), `before-review.log` (o teste da
  manutenção falha em `8023d38`, achado da revisão independente), `after.log` (4/4).
- Capturas da tela do cliente, antes e depois, para a aprovação visual do dono.
