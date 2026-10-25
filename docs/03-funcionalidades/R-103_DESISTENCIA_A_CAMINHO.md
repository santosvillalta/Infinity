# R-103 — desistir pelo site com o pedido a caminho

> [Índice da documentação](../README.md) › **Funcionalidades**

> Achado M-6 da revisão independente do PR #38 (11/10/2026), registrado como R-103 (MEDIUM, lei). Decisões da coordenação
> (11/10, técnicas e de obrigação legal; o dono vê de manhã e pode vetar): opção A, texto sem prometer "recusar a entrega",
> frete de volta pela loja. Branch `claude/r103-withdraw-in-transit`, empilhada no #38 (que reescreveu o pós-venda). Escrito
> ANTES da implementação (regra do `CLAUDE.md`: pedido e pós-venda).

## Problema
Hoje o cliente pode pedir **cancelamento** só até o pedido ser postado, e **devolução** só depois da entrega. No meio, com o
pedido postado e a caminho, o site não oferece nenhum botão. Ele só consegue desistir pelo WhatsApp ou pelo e-mail.

Pela lei, a pessoa tem 7 dias a partir do recebimento (CDC art. 49). Ela pode se manifestar antes disso, e a manifestação tem
de ser possível pelo mesmo meio da compra, isto é, pelo site (Decreto 7.962, art. 5º §1º).

