# R-90 — pedido sem saída quando o link do Mercado Pago vence ou fica desconhecido

> [Índice da documentação](../README.md) › **Pagamentos**

> Achado "pagamento 3" da revisão do sistema inteiro (`main` `a401ea6`, 10/10/2026). Decisão do dono (10/10, ~20:05 UTC):
> **por ora, cancelar e refazer.** Branch `claude/r90-session-outcome-labels`. Escrito ANTES da mudança (regra do
> `CLAUDE.md`: o texto orienta a equipe num pedido com pagamento em aberto).

## Problema
Dois estados da sessão do Checkout Pro deixam o pedido sem caminho para "pago":
- **Prazo do link vencido** (`term_elapsed`): o cliente demorou mais que o prazo. Não há link novo (K2) nem registro de
  pagamento manual: o único caminho para "pago" é a cobrança aprovada e consultada por id. O rótulo do painel mandava
  "combine o pagamento manualmente", procedimento que **não existe**.
- **Criação não confirmada** (`unknown`): pode existir link pagável no Mercado Pago. O cancelamento é recusado (cancelar no
  escuro) e o banco proíbe `unknown → failed`. O rótulo dizia só "não cancele até confirmar", sem dizer o que fazer com o
  cliente que quer comprar.

O procedimento certo já está no [`CHECKOUT_PRO.md`](CHECKOUT_PRO.md) §9 (PR #31). Falta o painel dizer o mesmo.

## O que muda
Só o texto de ação de dois rótulos em `config/checkout-pro.ts` (`CHECKOUT_SESSION_STATE_LABEL`), que aparece no painel do
pedido, na caixa "Pagamento pelo Mercado Pago (Checkout Pro)":

| Estado | Antes | Depois |
|---|---|---|
| Prazo do link vencido | "Prazo vencido não prova que não haverá pagamento (K2). Não gere outro link; se o cliente pedir, confira no painel do Mercado Pago e combine o pagamento manualmente." | "Prazo vencido não prova que não haverá pagamento (K2): use “Verificar no Mercado Pago”. Não existe pagamento manual nem link novo: se o cliente ainda quiser comprar, cancele este pedido e peça um pedido novo. Pagamento que chegar depois aparece como exceção, com o dinheiro preservado." |
| Criação não confirmada | "Pode existir link pagável no Mercado Pago. Use “Verificar no Mercado Pago”; não cancele nem ofereça outro pagamento até confirmar." | "Pode existir link pagável no Mercado Pago. Use “Verificar no Mercado Pago” e não ofereça outro pagamento. Este pedido não pode ser cancelado até a verificação: se o cliente quiser comprar, ele faz um pedido novo e este fica parado e visível." |

**Muda texto do painel:** capturas para o dono (computador e celular) antes do merge.

## O que NÃO muda
Nenhuma regra: o cancelamento continua como está (com prazo vencido, pede o fim da vigência e cancela as cobranças pendentes
no Mercado Pago, em melhor esforço, e consulta de volta; com criação não confirmada, recusa). Pagamento tardio continua
virando a exceção `paid_on_cancelled_order` (dinheiro preservado e visível, nunca estorno automático). Estoque, valores,
estados e textos da loja não mudam.

## Impacto e rollback
- **Impacto:** a equipe passa a seguir no painel o mesmo procedimento do `CHECKOUT_PRO.md` §9. Nenhum dado gravado.
- **Rollback:** reverter o PR (só texto e testes; sem migration, schema nem dado).

## Cenários de falha (regra do dono)
- **Pagamento depois do cancelamento** (o link antigo ainda foi usado): exceção `paid_on_cancelled_order`, visível no
  painel; a equipe devolve pelo painel do Mercado Pago (A-10). Coberto por teste.
- **Cobrança pendente que o Mercado Pago não cancelou:** fica pendente (nada declarado sem prova). Coberto por teste
  existente.
- **Criação não confirmada:** o cancelamento continua recusado (pode existir link pagável). Coberto por teste existente.
- **Clique duplo / concorrência no cancelamento:** sem mudança (revalidação sob trava, R-37).

## Testes (antes da mudança)
Em `tests/db/checkout-pro-charges.test.ts`, seção 6:
- o texto dos dois rótulos não manda "combinar o pagamento manualmente" e cita o caminho real (prazo vencido: cancelar e
  pedido novo; criação não confirmada: não pode ser cancelado, pedido novo) — **falha antes**;
- o procedimento que o rótulo manda é possível: sessão com prazo vencido → o cancelamento conclui (pede o fim da vigência);
  pagamento posterior do link antigo → `paid_on_cancelled_order`, pedido continua cancelado.

Ação humana com prova (conferir o pagamento pelo número no Mercado Pago e aplicar ao pedido) fica para depois da homologação,
com revisão financeira (RISK_REGISTER, R-90).
