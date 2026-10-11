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
| Prazo do link vencido | "Prazo vencido não prova que não haverá pagamento (K2). Não gere outro link; se o cliente pedir, confira no painel do Mercado Pago e combine o pagamento manualmente." | "Prazo vencido não prova que não haverá pagamento (K2): use “Verificar no Mercado Pago”; se não achar nada ou a consulta ficar inconclusiva, confira no painel do Mercado Pago pela referência (ref) abaixo antes de cancelar. Não existe pagamento manual nem link novo: se o cliente ainda quiser comprar, cancele este pedido (o cliente recebe o e-mail de cancelamento) e peça um pedido novo. Depois de cancelado, pagamento que chegar aparece como exceção, com o dinheiro preservado; a devolução é feita só no painel do Mercado Pago." |
| Criação não confirmada | "Pode existir link pagável no Mercado Pago. Use “Verificar no Mercado Pago”; não cancele nem ofereça outro pagamento até confirmar." | "Pode existir link pagável no Mercado Pago. Use “Verificar no Mercado Pago” e não ofereça outro pagamento. Este pedido não pode ser cancelado enquanto a criação não for confirmada (a verificação pode nunca confirmar): se o cliente quiser comprar, ele faz um pedido novo e este fica parado e visível. Os itens deste pedido seguem separados por até 30 min." |

**A orientação só aparece com o pedido "Aguardando pagamento"** (`checkoutSessionAction`, em `config/checkout-pro.ts`): a
sessão continua no estado em que ficou mesmo depois que o pedido é pago ou cancelado (nada a "fecha" sem prova — K2), e mandar
"cancele"/"refaça" num pedido pago levaria a cobrar de novo (revisão do PR #36, MÉDIA-1). O nome do botão "Verificar no
Mercado Pago" vem da mesma constante que os textos citam.

**Muda texto do painel:** capturas para o dono (computador e celular) antes do merge.

## O que NÃO muda
Nenhuma regra de pedido, pagamento ou estoque: o cancelamento continua como está (com prazo vencido, pede o fim da vigência e cancela as cobranças pendentes
no Mercado Pago, em melhor esforço, e consulta de volta; com criação não confirmada, recusa). Pagamento tardio continua
virando a exceção `paid_on_cancelled_order` (dinheiro preservado e visível, nunca estorno automático). Estoque, valores,
estados e textos da loja não mudam.

## Impacto e rollback
- **Impacto:** a equipe passa a seguir no painel o procedimento do `CHECKOUT_PRO.md` §9 (conferir pela referência no
  painel do Mercado Pago antes de cancelar; devolução de pagamento tardio só pelo painel do Mercado Pago — A-10). Nenhum dado
  gravado.
- **Rollback:** reverter o PR (só texto e testes; sem migration, schema nem dado).

## Cenários de falha (regra do dono)
- **Pagamento depois do cancelamento** (o link antigo ainda foi usado): exceção `paid_on_cancelled_order`, visível no
  painel; a equipe devolve pelo painel do Mercado Pago (A-10). Coberto por teste.
- **Cobrança pendente que o Mercado Pago não cancelou:** fica pendente (nada declarado sem prova). Coberto por teste
  existente.
- **Criação não confirmada:** o cancelamento continua recusado (pode existir link pagável). Coberto por teste existente.
- **Mercado Pago fora ao cancelar** (pedido de fim de vigência e consulta falham): o cancelamento segue, a falha do pedido de
  fim de vigência fica registrada na sessão e um pagamento posterior vira `paid_on_cancelled_order`. Por isso o rótulo manda
  conferir pela referência ANTES de cancelar. Coberto por teste (revisão do PR #36).
- **Pedido já pago ou cancelado com sessão vencida ou não confirmada:** a orientação não aparece (MÉDIA-1). Coberto por teste.
- **Clique duplo / concorrência no cancelamento:** sem mudança (revalidação sob trava, R-37).

## Testes (antes da mudança)
Em `tests/db/checkout-pro-charges.test.ts`, seção 6:
- o texto dos dois rótulos não manda "combinar o pagamento manualmente" e cita o caminho real (prazo vencido: cancelar e
  pedido novo; criação não confirmada: não pode ser cancelado, pedido novo) — **falha antes**;
- o procedimento que o rótulo manda é possível: sessão com prazo vencido → o cancelamento conclui (pede o fim da vigência);
  pagamento posterior do link antigo → `paid_on_cancelled_order`, pedido continua cancelado.

Ação humana com prova (conferir o pagamento pelo número no Mercado Pago e aplicar ao pedido) fica para depois da homologação,
com revisão financeira (RISK_REGISTER, R-90).

## Revisão independente (10/10/2026, Sonnet 5.5, SHA `2e78435`, skills de acesso e financeira)
Veredito: **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR** (2 MÉDIA; nenhum BLOQUEANTE/ALTA). Comentário no PR #36. Destino:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| 1 | MÉDIA | a orientação aparecia também em pedido pago ou cancelado (a sessão não sai de `term_elapsed`/`unknown`) → "cancele e refaça" num pedido pago | **corrigido**: `checkoutSessionAction` só com pedido aguardando pagamento; teste de todas as combinações de estado × status |
| 2 | MÉDIA | o rótulo perdeu "conferir pela referência no painel do MP antes de cancelar" e "devolução só no painel do MP" (A-10); "MP fora" sem teste | **corrigido**: texto sugerido pelo revisor; teste "Mercado Pago fora ao cancelar"; cenário no documento. A tela do pedido cancelado com pagamento tardio não mostra o aviso A-10 (anterior a este PR) → **R-101** |
| 3 | BAIXA | "até a verificação" sugeria que verificar libera o cancelamento; reserva de 30 min não citada | **corrigido** no texto |
| 4 | BAIXA | "pagamento que chegar depois" só vale depois do cancelamento | **corrigido** ("Depois de cancelado, …") |
| 5 | BAIXA | testes: nome do botão não amarrado; "dinheiro preservado" não asserido; estado da sessão depois do pagamento tardio | **corrigido**: constante `VERIFY_SESSION_BUTTON`; pagamento aprovado preservado, nenhum estorno, estoque devolvido, sessão segue vencida |
| 6 | BAIXA | rótulos de cobrança retida (`held_amount`, `held_method`) mandam "registre/decida manualmente" — não existe registro manual | **registrado: R-101** (textos; aprovação do dono) |
| 7 | BAIXA | RISK_REGISTER no passado ("corrigido") antes do merge | **ajustado** ("muda no PR #36; vale com o merge") |

Evidência: `docs/evidence/r90/review-before.log` (3 falhas no `2e78435`) e `review-after.log` (86/86).
