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
| Prazo do link vencido | "Prazo vencido não prova que não haverá pagamento (K2). Não gere outro link; se o cliente pedir, confira no painel do Mercado Pago e combine o pagamento manualmente." | "Prazo vencido não prova que não haverá pagamento: use “Verificar no Mercado Pago”; se não achar nada ou a consulta ficar inconclusiva, confira no painel do Mercado Pago pela referência (ref) abaixo antes de cancelar. Não existe pagamento manual nem link novo: se o cliente ainda quiser comprar, cancele este pedido (o cliente recebe o e-mail de cancelamento) e peça um pedido novo. Depois de cancelado, pagamento que chegar aparece como exceção, com o dinheiro preservado; a devolução é feita só no painel do Mercado Pago." |
| Criação não confirmada | "Pode existir link pagável no Mercado Pago. Use “Verificar no Mercado Pago”; não cancele nem ofereça outro pagamento até confirmar." | "Pode existir link pagável no Mercado Pago. Use “Verificar no Mercado Pago” e não ofereça outro pagamento. Este pedido não pode ser cancelado enquanto a criação não for confirmada (a verificação pode nunca confirmar): se o cliente quiser comprar, ele faz um pedido novo e este fica parado e visível. A reserva dos itens deste pedido vence no prazo normal (30 min) e eles voltam ao estoque." |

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
- **Mercado Pago fora ao cancelar** (pedido de fim de vigência e consultas de cobrança falham): o cancelamento segue, a falha
  do pedido de fim de vigência fica registrada na sessão (`unknown_timeout`) e um pagamento posterior vira
  `paid_on_cancelled_order`. Por isso o rótulo manda
  conferir pela referência ANTES de cancelar. Coberto por teste (revisão do PR #36).
- **Pedido já pago ou cancelado com sessão vencida ou não confirmada:** a orientação não aparece (MÉDIA-1). Coberto por teste.
- **Clique duplo / concorrência no cancelamento:** sem mudança (revalidação sob trava, R-37).

## Testes (antes da mudança)
Em `tests/db/checkout-pro-charges.test.ts`, seção 6:
- o texto dos dois rótulos não manda "combinar o pagamento manualmente" e cita o caminho real (prazo vencido: cancelar e
  pedido novo; criação não confirmada: não pode ser cancelado, pedido novo) — **falha antes**;
- o procedimento que o rótulo manda é possível: sessão com prazo vencido → o cancelamento conclui (pede o fim da vigência);
  pagamento posterior do link antigo → `paid_on_cancelled_order`, pedido continua cancelado.
- acrescentados na revisão do PR #36: a orientação da sessão só aparece com o pedido aguardando pagamento (MÉDIA-1); com o
  Mercado Pago fora ao cancelar, o cancelamento segue e o pedido de fim de vigência fica registrado como falha
  (`unknown_timeout`).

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

## Conferência do delta `2e78435..3552d9a` (Sonnet 5.5)
Veredito: **APROVADO COM RISCO RESIDUAL DOCUMENTADO** (comentário no PR #36). 5 BAIXA:

| # | Achado | Destino |
|---|---|---|
| A | fora de "Aguardando pagamento" a função esconde TODO texto da sessão, inclusive `creating`/`env_mismatch` (a prontidão ainda conta essas sessões em pedido cancelado) | **registrado no R-101** (linha neutra para pedido fora de "aguardando": texto novo, aprovação do dono) |
| B | a mitigação do R-101(b) citava o rótulo do R-90, que some justamente no pedido cancelado | **corrigido** no R-101 |
| C | a ligação do painel com a função não tinha teste | **corrigido**: `config/__tests__/checkout-session-panel.test.ts` |
| D | o teste "MP fora" só derrubava o fim de vigência e a asserção era frouxa | **corrigido**: consultas de cobrança também fora; `expireRequestCode` = `unknown_timeout` |
| E | "seguem separados por até 30 min" engana num pedido parado por tempo indefinido; README da evidência descrevia mal as falhas | **corrigido**: "A reserva dos itens deste pedido vence no prazo normal (30 min) e eles voltam ao estoque." (captura nova para o dono); README corrigido |

## Aprovação visual
O dono aprovou os textos (11/10/2026, registrado no PR #36 pela coordenação) com **"sim, sem o K2"**: o código interno "(K2)"
saiu do texto de "Prazo do link vencido" (só essa mudança; teste: o texto não traz código interno). A frase nova da reserva
do caso "Criação não confirmada" segue para o OK do dono pela coordenação.
