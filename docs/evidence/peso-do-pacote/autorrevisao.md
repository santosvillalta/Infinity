# Autorrevisão (autor, Opus) — R-216 peso do pacote + correções da r223

Não substitui a revisão independente Opus (CLAUDE.md, item 4). É o checklist do autor (`infinity-secure-change`), com as lentes de
`infinity-reviewer`, `infinity-financial-review` e `infinity-security-review`.

## Dinheiro e frete (financial-review)
- **Resultado desconhecido nunca vira "sem frete" ou "frete grátis":** sem pacote e sem medidas da unidade, `offerPackage` devolve `null` e os
  chamadores seguem o caminho que já existia ("sem peso e medidas", cotação indisponível, compra não fecha sem frete — R-209). Teste:
  `peso-do-pacote.test.ts` › "produto SEM peso da unidade…".
- **Fonte única:** os 7 lugares que montavam o volume (`packagesForCart`, `quoteOfferShipping`, `testShippingQuote`, `pickupFactsForOffer`,
  `pickupOfferBadge`, `pickupFactsForCart`) e o `g:shipping_weight` do feed usam a mesma função ou a mesma precedência (`offerShippingWeightGrams`,
  só peso, porque o feed nunca exigiu medidas). Busca no `src` por `weightGrams *` e `* offer.packQty` sem outro resultado.
- **Pedido fechado não muda:** o frete do pedido é gravado no checkout; só as próximas cotações leem o pacote.
- **Sem pacote = exatamente a regra antiga:** teste "sem pacote: a regra antiga" passa antes e depois.

## Banco
- Migration só aditiva (4 colunas nulas). CHECK "os quatro ou nenhum" com `IS NOT NULL` explícito: o teste antes do merge pegou que
  `NULL > 0` dá NULL e o CHECK deixava passar pacote parcial. Ensaio completo (subir, CHECK, down, subir de novo): `rollback.log`.
- Timestamp `20261110200000`, depois da última da `main` (`20261108140000`); nenhum PR aberto com migration nessa faixa.

## Acesso e entrada (security-review)
- `setOfferPackage`: `products.write` no serviço; opção procurada pelo id e conferida com o `productId` (outro produto = "não encontrada");
  números validados no servidor (regex de número, 1 g a 1.000 kg, 0,1 a 300 cm; vírgula aceita); quatro ou nenhum.
- Sem dado pessoal, sem segredo, sem upload, sem webhook. Histórico `product.offer.package` com antes e depois, na mesma transação.
- Código do aplicativo: não pede, com motivo escrito em `stepUpExempt` (mesmo nível do peso e das medidas do produto, R-134 a).

## r223 (setas, #223) corrigidas aqui
- M-1: `addOfferTx` grava a maior ordem + 1 sem ordem informada (painel e planilha); reativar leva ao fim e devolve a marca à 1ª à venda.
- B-1: a marca só muda quando a seta muda a 1ª à venda. B-2/B-3: docs. B-4: teste de trava que FALHA sem o `FOR UPDATE`
  (`../opcao-padrao/r223-trava.log`) e `finally` do E2E que não esconde o erro. B-5: leitura só depois da sessão. B-6: reenvio sem "subiu".

## Riscos residuais
- Planilha de produtos sem colunas de pacote; "Novo produto" com peso inteiro por unidade (pode ficar em branco). Registrados no R-216.
- Duas abas gravando o pacote: vale a última; as duas ficam no histórico (sem dinheiro em jogo além da próxima cotação).
