# Cupom também na tela de finalizar a compra (Arq 49)

> [Índice da documentação](../README.md) › Funcionalidades

Pedido do dono (08/12/2026): *"é super interessante que as pessoas consigam colocar o cupom ao finalizar a compra"*.
Brief: `coordenacao\briefs\arq-cupom-no-checkout.md` (fora do repositório).

## 1. O que muda

| Antes | Depois |
|---|---|
| O código do cupom só podia ser digitado no **carrinho** (`CouponBox`, `src/components/store/coupon-box.tsx`). No checkout aparecia só a linha "Desconto (cupom X)". | O **mesmo** `CouponBox` aparece também no checkout: no resumo do pedido (coluna fixa no computador; "Resumo do pedido" recolhível no celular) e, no celular, também no quadro **Valores** da etapa "Revise seu pedido", colado ao botão "Finalizar pedido". Aplicar e remover funcionam ali. |
| Cupom do carrinho que deixou de valer (vencido, mínimo não atingido) não aparecia no checkout. | O aviso (`couponProblem`, a mesma frase do carrinho) aparece na caixa do cupom do checkout. |

Nenhuma regra nova: as actions são as do carrinho (`applyCouponAction`/`removeCouponAction`, `src/app/(storefront)/carrinho/actions.ts`),
com o mesmo limite de tentativas (R-149), a mesma regra de cliente da sessão (R-146) e as mesmas frases de erro. O navegador continua
mandando **só o código**. A única mudança de servidor é de **leitura**: `getCheckoutReview` passa a devolver também `couponProblem`
(o mesmo campo que `getCart` já calcula), para a caixa do checkout mostrar o aviso com os dados da revisão mais recente.

Depois de aplicar ou remover, a tela:
1. apaga a revisão que estava na tela (o total some e o botão "Finalizar pedido" fica desligado);
2. pede a revisão de novo ao servidor (`checkoutReviewAction`), quando já há CEP e forma de entrega — desconto, frete grátis do cupom
   (R-148) e o aviso "frete a combinar" (`couponNotice`) voltam recalculados;
3. sem forma de entrega escolhida ainda, o resumo usa o subtotal e o desconto que a página recebe de novo do servidor
   (`revalidatePath("/checkout")` das actions).

O que o cliente já preencheu (dados, endereço, forma de entrega, pagamento, observações) fica: tudo é estado da tela, que não é
recriada (a action só atualiza os dados vindos do servidor). Enquanto o cupom está sendo aplicado ou removido, "Finalizar pedido"
fica desligado; enquanto o pedido está sendo finalizado, a caixa do cupom fica desligada. Se duas revisões estiverem a caminho (a
pedida antes do cupom e a de depois), só a resposta da **mais recente** vale.

Mudanças pequenas na caixa, que valem também no carrinho: "Remover" passou de formulário a botão (com o ícone de "carregando");
"Cupom X aplicado" ganhou `role="status"` (leitor de tela anuncia) e recebe o foco depois de aplicar (depois de remover, o foco volta
para "Tenho um cupom de desconto"); e a linha quebra em vez de vazar quando o espaço é estreito (coluna do resumo).

## 2. Impacto

- **Dinheiro:** nenhum valor vem do navegador. O total cobrado no Mercado Pago é `order.totalCents`
  (`checkout-sessions.service.ts`), calculado em `placeOrder` sob trava (produtos → cupom, R-147). `placeOrder` compara com o que o
  cliente revisou (`expected`) e **recusa** se divergir (`compareWithExpected`): o cliente nunca paga um valor diferente do que viu.
- **Cupom:** mesma validação (`validateCoupon`) no carrinho, na revisão e no pedido. O uso só é gravado no pedido (R-213 cuida da vaga).
- **Estoque/reserva:** não muda. Aplicar cupom não reserva nada; a reserva continua nascendo só em `placeOrder`.
- **Acesso/dados pessoais:** não muda. O cupom fica no carrinho do cookie (`httpOnly`); nenhum dado pessoal novo.
- **Painel:** nenhuma ação nova (não entra no painel de impacto).
- **Tela:** checkout (computador e celular). Precisa do "sim" do dono às capturas.

## 3. Cenários de falha (o que acontece)

