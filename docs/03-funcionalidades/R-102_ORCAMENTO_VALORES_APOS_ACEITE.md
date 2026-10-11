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
3. **Foto dos valores aprovados:** ao aprovar, grava `quotes.accepted_snapshot`, com o total, o subtotal, o desconto, o frete
   e os itens (id, quantidade, preço unitário). Tudo é recalculado sob a trava do orçamento. Reabrir apaga a foto.
4. **O cliente aprova o que viu:** o formulário de aprovação manda, num campo escondido, o total que a página mostrou. Se for
   diferente do total atual, a aprovação é recusada: "Os valores deste orçamento mudaram desde que você abriu a página.
   Confira e aprove de novo." Sem o campo (página antiga, em cache), também recusa, pelo lado seguro.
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
- **Migration** `20261028140000_quote_accepted_snapshot`: coluna `accepted_snapshot jsonb` (nula). Orçamentos já aceitos
  antes desta versão (só dados de teste: a produção nunca rodou) ficam sem foto e precisam ser reabertos e reenviados para
  converter. É o lado seguro.

## Cenários de falha (regra do dono)
- **Clique duplo no "Aprovar":** a aprovação já é idempotente (sob `FOR UPDATE`); a foto é gravada uma vez.
- **Concorrência — equipe edita enquanto o cliente aprova:** a edição e a aprovação disputam a mesma trava do orçamento.
  - Se a edição vence, o total visto difere e a aprovação é recusada.
  - Se a aprovação vence, a edição em "aceito" é recusada.
- **Equipe edita enquanto converte:** a conversão trava o orçamento e confere a foto. Edição em "aceito" é recusada de
  qualquer forma.
- **Página antiga em cache:** sem o total visto, a aprovação é recusada (lado seguro).
- **Acesso de outra pessoa:** sem mudança (permissões do SEC-01 e `quotes.write`).

## Rollback
- **Código:** reverter o PR.
- **Banco:** a coluna pode ficar (nada a lê depois da reversão) ou sair pelo SQL de rollback
  `docs/rollback/20261028140000_quote_accepted_snapshot.down.sql` (`DROP COLUMN`), sem efeito em outros dados.

## Testes (antes da implementação)
`tests/db/r102-quote-accepted-values.test.ts`, falhando no código atual:
- no estado "aceito", mudar preço, quantidade, item, desconto ou frete é recusado; validade e nota interna continuam;
- reabrir → editar → enviar → aprovar de novo → a conversão sai com os valores novos;
- a aprovação grava a foto; o pedido convertido tem exatamente os valores da foto;
- foto divergente (simulada no banco) ou ausente → conversão recusada, nada criado;
- total visto diferente do atual (a equipe mudou com a página aberta), ou ausente → aprovação recusada, o orçamento continua
  "enviado".

## Como ficou (implementação)
- `quotes.service.ts`:
  - `LOCKED_AFTER_ACCEPT` e `assertValuesEditable` nas edições de item (incluir, alterar, remover);
  - em `updateQuoteTerms`, só a MUDANÇA de desconto ou frete é recusada (o formulário reenvia os mesmos valores ao salvar a
    validade ou a nota);
  - transição "aceito → em análise", que apaga a foto;
  - `respondToQuote` grava `accepted_snapshot` (recalculado sob a trava) e confere o `seenTotalCents`.
- `checkout.service.ts` (conversão): confere a foto e recusa sem ela ou com qualquer diferença.
- Cliente: o formulário de aprovação manda o total visto (`quote-lookup.tsx`, `quote-card.tsx`). A action pública
  (`orcamento/actions.ts`) recusa sem ele, usando `seenTotalFrom` (`src/modules/quotes/quote-response-input.ts`).
- Painel: no orçamento aceito, itens sem edição, desconto e frete só leitura (com aparência de bloqueado), o aviso "O cliente
  já aprovou: itens, desconto e frete não mudam…" e o botão "Reabrir para análise".
- A2: `placeOrderFromQuote` grava o frete do orçamento como `quoted` (inclusive 0) → "R$ 0,00" na página do pedido e na conta.
- Testes antigos que editavam orçamento aceito ou marcavam "aceito" direto no banco passaram a aceitar pelo serviço (grava a
  foto) e a reabrir e reenviar para mudar valores (`quote-admin-flow`, `quote-checkout-pro`, `quote-review-fixes`, `quotes`).
