# R-102 — o pedido do orçamento sai com os valores que o cliente aprovou

> [Índice da documentação](../README.md) › **Funcionalidades**

> Achado A6 da revisão independente do PR #37 (11/10/2026). Decisão de sequência da coordenação: PR próprio, logo depois do
> #37 e antes do R-99 e do "Entrar com o Google" (toca dinheiro). Recomendação ao dono: "travar depois do aceite" (aguarda o
> "sim"; se ele decidir outra coisa, o trabalho para). Branch `claude/quote-lock-after-accept`, empilhada no #37. Escrito
> ANTES da implementação (regra do `CLAUDE.md`: orçamento → pedido → pagamento).

## Problema
1. **Depois do "Aprovar" do cliente, os valores ainda mudam.** No estado "aceito", o orçamento continua editável: preço de
   item, quantidade, item novo ou removido, desconto e frete. Só "convertido" e "recusado" travam. A conversão em pedido usa
   os valores ATUAIS; nada guarda o que o cliente aprovou. O pedido nasce com outro total, para mais ou para menos, e o
   Checkout Pro cobra esse total.
2. **O cliente pode aprovar sem ter visto os valores atuais.** Com o orçamento "enviado", a equipe pode mudar valores
   enquanto o cliente está com a página aberta. O "Aprovar" registra os valores do momento do clique, não os que ele viu.

O que atenua hoje: nada é cobrado sozinho, e o cliente vê o total no pedido e no Mercado Pago antes de pagar. Mesmo assim, o
cliente pode pagar um valor diferente do aprovado sem perceber. **Severidade: MÉDIA** (dinheiro; depende de uma edição
depois do aceite, ou durante a visita do cliente). Corrigir antes do lançamento.

## Regra nova
1. **Valores travados depois do aceite.** No estado "aceito", o painel recusa mudança de preço, quantidade, item, desconto e
   frete com a mensagem: "O cliente já aprovou este orçamento. Para mudar valores, reabra para análise e envie de novo: o
   cliente precisa aprovar outra vez." Validade e nota interna continuam editáveis, porque não mudam o valor.
2. **Reabrir:** nova transição "aceito → em análise", com o mesmo botão "Reabrir para análise" de recusado e expirado. A
   equipe muda, envia de novo (com as checagens do envio, R-73(e)) e o cliente aprova outra vez.
3. **Foto dos valores aprovados:** ao aprovar, grava `quotes.accepted_snapshot`, com o total, o subtotal, o desconto, o frete,
   os itens (id, descrição, opção, quantidade, preço unitário) e a impressão digital. Tudo é recalculado sob a trava do
   orçamento. Reabrir apaga a foto (a auditoria do aceite guarda os valores).