## Regra nova (opção A)
- **Quando:** o pedido está a caminho.
  - Vale quando o pedido está "enviado", ou quando o envio está postado ou em trânsito, mesmo que o pedido ainda conste "em
    preparação".
  - O pedido precisa estar pago, em preparação ou enviado. Pedido estornado, cancelado ou não pago nunca está "a caminho"
    (revisão do PR #48, M-1).
  - Não vale com o envio devolvido ou extraviado; nesses casos, o atendimento cuida.
- **O que o cliente vê:**
  - na página do pedido (com ou sem conta) e em "Minha conta", o botão **"Desistir da compra"**;
  - o mesmo formulário da devolução (sem foto, texto opcional), mas só com motivos de desistência que fazem sentido antes de
    receber: "Desistência", "Não é compatível com meu equipamento" e "Outro motivo". Ficam de fora "Produto chegou danificado"
    e "Recebi um produto diferente" (só existem depois de receber) e "Quero trocar o produto" (troca não é desistência). O
    servidor recusa esses motivos com o pedido a caminho, mesmo que alguém chame a ação direto;
  - abaixo dos motivos, a linha **"Já recebeu e o produto veio com defeito ou diferente do pedido? Fale com o atendimento."**,
    com link (revisão do PR #48, M-4). Sem rastreio, o pedido só passa a "entregue" quando a equipe confirma a entrega; quem
    já recebeu com defeito não deve virar "desistência";
  - confirmação na tela e por e-mail: **"Registramos sua desistência. Quando o pedido chegar, você pode devolvê-lo sem custo;
    a equipe envia as instruções por e-mail. O valor integral é devolvido assim que o produto voltar à loja; a equipe confirma
    o estorno por e-mail."** (decisão do dono, 11/10, F = opção 2; ver "Ajustes do dono");
  - no formulário e no cartão da solicitação (enquanto ativa), o botão **"Como fazer a devolução"**, que abre uma janela com o
    passo a passo (ver "Ajustes do dono");
  - nada promete "recusar a entrega": ainda não se sabe a transportadora, e recusar pode gerar custo.
- **No sistema:** a desistência é uma **solicitação de devolução** comum. Não há tipo novo nem migration. "Pedida antes da
  entrega" é derivado: uma devolução com motivo de desistência, criada antes da **primeira** data de entrega conhecida, ou
  ainda sem entrega. A primeira data é a do envio (rastreio) ou a do pedido (confirmada pela equipe), a mesma fonte da
  elegibilidade (revisão do PR #48, M-2). Troca, "danificado" e "produto diferente" nunca recebem a marca.
- **No painel (pós-venda):**
  - o selo **"Pedida antes da entrega"** aparece junto com o de arrependimento, que já existia (antes da entrega, conta como
    dentro do prazo);
  - nota para a equipe, só enquanto a solicitação está ativa:
    - conferir no rastreio se o pedido já foi entregue;
    - tentar interceptar ou recusar a entrega com a transportadora, quando for possível;
    - se não, autorizar a devolução quando o pedido chegar, mandando ao cliente um **código de postagem pago pela loja**; nunca
      pedir que ele pague o frete de volta;
  - **quando estornar** (revisão do PR #48, M-3; **decisão do dono, 11/10: F = opção 2, estornar quando o produto voltar**):
    - em toda **devolução** por arrependimento (a caminho ou depois de receber), o painel mostra **"Arrependimento (7 dias) —
      estornar quando o produto voltar"** e o aviso "devolva o valor integral, inclusive o frete pago na compra, assim que o
      produto voltar à loja";
    - o **cancelamento** por arrependimento (antes de postar, nada a voltar) continua **"estornar logo"**;
    - o texto ao cliente diz o mesmo momento ("assim que o produto voltar à loja");
    - **risco aceito pelo dono:** a coordenação recomendou a opção 1 (estornar logo), pelo Decreto 7.962/2013, art. 5º §3º, que
      manda comunicar de imediato a administradora do cartão ou a instituição de pagamento para a transação não ser lançada ou
      ser estornada. O dono escolheu a opção 2 e aceitou o risco legal (registrado no R-103 do `RISK_REGISTER.md`, sem número
      novo);
    - **nada é estornado automaticamente.**
- **O cancelamento já postado** deixa de dizer "Fale com o atendimento" quando a desistência pelo site está disponível.

## Frete de volta e valor integral (conferido; corrigido na revisão do PR #48, M-5)
- **O código não cobra nada do cliente nem desconta do estorno.**
- **Em produção, o envio de volta é manual.**
  - Nenhum provedor real gera etiqueta reversa: o Melhor Envio tem `reverseLabel: false`. A geração pelo provedor
    (`createReturnShipment` no modo `provider`) só funciona com o adaptador de teste.
  - A equipe registra o envio reverso à mão.
- **"Sem custo" depende de um procedimento da equipe**, que agora está escrito na nota do painel:
  - mandar ao cliente um código de postagem pago pela loja (por exemplo, autorização de logística reversa ou etiqueta comprada
    na conta da loja);
  - nunca pedir que ele pague.
- **Se o cliente pagar a postagem mesmo assim:** no Checkout Pro, o estorno do pedido não tem como incluir esse valor. O
  ressarcimento é separado, fora do sistema, com revisão humana.
- Quando houver etiqueta reversa por provedor real, vale o **R-105 (d)**: a etiqueta aberta pela conta precisa respeitar a
  marca do pedido feito sem conta. Está registrado no `LAUNCH_READINESS.md`.
- **Estorno:** no Checkout Pro, a única forma de pagamento em produção, o estorno é feito à mão no painel do Mercado Pago (R-45 /
  A-10). O aviso de arrependimento do painel passa a dizer **"valor integral, inclusive o frete pago na compra"**.
- **Resíduo (estorno pelo sistema):** o teto do estorno de devolução feito pelo sistema (`returnRefundCeiling`) conta só os
  itens recebidos e deixa o frete de fora ("política não definida").
  - O frete de ida só sai como ajuste manual (`refundPayment`, motivo `adjustment`), e o risco é esquecer esse segundo passo.
  - Vale para a cobrança direta, que está desligada, e também se o A-10 for revertido (estorno pela Infinity).
  - Registrado como **R-107** (LOW). Corrigido no código em `docs/04-pagamentos/R-146_R-148_CUPOM_E_FRETE.md`: na desistência em
    7 dias o teto já soma a parte proporcional do frete de ida; o painel avisa para **não** lançar esse frete de novo como ajuste.

## O que NÃO muda
- Cancelamento antes da postagem.
- Devolução depois da entrega.
- Pagamento, estoque, estorno e transições do pedido.
- A regra de uma solicitação ativa por pedido e tipo.
- O limite por cliente.
- O acesso: conta dona ou permissão do pedido (R-71/R-87).

## Impacto
- Telas com texto novo: página do pedido, "Minha conta" e painel. Vão para aprovação do dono, com capturas.
- E-mail da solicitação com o próximo passo novo para a desistência.
- Sem migration. **Rollback:** reverter o PR. As desistências registradas continuam sendo devoluções comuns.
  - Depois do rollback, o painel perde o selo "Pedida antes da entrega", que é derivado.
  - A equipe identifica as desistências em aberto pelo motivo "Desistência" e pela data: criadas antes da entrega. A
    auditoria `after_sales.created` guarda a situação do pedido na criação (`orderStatus: shipped`).

## Cenários de falha (regra do dono)
- **Clique duplo:** a mesma regra de uma devolução ativa por pedido devolve a mesma solicitação.
- **Concorrência com a entrega** (o pedido muda para "entregue" enquanto o cliente desiste): o pedido fica travado
  durante a criação. Antes da entrega, conta como "pedida antes da entrega"; depois, vira devolução normal. As duas são
  permitidas.
- **Envio devolvido ou extraviado:** o botão não aparece; o atendimento cuida.
  - Hoje nenhum fluxo grava essas situações no envio.
  - Na prática, quem fecha o caminho é o pedido estornado ou cancelado: sem botão e sem "Desistir" no cancelamento (M-1).
- **Entregue pelo rastreio com o pedido ainda "enviado"** (a entrega automática do pedido vem desligada): vira devolução
  normal, sem a marca e sem o e-mail de desistência. Continua assim depois que a equipe confirma a entrega (M-2).
- **Já recebeu, mas a equipe ainda não confirmou a entrega:** a linha "Fale com o atendimento" no formulário, e a nota do painel
  manda conferir o rastreio (M-4).
- **Motivo fora da lista de desistência** (chamada direta, sem a tela): o servidor recusa ("Escolha um motivo da lista.") e
  nada é criado.
- **Acesso de outra pessoa:** sem permissão do pedido, "pedido inexistente" (R-87).
- **Atraso ou provedor fora:** nada depende de provedor externo. O e-mail falhar não desfaz a solicitação, como já acontecia.

## Testes (antes da implementação)
- `src/modules/after-sales/__tests__/after-sales-model.test.ts`:
  - a caminho, a devolução é permitida com `beforeDelivery`;
  - com o envio postado e o pedido em preparação, também;
  - com o envio devolvido ou extraviado, não;
  - entregue continua devolução normal.
- `tests/db/r103-withdraw-in-transit.test.ts`:
  - quem comprou sem conta desiste pela página do pedido com o pedido a caminho;
  - pela conta, também;
  - e-mail com o texto definido, sem "recusar";
  - painel com "pedida antes da entrega" e o selo de arrependimento;
  - clique duplo devolve a mesma solicitação;
  - permissão de outro pedido não serve;
  - a caminho, motivo "danificado", "produto diferente" ou "troca" é recusado e nada é criado;
  - depois da entrega, a devolução não é marcada.

## Revisão independente (PR #48, SHA `ecc11da`) e correções
A revisão (Opus 5.5, reviewer + financial) concluiu PODE SEGUIR, sem BLOQUEANTE nem ALTA. Os testes novos foram escritos
antes da correção e falharam no código revisado (`docs/evidence/r103/review-before.log`).

| Achado | Correção |
|---|---|
| M-1: pedido estornado ou cancelado com envio postado voltava a mostrar "Desistir" | Exige pedido pago, em preparação ou enviado (testes de modelo e de banco) |
| M-2: a marca usava só a data do pedido; com rastreio, devolução normal recebia o e-mail de desistência | Primeira data entre envio e pedido; só motivos de desistência (testes de modelo e de banco) |
| M-3: o painel dizia "estornar logo", e o cliente lia "depois que o produto voltar" | Na 1ª correção virou "estornar quando voltar". A coordenação **vetou** (Decreto 7.962 art. 5º §3º) até a decisão do dono, e o texto ao cliente ficou neutro. **Decisão do dono (11/10): F = opção 2**: na devolução, painel e cliente dizem "quando o produto voltar"; o cancelamento continua "estornar logo" (ver "Ajustes do dono") |
| M-4: quem já recebeu, mas não teve a entrega confirmada, aparece como "a caminho" | Linha "Fale com o atendimento" no formulário; a nota do painel manda conferir o rastreio |
| M-5: o documento dava como certa uma etiqueta reversa que não existe em produção | Seção do frete reescrita; procedimento na nota da equipe; menção ao R-105 (d) |
| B-1: asserção afrouxada; faltavam testes | `toEqual` com `beforeDelivery: false`; motivos aceitos; a solicitação existente volta marcada |
| B-2: texto do R-107 | Corrigido (ajuste manual; também se o A-10 for revertido) |
| B-3: a nota aparecia em solicitação encerrada | Só enquanto ativa (o selo continua, porque é histórico) |
| B-4: "seu e-mail" na conta | "o e-mail da compra" |
| B-5: `registerShipment` regride a situação do envio | **R-108** (LOW; resolver antes de ligar o rastreio real) |
| B-6: a tela não se atualiza quando o cancelamento falha porque o pedido acabou de ser postado | PR dos baixos |
| B-8: na conta, a desistência a caminho oferece envio de fotos | PR dos baixos (não faz mal) |
| B-9: rollback | Seção "Impacto" |

## Ajustes do dono (aprovação "com ajustes", 11/10/2026)
Os testes foram escritos e rodados antes do código destes ajustes (`docs/evidence/r103/owner-before.log`); este texto entrou
no mesmo commit do código (revisão do delta, B-7).

- **(a) "Como fazer a devolução".** Um botão de verdade (não depende de passar o mouse) abre uma janela nativa (`<dialog>`
  com `showModal`): o navegador prende o foco, fecha com Esc e devolve o foco ao botão. Ela tem título ligado
  (`aria-labelledby`), lista numerada e o botão "Fechar"; tocar fora da janela também fecha. Passos:
  1. Receba o pedido normalmente.
  2. Aguarde o e-mail da nossa equipe com as instruções e o código de postagem pago pela loja — você não paga o frete de volta.
  3. Embale o produto com todos os itens, de preferência na embalagem original.
  4. Poste no local indicado no e-mail, usando o código de postagem.
  5. Quando o produto voltar à loja, devolvemos o valor integral, inclusive o frete pago na compra, e confirmamos o estorno por
     e-mail.

  O texto não cita transportadora (ainda não se sabe qual). Aparece em dois lugares:
  - no formulário de desistência a caminho;
  - no cartão da solicitação, enquanto ela está ativa e é uma devolução pedida antes da entrega. Vale na página do pedido
    (com ou sem conta) e em "Minha conta".

  Para isso, a lista de solicitações do cliente (`listCustomerAfterSales`) passa a trazer `beforeDelivery`. Ele é calculado
  pela mesma regra do painel (`requestedBeforeDelivery` com a primeira data de entrega). O campo só diz "desistência a
  caminho" e não expõe dado novo.
- **(b) Decisão F = opção 2: estornar quando o produto voltar.**
  - Os selos e avisos passam a depender do **tipo** (`withdrawalBadge(tipo, pago)` e `withdrawalHint(tipo)` em
    `config/after-sales.ts`):
    - devolução por arrependimento: "estornar quando o produto voltar";
    - cancelamento: "estornar logo";
    - sem pagamento aprovado: só "Arrependimento (7 dias)".
  - O texto ao cliente (tela e e-mail) diz "O valor integral é devolvido assim que o produto voltar à loja; a equipe confirma o
    estorno por e-mail.".
  - **Risco aceito pelo dono:** a coordenação recomendou a opção 1 pelo Decreto 7.962 art. 5º §3º. Está registrado na linha do
    R-103 do `RISK_REGISTER.md`.
- **Impacto:**
  - só textos e uma janela de ajuda;
  - nenhuma mudança em pagamento, estorno, estoque, pedido, acesso ou banco, e nenhuma migration;
  - o painel continua só destacando: nada é estornado sozinho.
- **Cenários de falha:**
  - **Navegador sem `<dialog>`** (muito antigo): o botão não abre a janela. O formulário, a confirmação e o e-mail continuam
    com o texto, e o atendimento continua na página. Todos os navegadores atuais têm `<dialog>`.
  - **Clique duplo no botão:** `showModal` numa janela já aberta não faz nada.
  - **Solicitação recusada ou encerrada:** a janela some do cartão (só aparece enquanto ativa).
  - **Devolução depois da entrega ou troca:** não mostra a janela, porque os passos são os da desistência a caminho.
  - **Acesso de outra pessoa:** inalterado; a lista continua exigindo a conta dona ou a permissão do pedido.
  - **A devolução se perde no caminho de volta** (postagem paga pela loja e comprovada, mas o produto não chega). O sistema
    não estorna sozinho. É decisão humana, e o caminho é este:
    - a equipe abre o caso com a transportadora e decide o estorno com o comprovante de postagem, anotando na solicitação
      (revisão do delta, B-6);
    - o estorno da devolução fica travado até ela ser marcada como **recebida**, e o produto não chegou. Por isso **não
      registre como recebido o que não chegou**: isso criaria um estorno sem prova;
    - se a decisão for estornar, **hoje o caminho é só o painel do Mercado Pago** (Checkout Pro, A-10): o servidor recusa
      qualquer estorno pelo painel da loja numa cobrança do Checkout Pro, inclusive o ajuste. O ajuste manual do pedido só
      existe para pagamento fora do Checkout Pro (cobrança direta, desligada) ou se o A-10 for revertido. O motivo vai na
      observação interna do pedido (revisão do delta, D-2; baixos parte 3, N-1 da conferência).
- **Rollback:** reverter os commits dos ajustes, na ordem inversa: primeiro o das BAIXA da revisão (`0a71f1a`), depois o dos
  ajustes do dono (`713c53c`); o das BAIXA depende do dos ajustes do dono. Os textos voltam a "estornar logo" ou ao texto
  neutro, e a janela some. Não há dado gravado a desfazer (revisão do delta, D-3).
- **Testes** (os do texto do dono falham antes e passam depois; na revisão do delta, B-1 e B-3 são de cobertura e já passavam
  no código anterior, só o B-8 falha antes — `docs/evidence/r103/README.md`):
  - `config/__tests__/after-sales-withdrawal.test.ts`: selo e aviso por tipo, texto ao cliente e os 5 passos;
  - `src/components/store/__tests__/return-how-to.test.ts`: botão `type="button"`, `<dialog>` com título ligado, 5 passos e
    "Fechar";
  - `tests/db/r103-withdraw-in-transit.test.ts`: e-mail com o texto novo, e a solicitação vista pelo cliente volta com
    `beforeDelivery: true`;
  - revisão do delta (`0a71f1a`):
    - B-1: a visão do cliente também é conferida no caso negativo (devolução comum sem a marca);
    - B-3: o rótulo tem de estar dentro do botão;
    - B-8: só o cancelamento diz "estornar logo".
- **Textos ao cliente para o dono decidir (B-5 da revisão do delta, D-5)** — dono: Eduardo; fecha com o "sim" ou o ajuste dele.
  Não mudam a decisão F = opção 2:
  - a janela diz "Receba o pedido normalmente", enquanto a nota da equipe manda tentar interceptar ou recusar a entrega
    quando der;
  - quando a devolução chega, o cartão diz "Ele vai passar por análise", o que pode soar como condição para o estorno.

## Como ficou (11/10/2026)
- **1ª rodada** (`before.log`, `before-motivos.log`, `after.log`, `e2e.log`):
  - os testes escritos antes falharam no código antigo;
  - depois: modelo 8/8, R-103 5/5, R-87 19/19, delta do R-87 4/4, pós-venda 10/10, conta 17/17, devoluções 20/20 e
    endurecimento 11/11;
  - E2E `pos-compra` + `conta`: 16/16;
  - o motivo restrito foi acrescentado ao revisar as capturas e também falhou antes.
- **Rodada da revisão** (`review-before.log`, `review-after.log`, `review-e2e.log`):
  - os testes de M-1 e M-2 falharam no `ecc11da`. No M-2, a prova do comportamento é o teste de banco; o de modelo falha também
    porque a função mudou de assinatura. Os testes do B-1 (motivos aceitos, solicitação existente marcada) são de cobertura e
    passaram, como esperado;
  - depois: modelo 9/9, R-103 7/7 e as demais suítes iguais;
  - typecheck e lint limpos (`docs/evidence/r103/review-checks.log`);
  - E2E 16/16.
- **Capturas** (servidor local de teste, computador e celular):
  - topo do pedido enviado;
  - botão "Desistir da compra";
  - formulário com "Fale com o atendimento";
  - confirmação;
  - lista do painel com o selo;
  - detalhe com a nota e o aviso de arrependimento ("estornar logo").
  A rodada 3 refez as capturas depois do veto do M-3: texto neutro na confirmação; painel com "estornar logo".
  Ficam com a coordenação, para a aprovação do dono.
- **Rodada 4: ajustes do dono** (`owner-before.log`, `owner-after.log`, `owner-e2e.log`):
  - incorpora a `main` com o #38;
  - pop-up "Como fazer a devolução" e decisão F = opção 2;
  - capturas novas: formulário com o botão, janela aberta, confirmação, cartão da solicitação, selo e aviso do painel;
    computador e celular.
- `tests/db/r87-guest-orders.test.ts`: a asserção da solicitação existente voltou a ser exata (`toEqual`), agora com
  `beforeDelivery: false`.
