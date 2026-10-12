# R-73(e) — orçamento só é ENVIADO com o frete definido

> [Índice da documentação](../README.md) › **Funcionalidades**

> Decisão do dono (10/10/2026, ~22:00 UTC): **"sim exigir o frete antes de enviar o orçamento"**. Item 5b da fila
> (acompanhamento do R-73). Branch `claude/r73e-quote-shipping-before-send`. Escrito ANTES da implementação (regra do
> `CLAUDE.md`: toca orçamento → pedido → pagamento).

## Problema
Hoje o painel deixa enviar o orçamento com o frete vazio ("a combinar"). O cliente vê "Total sem frete", aprova sem saber o
frete, e só a CONVERSÃO em pedido exige o valor (R-73, PR #13): a equipe precisa voltar ao cliente para combinar o frete
depois do "sim", e o cliente descobre o total final só na página do Mercado Pago.

## Regra nova
1. **Enviar** (`changeQuoteStatus(..., "sent")`) recusa orçamento sem frete definido, junto das checagens que já existem
   (itens, preços, validade): "Defina o frete antes de enviar: o valor, ou 0 se for retirada ou por conta do cliente."
   (campo `shipping`). Nada muda no orçamento (estado, `sentAt`, auditoria).
2. **Depois do envio** (enviado ou aceito), o frete não pode voltar a "a combinar": `updateQuoteTerms` com frete vazio é
   recusado. Alterar o VALOR continua possível (com a trava de concorrência que já existe, SEC-01/F4).
3. A conversão continua exigindo o frete (segunda camada, R-73), e a abertura do Checkout Pro continua recusando pedido
   `not_quoted` (terceira camada).

Frete 0 é aceito ("retirada" ou "por conta do cliente"). Como o pedido de orçamento com frete 0 aparece ao cliente (hoje
"Grátis") é o item (3) do acompanhamento do R-73, ainda com o dono — fora deste PR.

## Tela (painel do orçamento) — muda texto: aprovação visual do dono
- Campo "Frete (R$)": a dica passa de "vazio = a combinar" para **"obrigatório para enviar · 0 = retirada ou por conta do
  cliente"**.
- Resumo: frete vazio aparece como **"não definido"** (antes, "a combinar").
- "Próximo passo": com o frete vazio e o envio disponível, uma linha acima do botão: **"Falta definir o frete para enviar."**
  O botão continua ativo; o servidor recusa com a mensagem acima, se clicado.

A tela do cliente não muda: orçamento enviado passa a ter sempre o frete (o "Total sem frete" fica só para orçamentos
antigos).

## O que NÃO muda
Preço, desconto, validade, itens, conversão, pedido, pagamento, estoque e a tela do cliente. Orçamentos já enviados sem frete
(só dados de teste: a produção nunca rodou) continuam como estão: a conversão exige o frete, como hoje.

## Impacto
- **Equipe:** precisa informar o frete antes de enviar (0 se não houver). Um passo a mais, que antes ficava para depois do
  "sim" do cliente.
- **Cliente:** vê o total com frete antes de aprovar.
- **Testes:** os fixtures que enviam orçamento sem frete passam a definir o frete (6 arquivos de banco alterados e 1 novo;
  o E2E do painel `tests/e2e/orcamento-admin.spec.ts`; o fixture `scripts/e2e/quote-access-fixture.ts`).

## Cenários de falha (regra do dono)
- **Clique duplo / concorrência** em "Enviar": sem mudança (UPDATE condicional por estado; o segundo vê "já enviado").
- **Duas abas do painel** (uma apaga o frete enquanto a outra envia): as checagens do envio (itens, preços, validade e frete)
  são refeitas DENTRO da transação, depois de travar a linha do orçamento (`SELECT … FOR UPDATE`, a mesma trava da edição de
  condições) — a edição concorrente espera ou é vista ali (revisão do PR #37, achado A1; teste determinístico com a outra aba
  segurando a trava). Depois do envio, apagar o frete é recusado (regra 2).
- **Frete apagado depois do aceite:** recusado (regra 2); a conversão exige o frete de qualquer forma (R-73).
- **Acesso de outra pessoa:** sem mudança (permissão `quotes.write`).

## Rollback
Reverter o PR (sem migration, schema nem dado). Orçamentos enviados nesse meio-tempo continuam válidos (têm frete).

## Testes (antes da implementação)
Em `tests/db/quote-review-fixes.test.ts` (ou arquivo próprio do R-73(e)), falhando no código atual:
- enviar com frete vazio → recusado (`shipping`), estado, `sentAt` e auditoria intactos; com frete 0 → enviado; com valor →
  enviado;
- orçamento enviado ou aceito: apagar o frete → recusado; trocar o valor → aceito;
- E2E do painel: a dica nova, "não definido" no resumo, a linha "Falta definir o frete" e a mensagem do servidor ao tentar
  enviar sem frete.

## Revisão independente (11/10/2026, Opus 5.5, SHA `5ada89d`, skills de acesso e financeira)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (1 MÉDIA obrigatória; o dinheiro não corre risco: a conversão e o Checkout
Pro continuam exigindo o frete). Comentário no PR #37. Destino:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| A1 | MÉDIA | duas abas: o envio lia o orçamento fora da trava; outra aba podia apagar o frete no meio e o orçamento chegava a "enviado" sem frete (e com o total recalculado fora da trava) | **corrigido**: checagens e recálculo dentro da transação, depois do `FOR UPDATE`; teste determinístico (falhava no `5ada89d`) |
| A2 | MÉDIA (decisão do dono) | frete 0 aparece ao cliente como "R$ 0,00" no orçamento e "Grátis" no pedido — agora antes de aprovar | **registrado** no R-73 (3) (pergunta ao dono) |
| A3 | BAIXA | E2E sem conferência positiva da linha do frete do cliente e do "não definido" | **corrigido** no E2E (roda no CI) |
| A4 | BAIXA | orçamento ANTIGO enviado sem frete: a mensagem "não pode voltar a 'a combinar'" confundia | **corrigido**: "Com o orçamento enviado, o frete não pode ficar em branco…" |
| A5 | BAIXA (anterior) | a auditoria registrava o valor anterior quando o frete era apagado | **corrigido** (teste) |
| A6 | BAIXA (anterior) | depois do aceite, frete, preço e desconto ainda mudam sem nova aprovação do cliente | **pergunta ao dono** (registrada no R-73) |
| A7 | BAIXA | contagem de arquivos de teste no documento | **corrigido** |
| A8 | BAIXA (coordenação) | o teste do R-88 (#34) envia orçamento sem frete; rascunhos da Infinity AI criam `changeQuoteStatusTx` sem as checagens do envio | **anotado** no PR (quem integrar por último roda a suíte; no rebase da IA, manter a checagem do frete) |

### Pedidos da coordenação na mesma rodada
- **Data da validade (bug do painel, anterior a este PR; severidade BAIXA):** o painel grava o dia digitado como o fim desse
  dia em São Paulo (o cliente vê o dia certo, e o orçamento vence no fim dele), mas o campo "Válido até" mostrava o dia em UTC
  (16/10 23:59 em São Paulo = 17/10 UTC). Salvar as condições de novo sem mexer avançava a validade um dia, em silêncio.
  **Corrigido:** o campo usa `toCivilDate` (fuso da loja) e a gravação usa `endOfStoreDay` (`src/lib/dates.ts`); teste de ida e
  volta e da ligação do painel (`src/lib/__tests__/quote-validity-date.test.ts`). O filtro de datas da tela Financeiro tem o
  mesmo padrão (`toISOString().slice(0, 10)`, efeito menor: só o valor inicial do filtro) → PR dos baixos.
- **Alinhamento de "Condições":** os campos alinhados pelo topo (a dica do frete fica embaixo e não empurra o campo). Captura
  nova desse trecho para o dono.

## Conferência do delta `5ada89d..5757976` (Opus 5.5)
Veredito: **APROVADO COM RISCO RESIDUAL DOCUMENTADO** (comentário no PR #37). Destino:

| # | Achado | Destino |
|---|---|---|
| B1 | sobrava um recálculo do total FORA da trava (pré-checagem do envio): numa corrida recusada, o total guardado ficava com o frete antigo até a próxima abertura; e o teste do A1 esperava nesse recálculo, não no `FOR UPDATE` | **corrigido**: a pré-checagem ficou só de leitura; o teste do A1 passa a esperar na trava da linha (mutação: sem o `FOR UPDATE`, o teste falha — o orçamento chega a "enviado" sem frete) |
| — | `getQuote` (abrir o orçamento no painel) também recalcula e grava o total fora da trava (anterior a este PR). O PEDIDO não usa esse total (a conversão recalcula sob trava), mas o CLIENTE vê o total gravado do orçamento: numa corrida, um total velho podia ser regravado por cima de uma edição | **corrigido no PR dos baixos (parte 2a), B7**: o `getQuote` só lê (teste) |
| — | o fuso `-03:00` está fixo (`endOfStoreDay`): seguro sem horário de verão (desde 2019); se voltar, o teste de ida e volta falha e avisa | **limitação aceita**, registrada |
| B2 | "Salvar condições" na altura do rótulo "Nota interna" no computador | captura conferida e aprovada pela coordenação; ajuste opcional no PR dos baixos |
| B3 | o E2E alterado nunca rodou (CI parado) | condição do merge: CI verde |
