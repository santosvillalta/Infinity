# Riscos baixos — parte 2a: B7, textos e testes das revisões já integradas

> [Índice da documentação](../README.md) › **Riscos e bugs**

> PR dos baixos, parte 2a, da fila da coordenação (11/10/2026). Base: `main` (`71e129e`). Reúne as BAIXAs pendentes das revisões
> dos PRs já integrados (#33, #36, #37, #47) e o B7. Nada muda na tela.
>
> Ficam para a parte 2b, com capturas e o "sim" do dono: os textos de painel do R-101 e o item A do #36 (o E já estava corrigido na `main`). Ficam para depois do
> merge dos PRs de origem: R-105, R-107, R-108 e as BAIXAs de #43, #48, #49 e #51.

## B7 — abrir o orçamento no painel gravava o total fora da trava (revisão do PR #37, BAIXA-2)
**Problema.**
- `getQuote`, chamado ao abrir o orçamento no painel, recalculava e GRAVAVA o total do orçamento e dos itens fora da trava.
- O pedido não usa esse total, porque a conversão recalcula sob trava.
- Mas o cliente vê o total gravado do orçamento. Numa corrida, com a página aberta numa aba enquanto outra salva condições, um
  total velho podia ser regravado por cima de uma edição.
- Não há cobrança errada, mas o cliente pode ver um total diferente do pedido.

**Correção.**
- `getQuote` só LÊ: calcula os totais com a mesma conta (`computeQuoteTotals`, função pura de `quote-values.ts`, a mesma da
  página do cliente e da impressão digital do R-102) e não grava nada.
- As edições continuam recalculando e gravando sob a trava do orçamento (`recalcQuote`).
- Teste escrito antes (`tests/db/quotes.test.ts`, B7): abrir a página não regrava o total nem os itens. Falha antes e passa
  depois.

**Impacto e rollback.**
- Sem migration e sem mudança de tela; o painel continua mostrando os totais calculados.
- Rollback: reverter o PR.
- Conflito com o #43 (R-102), em `quotes.service.ts` e no `RISK_REGISTER.md`, resolvido na incorporação da `main` `e7e4698`
  (11/10): o `getQuote` usa o `computeQuoteTotals` do #43, SEM gravar, e a `quoteTotals` deste PR foi apagada (uma conta só).
  O `recalcQuote` ficou igual ao da `main`.
- Riscos residuais, sem movimento de dinheiro:
  - se o processo cair entre criar o orçamento e recalcular, o total gravado fica vazio até a próxima edição ou o envio;
  - o `getQuote` lê sem transação, então durante uma edição a tela pode mostrar uma mistura por um instante.
- Problema anterior registrado: **R-109** (LOW). O desconto gravado pode passar do subtotal na tela do cliente; nada é cobrado a
  mais.

## Revisão do PR #33 (bloqueios de produção)
1. O Auth.js lê o `AUTH_SECRET` cru; o `config/env.ts` usa o aparado. Corrigido o comentário (`runtime-env.ts`) e a tabela do
   documento do R-83 a R-86.
2. A regra do "trivial" (menos de 10 caracteres diferentes) agora está no documento do R-83 a R-86, no roteiro de homologação
   (`HOMOLOGACAO_R06.md`) e no `.env.example`.
3. O teste que juntava três provas virou três `it` (trivial, aparo e 200 segredos aleatórios). Assim um "antes" futuro mostra
   cada prova isolada.
4. Itens 7 a 9 do PR #33 sem ID: ficam com a coordenação (fila do `CURRENT_STATE.md`).
5. "Container `tools`" e o qualificador do R-86: ficam com a coordenação (`CURRENT_STATE.md` e `LAUNCH_READINESS.md`).
6. O teste do R-52 usa segredo de teste aleatório (item 7; numeração da revisão do delta do #33). O item 8 está só em parte: os
   segredos fixos de `production-blockers.test.ts` e `ops.test.ts` continuam e ficam como resíduo do R-85.

## Revisão do PR #36 (R-90)
- B (texto do R-101), D (teste do "Mercado Pago fora") e E (README da evidência) já estavam corrigidos na `main`.
- C: o E2E do painel passa a provar a ligação da regra com a página.
  - Um pedido já pago, com a sessão de prazo vencido, não mostra "cancele este pedido".
  - O fixture ganhou o comando `--elapse`.
- O documento do R-90 passa a listar os dois testes acrescentados na revisão.

## Revisão do PR #37 (R-73(e))
- O item 2 é o B7, acima.
- 3: o ponto final que faltava no R-73 (item 5); a contagem do README da evidência (9 suítes + o teste do R-73(e) + 2 de data).

## Conferências do PR #47 (R-99)
- J: o 1º teste, o único que confere o custo de duas conferências, inclui a conta não confirmada antiga.
- K: a dona antiga, com um cadastro alheio no meio, mantém a senha, confirma com a dela e a senha alheia não vale.
- M: o texto de "O que NÃO muda" deixa claro QUANDO o "Falta confirmar" aparece para o e-mail novo.

## Cenários de falha (regra do dono)
- **Concorrência (B7):** abrir a página não grava. A corrida entre "abrir" e "salvar" deixa de existir; "salvar × salvar"
  continua serializado pela trava.
- **Duplicidade e clique duplo:** abrir a página várias vezes não grava nada. As edições continuam idempotentes como antes.
- **Atraso:** sem efeito, porque abrir a página não depende de prazo.
- **Resposta perdida, provedor fora, acesso de outra pessoa:** sem mudança.