4. **O cliente aprova o que viu:** o formulário de aprovação manda, num campo escondido, a impressão digital dos valores que a
   página mostrou (itens, quantidades, preços, desconto, frete e total — revisão do PR #43; antes, só o total). Se for
   diferente dos valores atuais, a aprovação é recusada: "Os valores deste orçamento mudaram desde que você abriu a página.
   Confira e aprove de novo." Sem o campo (página antiga, em cache), também recusa, pelo lado seguro — na action e no
   serviço. Item sem preço não é aprovado.
5. **Conversão confere a foto (defesa em profundidade):** sem foto, ou com itens, desconto, frete e total do pedido diferentes
   da foto, a conversão é recusada e nada é criado: "Os valores do orçamento não conferem com os aprovados pelo cliente.
   Reabra para análise e envie de novo." O pedido sai exatamente com os valores aprovados.

## O que NÃO muda
- A tela do cliente: ele só ganha a mensagem nova quando os valores mudaram.
- A conversão quando tudo confere.
- O frete obrigatório no envio (R-73(e)).
- A trava de concorrência do painel (SEC-01/F4).
- A recusa e a reconsideração.
- Estoque, pagamento e Checkout Pro.

## A2 — frete 0 do orçamento aparece como "R$ 0,00", nunca "Grátis" (decisão do dono, 11/10/2026)
- **Problema** (revisão do PR #37, A2; R-73 (3)): no orçamento, frete 0 quer dizer retirada ou frete por conta do cliente. O
  orçamento já mostra "R$ 0,00", mas a conversão gravava o frete do pedido como `priceStatus: "free"`, e a página do pedido e
  a conta mostravam **"Grátis"** — o cliente podia achar que a loja pagava o frete.
- **Regra nova:** a conversão grava o frete do orçamento sempre como valor definido (`priceStatus: "quoted"`), inclusive 0.
  A tela mostra "R$ 0,00". Nada muda no valor cobrado.
- **Fora do orçamento nada muda:** no checkout comum, "Grátis" continua para frete grátis de verdade (regra da loja). Se
  "Grátis" também aparecer para retirada, isso é outra decisão (levada à coordenação, sem mudança aqui).
- **Pedidos de orçamento antigos** (só dados de teste: a produção nunca rodou) continuam com `free` e "Grátis".
- **Rollback:** reverter o commit (sem migration).
- **Teste antes:** `r102-quote-accepted-values.test.ts`, "R-102 (A2)" — falha no código anterior (o pedido guardava `free`).

## Validade do orçamento: vence no FIM do dia de Brasília (conferência da coordenação, 11/10/2026)
Pergunta: algum caminho faz o orçamento vencer antes do fim do dia que o cliente lê ("Responda até 20/10")?
- **Painel (edição):** não. Já na `main`, a action grava o dia digitado como 23:59 de Brasília. O defeito da `main` era de
  EXIBIÇÃO: o campo mostrava o dia em UTC, e salvar de novo empurrava a validade +1 dia. O #37 corrige (`toCivilDate`).
- **Criação (pedido de orçamento e de manutenção):** sim, até esta correção. A validade padrão era "agora + N dias" no horário
  exato do pedido, então o orçamento vencia nesse horário do último dia, até ~24 h antes do fim do dia mostrado. **Corrigido:**
  `endOfStoreDayAfter(N)` (`src/lib/dates.ts`, ao lado do `endOfStoreDay` do #37) dá o fim do dia civil N dias depois, em São
  Paulo; usado por `requestQuote` e `requestMaintenance`.
- **Serviço (`updateQuoteTerms`):** um chamador que mande o dia como texto "AAAA-MM-DD" (não o painel; ex.: ferramenta futura)
  receberia meia-noite UTC, ~27 h antes. **Corrigido:** o schema converte "AAAA-MM-DD" para o fim do dia em Brasília.
- **Expiração (job), aprovação e conversão:** comparam `valid_until` com o instante atual; com a validade no fim do dia, ficam
  coerentes com a tela. Sem mudança.
- Orçamentos já criados (só dados de teste) mantêm a validade antiga. Rollback: reverter o commit (sem migration).
- Testes antes: `src/lib/__tests__/quote-validity-date.test.ts` e `r102-quote-accepted-values.test.ts` ("Validade do orçamento").

## Impacto
- **Equipe:** para corrigir um orçamento já aprovado, reabre e reenvia. Um passo a mais, que antes não existia (e por isso
  havia o risco).
- **Cliente:** aprova de novo quando algo mudou. Nunca paga um valor diferente do que aprovou.
- **Migration** `20261028160000_quote_accepted_snapshot`: coluna `accepted_snapshot jsonb` (nula). Orçamentos já aceitos
  antes desta versão (só dados de teste: a produção nunca rodou) ficam sem foto e precisam ser reabertos e reenviados para
  converter. É o lado seguro.

## Cenários de falha (regra do dono)
- **Clique duplo no "Aprovar":** a aprovação já é idempotente (sob `FOR UPDATE`); a foto é gravada uma vez.
- **Concorrência — equipe edita enquanto o cliente aprova:** a edição e a aprovação disputam a mesma trava do orçamento.
  - Se a edição vence, os valores vistos (impressão digital) diferem e a aprovação é recusada.
  - Se a aprovação vence, a edição em "aceito" é recusada.
- **Equipe edita enquanto converte:** a conversão trava o orçamento e confere a foto. Edição em "aceito" é recusada de
  qualquer forma.
- **Página antiga em cache:** sem os valores vistos, a aprovação é recusada — na action e no serviço (lado seguro).
- **Acesso de outra pessoa:** sem mudança (permissões do SEC-01 e `quotes.write`).

## Rollback
- **Código:** reverter o PR.
- **Banco:** a coluna pode ficar (nada a lê depois da reversão) ou sair pelo SQL de rollback
  `docs/rollback/20261028160000_quote_accepted_snapshot.down.sql` (`DROP COLUMN`), sem efeito em outros dados.

## Testes (antes da implementação)
`tests/db/r102-quote-accepted-values.test.ts`, falhando no código atual:
- no estado "aceito", mudar preço, quantidade, item, desconto ou frete é recusado; validade e nota interna continuam;
- reabrir → editar → enviar → aprovar de novo → a conversão sai com os valores novos;
- a aprovação grava a foto; o pedido convertido tem exatamente os valores da foto;
- foto divergente (simulada no banco) ou ausente → conversão recusada, nada criado;
- valores vistos diferentes dos atuais (a equipe mudou com a página aberta), ou ausentes → aprovação recusada, o orçamento
  continua "enviado". Revisão do PR #43: inclusive com o TOTAL igual (quantidade e preço trocados).

## Como ficou (implementação)
- `quotes.service.ts`:
  - `LOCKED_AFTER_ACCEPT` e `assertValuesEditable` nas edições de item (incluir, alterar, remover);
  - em `updateQuoteTerms`, só a MUDANÇA de desconto ou frete é recusada (o formulário reenvia os mesmos valores ao salvar a
    validade ou a nota);
  - transição "aceito → em análise", que apaga a foto;
  - `respondToQuote` EXIGE os valores vistos (`seenValues`), recalcula sob a trava, confere a impressão digital
    (`quote-values.ts`: itens com descrição, produto, opção, quantidade e preço; desconto; frete) e grava `accepted_snapshot`
    (com a impressão); a auditoria do aceite guarda os valores aprovados;
  - o painel não marca "aceito" (`changeQuoteStatus` recusa): só o cliente aprova, pelo site.
- `checkout.service.ts` (conversão): confere a foto (impressão digital e números) e recusa sem ela ou com qualquer diferença.
- Cliente: o formulário de aprovação manda a impressão digital dos valores que a página mostra (`quote-lookup.tsx`,
  `quote-card.tsx`, `valuesSeen` do DTO). A action pública (`orcamento/actions.ts`) recusa sem ela, usando `seenValuesFrom`
  (`src/modules/quotes/quote-response-input.ts`).
- Painel: no orçamento aceito, itens sem edição (mostra quantidade × preço), desconto e frete só leitura (com aparência de
  bloqueado), o aviso "O cliente já aprovou: itens, desconto e frete não mudam…", "Cliente aprovou — converta em pedido
  abaixo" e "Reabrir para análise" como ação secundária COM confirmação (apaga a aprovação do cliente).
- A2: `placeOrderFromQuote` grava o frete do orçamento como `quoted` (inclusive 0) → "R$ 0,00" na página do pedido e na conta.
- Testes antigos que editavam orçamento aceito ou marcavam "aceito" direto no banco passaram a aceitar pelo serviço (grava a
  foto) e a reabrir e reenviar para mudar valores (`quote-admin-flow`, `quote-checkout-pro`, `quote-review-fixes`, `quotes`).

## Revisão independente (11/10/2026, Opus 5.5, SHA `ab87e5c`, skills de acesso e financeira)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (2 MÉDIA; nenhum BLOQUEANTE/ALTA; trava, foto, conversão e A2 corretos).
Comentário no PR #43. Destino:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| M1 | MÉDIA | o aceito entrou em `ended` só para trocar o rótulo: faixa "Orçamento expirado", etapas cinza, itens sem quantidade × preço, "Reabrir" como ação principal e sem confirmação | **corrigido**: aceito fora de `ended`; rótulo por `reopenable`; itens mostram quantidade × preço; "Cliente aprovou — converta em pedido abaixo"; "Reabrir para análise" secundário com confirmação; E2E do painel aceito |
| M2 | MÉDIA | "aprova o que viu" conferia só o total (troca de item ou de quantidade × preço com o mesmo total passava) | **corrigido (opção preferida)**: impressão digital de todos os valores (`quote-values.ts`) na página, na aprovação (sob a trava) e na foto conferida pela conversão; teste com o total igual |
| B1 | BAIXA | o painel podia marcar "aceito" sem foto | **corrigido**: `changeQuoteStatus` recusa "aceito" (só o cliente aprova) |
| B2 | BAIXA | no serviço, os valores vistos eram opcionais | **corrigido**: obrigatórios para aprovar (os testes antigos passam a enviar) |
| B3 | BAIXA | a auditoria do aceite não guardava os valores; reabrir apaga a foto | **corrigido**: a auditoria do aceite guarda os valores aprovados |
| B4 | BAIXA | testes faltando (divergência por item e desconto; action sem o campo; corridas; reabrir de expirado; E2E do painel aceito) | **corrigido**: todos esses testes |
| B5 | BAIXA | textos desatualizados (cabeçalho e comentários do serviço, mensagem da conversão, R-73, comentário/no-op do `quote-admin-flow`, SHA do `before.log`) | **corrigido** |
| B6 | BAIXA | item sem preço em orçamento enviado prendia o cliente em "página desatualizada" | a mensagem ficou certa pela impressão digital; a aprovação de item sem preço é recusada desde a conferência do delta (D1) |
| B7 | BAIXA (anterior) | `getQuote` recalcula e grava o total sem a trava | **fila dos baixos**; o efeito no cliente acabou na conferência do delta (D2: a página calcula o total dos itens, não lê o gravado) |
| B8 | BAIXA (coordenação) | trilho da Infinity AI: transições sem "aceito → em análise" e `changeQuoteStatusTx` que não apaga a foto nem recusa "aceito" | **anotado para a coordenação**: portar no rebase da IA (pausada) e decidir se a IA pode reabrir orçamento aceito |
| B9 | informativo | rollback sem `BEGIN/COMMIT`; pedidos de orçamento antigos continuam "Grátis" | **corrigido** (`BEGIN/COMMIT`); "Grátis" antigo já documentado (A2) |

## Conferência do delta `ab87e5c..67589cb` (11/10/2026, Opus 5.5) — APROVADO COM RESSALVAS (BAIXAS)
| # | Achado | Destino |
|---|---|---|
| D1 | o cliente aprovava orçamento enviado com item sem preço ("A definir") | **corrigido**: a aprovação recusa com `pendingItems > 0`; teste |
| D2 | a impressão não incluía o total: total velho gravado fora da trava (B7) aparecia na página e a aprovação passava | **corrigido na raiz**: a página, a impressão (`quote-values/v2`, com o total) e o `recalcQuote` usam a mesma conta (`computeQuoteTotals`) a partir dos itens, do desconto e do frete — um total velho gravado nunca chega ao cliente; teste do total velho |
| D3 | a asserção do E2E depois de cancelar o "Reabrir" não provava nada | **corrigido**: confere a etapa atual (`aria-current`) antes e depois, quantidade × preço e o aviso |
| D4 | a confirmação do "Reabrir" só existe no navegador (sem JavaScript, reabre); "Marcar como expirado" no aceito sem confirmação | **fila dos baixos** (mesmo padrão de Estornar e Cancelar pedido; o servidor não precisa de nada para segurança) |
| D5 | lacunas de teste | **corrigido em parte**: conversão com divergência só da impressão e com foto sem a chave; impressão da página = do servidor. A corrida edição × aprovação já confere desconto e total com a foto |
| D6 | textos (regra 4 do doc, documentação de `respondToQuote` no lugar errado, títulos "total que VIU", chamada sem efeito no `sec01-review`) | **corrigido** |
| I1 | validade às 23:59:00 (o último minuto já conta como vencido); fuso -03:00 fixo | **anotado**; desde o #42 (já na `main`), o deslocamento vem do fuso da loja (`civilDayBounds`, America/Sao_Paulo), e não mais de -03:00 fixo — a conta do R-102 (`endOfStoreDayAfter`) passa por ele (testes `quote-validity-date` e `dates`) |
| I2 | só o cliente aprova: aprovação por telefone ou WhatsApp não pode ser registrada pelo painel | **para o dono** (pela coordenação), junto do B8 |
| I3 | a conversão usa o `packQty` e o rótulo atuais da oferta | resíduo antigo, sem mudança |

## Ordem da migration (revisão do merge `d77fafb`, P-1)
A migration nasceu como `20261028140000_quote_accepted_snapshot`. Enquanto isso, a `main` recebeu a `…130000` (R-87) e a
`…150000` (R-99). Pela regra do `START_HERE.md` §10, a migration de um PR tem de ficar depois da última da `main` e de todo PR
aberto. Por isso ela foi **renomeada para `20261028160000_quote_accepted_snapshot`** antes do merge. Nenhum PR aberto usa
migration depois da `…150000`.

- O conteúdo não mudou, só o comentário com o caminho do rollback.
- O rollback foi renomeado junto: `docs/rollback/20261028160000_quote_accepted_snapshot.down.sql`.
- A produção nunca rodou nenhuma das duas versões.
- Banco local de teste que já tinha aplicado a `…140000`: recriar o esquema e rodar `prisma migrate deploy` (o CI começa
  sempre de banco vazio).
- **Banco local COM dados que aplicou a `…140000`** (baixos parte 3, F1 da conferência do delta): recriar o esquema apagaria os
  dados. Sintoma: o `prisma migrate deploy` falha na `…160000` com "coluna já existe" (`accepted_snapshot`) e, depois, o Prisma
  acusa P3009 (migration falhada). Saída sem perder dados, porque a coluna e o SQL são os mesmos:
  1. marcar a nova como aplicada (vale também depois da falha: é o "concluído à mão" do Prisma):
     `pnpm prisma migrate resolve --applied 20261028160000_quote_accepted_snapshot`;
  2. para o `migrate status` ficar limpo, apagar a linha antiga:
     `DELETE FROM _prisma_migrations WHERE migration_name = '20261028140000_quote_accepted_snapshot';`.
  - O rollback renomeado não serve a esse banco: o `DELETE` dele procura o nome novo (o `DROP COLUMN` funciona).
  - Produção, homologação e CI nunca aplicaram a `…140000`.