| Cenário | Resultado |
|---|---|
| Aplica o cupom e clica "Finalizar" antes da resposta | O botão fica desligado enquanto o cupom está pendente. Se mesmo assim o pedido chegar ao servidor com o total antigo: o cupom já gravado faz o total divergir → `CheckoutChangedError("price")`, nada é gravado, a tela pede a revisão de novo e mostra o aviso; se o pedido chegar antes do cupom, ele nasce **sem** desconto, exatamente o total que o cliente revisou. Nos dois casos o valor cobrado = o valor revisado. |
| Clica "Aplicar" duas vezes (clique duplo) | O botão fica desligado enquanto pendente; se duas chegarem, as duas gravam o mesmo código (idempotente) e contam 2 tentativas no limite do R-149. |
| Resposta perdida ao aplicar/remover | O estado do carrinho é o do servidor; a próxima revisão (ou o "Finalizar") lê o cupom real. Se a tela ficou com o total velho, `placeOrder` recusa a divergência. |
| Cupom removido ou vencido entre a revisão e o "Finalizar" (outra aba, painel pausou, prazo acabou) | `placeOrder` revalida o cupom sob trava; o total muda → recusa com "valores mudaram", nada gravado, nenhum uso de cupom gasto, nenhuma reserva. A revisão nova mostra o total sem desconto e o aviso do cupom. |
| Duas abas: aplica numa, finaliza na outra | A outra aba tem a revisão sem desconto; `placeOrder` vê o cupom e recusa a divergência. Depois de revisar de novo, finaliza com o desconto. |
| Cupom cobre o pedido inteiro (R-181) | A revisão volta "não pronta" com a frase de sempre (`NOTHING_TO_PAY`) e o "Finalizar" fica desligado. |
| Cupom de frete grátis com frete "a combinar" (R-148) | A revisão volta com `couponNotice` (aviso já existente) e o uso não é gasto. Com o link de um parceiro, vale o desconto dele e a caixa do cupom explica (`LINK_PARCEIRO.md` §12). |
| Cupom digitado por quem veio do link de um parceiro (dono, 20/12) | Vale o maior dos dois descontos. Se o do parceiro for maior ou igual, a caixa do cupom diz isso, e o uso do cupom não é gasto. Se o vencedor mudar entre a revisão e "Finalizar", o pedido é recusado e a revisão é refeita (`LINK_PARCEIRO.md` §13). |
| Limite de tentativas (R-149) | Mesma frase do carrinho; o limite por IP e por carrinho é o mesmo (as tentativas do checkout somam com as do carrinho). |
| Pedido já criado e resposta perdida; o cliente troca o cupom e finaliza de novo | A chave de idempotência da tela devolve o **pedido já criado**, com o total dele (comportamento de antes, vale também para troca de frete). A página do pedido e o Mercado Pago mostram o valor real antes de pagar; nada é cobrado a mais sem o cliente ver. |
| Mercado Pago fora | Não muda: o cupom não toca o pagamento; a sessão de pagamento só nasce depois do pedido. |
| Outra pessoa | O cupom vale para o carrinho do cookie de quem está no navegador; R-146 continua: cupom "1 por cliente" só com conta. |

## 4. Rollback

Sem migration, sem variável nova, sem dependência nova. Voltar é instalar a versão anterior (`infinity-atualizar <SHA anterior>`,
Arq 35), ou reverter o commit deste PR. Nenhum dado fica para trás: o cupom continua gravado no carrinho, como quando aplicado pelo
carrinho, e o carrinho segue funcionando igual. O campo novo `couponProblem` da revisão é só leitura.

## 5. Provas

| O quê | Onde |
|---|---|
| Teste de tela (fonte): o checkout usa o `CouponBox`, sem regra nova; revisão apagada e refeita depois de aplicar/remover; "Finalizar" desligado com cupom pendente; caixa desligada ao finalizar; teclado e leitor de tela — falha antes, passa depois | `src/components/store/checkout/__tests__/cupom-no-checkout.test.ts`; `docs/evidence/arq49-cupom-checkout/before.log` e `after.log` |
| Serviços reais (banco `_test`): aplicar depois da revisão → pedido com o total velho recusado e nada gravado → revisão nova com desconto → pedido com o total certo = valor da sessão do Mercado Pago; cupom pausado entre revisão e pedido; remover; corrida aplicar × finalizar; `couponProblem` na revisão | `tests/db/arq49-cupom-checkout.test.ts`; mesmos logs |
| E2E: inválido (frase do carrinho) → aplicar na revisão → total muda sem perder o preenchido → finalizar → pedido com o MESMO total; aplicar na etapa 1 (sem entrega) já mostra o desconto; remover volta ao total cheio e o pedido sai sem desconto; celular só com teclado, sem rolagem lateral; "Remover" dentro da caixa. Cupom de TESTE `E2E-CHECKOUT10` criado pelo `scripts/e2e/prepare-db.ts` | `tests/e2e/cupom-checkout.spec.ts` (local: `after.log`; a prova oficial é o CI) |
| Capturas (celular e computador, claro e escuro: fechado, aberto, aplicado, erro) | `coordenacao\portfolio\2026-12-08-cupom-checkout\` (fora do repositório) |
