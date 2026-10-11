# R-102 — evidências

- `before.log`: `tests/db/r102-quote-accepted-values.test.ts`, escrito ANTES, sobre o código do PR #37 então (`5757976`; a base atual do PR é o `65a96fc`, que só muda a checagem do envio e documentos) → **6 de 6
  falham**: no orçamento aceito, preço, quantidade, itens, desconto e frete mudavam; não havia como reabrir um aceito; não
  havia foto do aceite; a conversão usava os valores atuais sem conferir; a aprovação passava com o total visto antigo; a
  action não exigia o total visto.
- `after.log`: o teste do A2 falhando ANTES da correção; depois, o arquivo do R-102 (**7/7**) e as suítes de orçamento, uma por
  vez (admin-flow 8, checkout-pro 2, review-fixes 11, quotes 9, sec01 25 + 30, email-lookup 13, R-73(e) 6, R-72 4,
  checkout 13, ações 2, validade 2); E2E de orçamento **7/7**. `typecheck` e `lint` sem erros; `build` compila (só o `EPERM`
  de link simbólico do Windows na etapa `standalone`).
- Capturas (painel do orçamento aceito: valores travados, aviso e "Reabrir para análise"; mensagem ao cliente quando os
  valores mudaram com a página aberta) vão para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Validade do orçamento (conferência pedida pela coordenação, 11/10)
- `validade-before.log`: 3 falhas — a validade padrão nascia no horário exato do pedido (ex.: 02:59 em vez de 23:59 em
  Brasília) e o serviço gravava "AAAA-MM-DD" como meia-noite UTC (~27 h antes do fim do dia). O helper novo não existia.
- `validade-after.log`: unidade 3/3, R-102 9/9, manutenção 17/17, orçamentos 9/9, admin-flow 8/8, R-73(e) 6/6, SEC-01 30/30.

## Revisão independente do PR #43 (M1, M2, B1–B9)
- `review-before.log`: os testes novos rodando com `src` e `config` do `ab87e5c` (testes deste commit) → **10 falhas** pelos
  motivos certos: o serviço aprovava sem os valores vistos, o painel marcava "aceito", a impressão digital não existia
  (troca com o mesmo total passava), a action aceitava o campo antigo do total.
- `review-after.log`: só as suítes afetadas, uma por vez — impressão digital 2/2, validade 3/3, R-102 17/17, ações 3/3,
  admin-flow 8/8, checkout-pro 2/2, email-lookup 13/13, review-fixes 11/11, quotes 9/9, R-73(e) 6/6, SEC-01 25/25 e 30/30,
  R-72 4/4, manutenção 17/17, checkout 13/13. Duas expectativas antigas mudaram de propósito (2ª rodada no fim do arquivo):
  a corrida "edição × aprovação" agora aceita os dois desfechos certos (a aprovação com valores antigos é recusada) e a
  mensagem da conversão sem frete.

## Conferência do delta `ab87e5c..67589cb` (D1–D6)
- `delta-before.log`: D1 (aprovação com item sem preço) e D2 (total gravado velho) falham no código anterior; a impressão sem
  o total também. Os testes do D5 (só cobertura) já passavam.
- `delta-after.log`: impressão 3/3, validade 3/3, R-102 21/21, ações 3/3, admin-flow 8/8, checkout-pro 2/2, email-lookup 13/13,
  review-fixes 11/11, quotes 9/9, R-73(e) 6/6, SEC-01 25/25 e 30/30, R-72 4/4, manutenção 17/17, checkout 13/13; E2E de
  orçamento 7/7 (com as asserções novas do D3). Primeira tentativa do D2 (impressão com o total GRAVADO) mostrou que a recusa
  desfazia o recálculo e o cliente ficaria preso — por isso a correção final calcula o total dos itens na página.


## Incorporação da `main` com o #38 (R-87), o #42, o #49, o #50 e o #41, em 11/10
Houve conflito de código em `checkout.service.ts`, na conversão do orçamento em pedido. Ficaram as três regras juntas:
- **R-102:** todas as conferências do pedido contra a foto do aceite (impressão digital, total, desconto, frete e itens).
- **R-102 A2, decisão do dono:** o frete do orçamento é sempre `quoted`.
- **R-87:** `upsertCustomer(tx, input, null, quote.customerId)` não altera o cliente ligado pelo e-mail, e o pedido sai
  marcado sem conta (`placedWithoutAccount: true`, que veio da `main`).

O teste do R-87 que converte orçamento veio da `main` e aprovava sem os valores vistos. Isso o R-102 recusa de propósito
("página desatualizada"). O teste passou a enviar a impressão digital, como os outros testes de orçamento.

No registro de riscos, a nota "Não entram" passa a listar R-87, R-88, R-99, R-89 e R-102.

`merge-main-r87-after.log`, rodado num banco de teste próprio (com a migration do R-102):
- typecheck sem erros;
- banco, um arquivo por vez: 167 de 168 na primeira passada; o único que falhou foi esse teste do R-87, pelo motivo acima;
  depois do ajuste, R-87 19/19;
- unidade 384/384;
- lint sem erros.

## P-1 da revisão do merge `d77fafb`: a migration foi renomeada para `20261028160000`
- `p1-migration-order-after.log`:
  - banco de teste recriado do zero;
  - `migrate status` sem pendências (41 migrations), aplicadas na ordem `…130000` (R-87), `…150000` (R-99), `…160000`
    (R-102);
  - R-102, Checkout Pro do orçamento, fluxo do painel, R-87 e checkout: **63/63**, um arquivo por vez.
- O conteúdo da migration não mudou, só o comentário com o caminho do rollback, que foi renomeado junto. Detalhes em
  `R-102_ORCAMENTO_VALORES_APOS_ACEITE.md` § "Ordem da migration".
