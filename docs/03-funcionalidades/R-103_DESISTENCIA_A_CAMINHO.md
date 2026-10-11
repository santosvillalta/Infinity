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
- **Quando:** o pedido está a caminho. Isso vale quando o pedido está "enviado", ou quando o envio está postado ou em trânsito,
  mesmo que o pedido ainda conste "em preparação". Não vale com o envio devolvido ou extraviado; nesses casos, o atendimento
  cuida.
- **O que o cliente vê:**
  - na página do pedido (com ou sem conta) e em "Minha conta", o botão **"Desistir da compra"**;
  - o mesmo formulário da devolução (sem foto, texto opcional), mas só com motivos de desistência que fazem sentido antes de
    receber: "Desistência", "Não é compatível com meu equipamento" e "Outro motivo". Ficam de fora "Produto chegou danificado"
    e "Recebi um produto diferente" (só existem depois de receber) e "Quero trocar o produto" (troca não é desistência). O
    servidor recusa esses motivos com o pedido a caminho, mesmo que alguém chame a ação direto;
  - confirmação na tela e por e-mail: **"Registramos sua desistência. Quando o pedido chegar, você pode devolvê-lo sem custo;
    a equipe envia as instruções por e-mail. O valor é devolvido integralmente depois que o produto voltar."**;
  - nada promete "recusar a entrega": ainda não se sabe a transportadora, e recusar pode gerar custo.
- **No sistema:** a desistência é uma **solicitação de devolução** comum. Não há tipo novo nem migration. "Pedida antes da
  entrega" é derivado: a solicitação foi criada antes da data de entrega do pedido, ou o pedido ainda não foi entregue.
- **No painel (pós-venda):**
  - o selo **"Pedida antes da entrega"** aparece junto com o de arrependimento, que já existia (antes da entrega, conta como
    dentro do prazo);
  - nota para a equipe: tentar interceptar ou recusar a entrega com a transportadora, quando for possível; se não, autorizar a
    devolução quando o pedido chegar;
  - logo abaixo, o aviso de arrependimento (que já existia) diz o resto: valor integral, inclusive o frete pago na compra; frete
    de volta pela loja; **nada é estornado automaticamente.**
- **O cancelamento já postado** deixa de dizer "Fale com o atendimento" quando a desistência pelo site está disponível.

## Frete de volta e valor integral (conferido)
- **Etiqueta reversa:** é gerada pela conta da loja no provedor de logística (`createReturnShipment`), e o custo é da loja. Nada
  é cobrado do cliente nem descontado do estorno. O envio manual também não cobra nada.
- **Estorno:** no Checkout Pro, a única forma de pagamento em produção, o estorno é feito à mão no painel do Mercado Pago (R-45 /
  A-10). O aviso de arrependimento do painel passa a dizer **"valor integral, inclusive o frete pago na compra"**.
- **Resíduo (cobrança direta, desligada):** o teto do estorno de devolução feito pelo sistema (`returnRefundCeiling`) conta só
  os itens recebidos e deixa o frete de fora ("política não definida"). Na desistência, isso deixaria de devolver o frete de
  ida. Registrado como **R-107** (LOW), para resolver antes de religar a cobrança direta.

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

## Cenários de falha (regra do dono)
- **Clique duplo:** a mesma regra de uma devolução ativa por pedido devolve a mesma solicitação.
- **Concorrência com a entrega** (o pedido muda para "entregue" enquanto o cliente desiste): o pedido fica travado
  durante a criação. Antes da entrega, conta como "pedida antes da entrega"; depois, vira devolução normal. As duas são
  permitidas.
- **Envio devolvido ou extraviado:** o botão não aparece; o atendimento cuida.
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

## Como ficou (11/10/2026)
- **Testes antes da correção** (`docs/evidence/r103/before.log`): o modelo falhou em 2 casos e o teste de banco em 3 de 4. O
  motivo restrito foi acrescentado depois, ao revisar as capturas, e também falhou antes (`before-motivos.log`).
- **Depois** (`after.log`):
  - modelo 8/8;
  - R-103 5/5;
  - R-87 19/19 e delta do R-87 4/4;
  - pós-venda 10/10;
  - conta 17/17;
  - devoluções 20/20;
  - endurecimento 11/11;
  - typecheck e lint limpos.
- **E2E** (`e2e.log`): `pos-compra` + `conta`, 16/16, no build de produção local. Em "Minha conta" (cliente de teste), o pedido enviado mostra
  "Desistir da compra" e não mostra "Solicitar cancelamento".
- **Capturas** (servidor local de teste, computador e celular): topo do pedido enviado, botão, formulário, confirmação, lista
  do painel com o selo e detalhe com a nota. Ficam com a coordenação para a aprovação do dono.
- `tests/db/r87-guest-orders.test.ts`: uma asserção passou de `toEqual` para `toMatchObject`, porque a visão ganhou o campo
  `beforeDelivery`. A regra testada não mudou.
