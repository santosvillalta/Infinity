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
- **Testes:** os fixtures que enviam orçamento sem frete passam a definir o frete (17 chamadas em 8 arquivos de banco e o
  E2E do painel `tests/e2e/orcamento-admin.spec.ts`).

## Cenários de falha (regra do dono)
- **Clique duplo / concorrência** em "Enviar": sem mudança (UPDATE condicional por estado; o segundo vê "já enviado").
- **Duas abas do painel** (uma apaga o frete enquanto a outra envia): a edição de condições e o envio continuam sob a trava do
  orçamento; depois do envio, apagar o frete é recusado (regra 2).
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
