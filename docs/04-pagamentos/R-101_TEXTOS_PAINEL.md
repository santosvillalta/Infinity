# R-101 — textos do painel que prometiam ação inexistente ou escondiam o caminho do dinheiro

> [Índice da documentação](../README.md) › **Pagamentos**

> Risco R-101 (LOW), da revisão independente do PR #36, BAIXA-6 e MÉDIA-2(ii), mais o achado A da conferência do delta do #36.
> PR dos baixos, parte 2b, da fila da coordenação (11/10/2026). Base: `main` (`71e129e`). Escrito ANTES da implementação.
> **Muda texto do painel: vai para o "sim" do dono, com capturas.**

## Problema
- **(a)** A cobrança retida por valor (`held_amount`) diz "Decida e registre manualmente", e a retida por meio (`held_method`)
  diz "Decida manualmente". Mas **não existe registro manual de pagamento no pedido** (`CHECKOUT_PRO.md` §9.1): o pedido só
  fica pago por cobrança aprovada e consultada por id.
- **(b)** No pedido cancelado com pagamento tardio (`paid_on_cancelled_order`):
  - a exceção manda "Estorne o pagamento" sem dizer que, no Checkout Pro, a devolução é só pelo painel do Mercado Pago (A-10);
  - logo abaixo, a tela mostra "Nenhuma ação de pagamento disponível nesta situação".
- **(c)** Fora de "Aguardando pagamento", o painel esconde TODO texto de orientação da sessão.
  - Isso inclui as sessões em criação, incertas e divergentes, que a prontidão ainda conta em pedido cancelado.
  - Quem abre o pedido não sabe o que fazer, nem que um pagamento que chegar vira exceção.

## Regra nova (textos)
- **(a) Retida por valor:**
  > Confira o valor no painel do Mercado Pago (parcelamento com juros? — K7). Se não for aceitar, devolva por lá. Nada foi
  > aplicado ao pedido e não existe registro manual de pagamento: o pedido só fica pago por cobrança aprovada e conferida.

  **Retida por meio:**
  > Pago com meio fora de cartão de crédito/Pix (K8). Confira no painel do Mercado Pago e devolva por lá se não for aceitar.
  >
  > _Atualizado no CP-07 (`CP07_SALDO_E_DEBITO.md`): a lista aceita passa a ser cartão de crédito ou débito, saldo do Mercado Pago e Pix; o texto atual cita também a retida antes de o meio entrar nessa lista (`held_sticky_method`)._
  > Nada foi aplicado ao pedido e não existe registro manual de pagamento.
- **(b) Exceção "Pagamento recebido em pedido cancelado":**
  > O pedido continua cancelado (não reabre nem é enviado). Devolva o pagamento — no Checkout Pro, só pelo painel do Mercado Pago —
  > e depois use "Verificar devolução no Mercado Pago". A pendência só encerra com o valor devolvido.

  Com exceção aberta, a tela não mostra "Nenhuma ação de pagamento disponível".
- **(c) Linha neutra por situação do pedido**, para as sessões que ainda podem receber pagamento (em criação, aberta, prazo
  vencido, incerta, divergente):
  - pedido pago, em preparação, enviado ou entregue: "Pedido já pago: esta sessão antiga não exige ação.";
  - pedido cancelado: "Pedido cancelado: pagamento que chegar por esta sessão aparece como exceção, com o dinheiro preservado; a
    devolução é feita só no painel do Mercado Pago.";
  - pedido estornado: nenhuma linha. Nada foi decidido para esse caso, e o painel não inventa;
  - aguardando pagamento: as orientações de hoje (R-90), sem mudança.

## O que NÃO muda
- Nenhuma regra de dinheiro: nada é aplicado, devolvido ou cancelado automaticamente.
- Os botões ("Verificar no Mercado Pago", "Verificar devolução no Mercado Pago").
- O R-90: com o pedido aguardando pagamento, a orientação de cancelar e refazer continua igual.

## Impacto e rollback
- Só texto e uma condição de exibição no painel. Sem migration.
- Rollback: reverter o PR.

## Cenários de falha (regra do dono)
- **Equipe segue o texto ao pé da letra:** não há mais promessa de "registro manual" nem de estorno pela Infinity no Checkout
  Pro (o servidor recusa, A-10). O caminho real (painel do Mercado Pago e "Verificar devolução") está escrito.
- **Pedido pago com sessão antiga:** a linha diz que não há ação. Não manda cancelar pedido pago, e o servidor recusa de
  qualquer forma.
- **Concorrência, resposta perdida, provedor fora, acesso de outra pessoa:** sem mudança, porque é só texto.

## Testes (antes da implementação)
- `tests/db/checkout-pro-charges.test.ts`, seção 6:
  - os rótulos `held_amount` e `held_method` não falam em "registre manualmente" e citam o painel do Mercado Pago;
  - `checkoutSessionAction` dá a linha neutra por situação: pago, cancelado, estornado sem linha, e aguardando como antes;
  - substitui a regra "só aguardando pagamento" do R-90, MÉDIA-1, que muda de propósito.
- `src/lib/__tests__` ou `config/__tests__`: o texto da exceção `paid_on_cancelled_order` cita o painel do Mercado Pago e o botão
  "Verificar devolução no Mercado Pago".
- Capturas do painel, no computador e no celular: pedido pago com sessão vencida, pedido cancelado com pagamento tardio e
  cobrança retida.

## Revisão independente (PR #53, SHA `b6a7068`) e correções
A revisão (Opus 5.5, revisor + financeira) concluiu **CORREÇÃO OBRIGATÓRIA**: 2 MÉDIA, 5 BAIXA, nenhuma BLOQUEANTE ou ALTA.
Escrito antes da correção. Os testes novos falham no código revisado (`docs/evidence/r101/review-before.log`).

| Achado | Correção |
|---|---|
| **MÉDIA-1**: "Pedido já pago: esta sessão antiga não exige ação" aparecia mesmo com disputa aberta, segunda cobrança retida ou conta/ambiente divergente na sessão. A sessão que pagou continua `open`/`term_elapsed` (nada a encerra sem K2), então a frase aparecia em todo pedido pago. | 1. `checkoutSessionAction(estado, pedido, cobrançaPendente)`: a sessão com cobrança RETIDA (qualquer veredito que não seja "ligada") ou com disputa aberta (`sessionNeedsChargeAction`) diz **"Pedido já pago, mas esta sessão tem cobrança retida ou em disputa: siga a orientação de cada cobrança abaixo; disputa se acompanha e responde no painel do Mercado Pago, dentro do prazo de lá."**<br>2. `env_mismatch` com pedido pago manda revisar a configuração e o painel do Mercado Pago.<br>3. Sem pendência, a frase vira "esta sessão não exige ação", sem "antiga".<br>4. A cobrança ligada com disputa aberta ganha orientação própria. Antes, mostrava só "expedição bloqueada". |
| **MÉDIA-2**: a cobrança retida por valor ou meio dizia "se não for aceitar, devolva": um "aceitar" que não existe. A cobrança retida nunca paga o pedido. | O texto diz que **a cobrança não paga o pedido** e que **não há como aceitá-la aqui**: não existe registro manual. Manda conferir e **devolver no painel do Mercado Pago**. E diz a consequência: **sem a devolução, o dinheiro fica retido**. Vai para o "sim" do dono, junto com as capturas. |
| **BAIXA-3**: "aparece como exceção" é impreciso: valor, meio, conta ou ambiente divergente viram cobrança RETIDA | "aparece neste pedido (como exceção ou como cobrança retida)", tanto na linha do pedido cancelado quanto no rótulo do prazo vencido (R-90) |
| **BAIXA-4**: pedido cancelado com cobrança retida e sem exceção ainda mostrava "Nenhuma ação de pagamento disponível" | A linha some também quando o bloco do Checkout Pro tem cobrança retida ou em disputa |
| **BAIXA-5**: "no Checkout Pro, só pelo painel" sugeria outro caminho para a cobrança direta, que não existe na tela | "Devolva o pagamento pelo painel do Mercado Pago (a Infinity não estorna pagamento de pedido cancelado)…" |
| **BAIXA-6**: conflito com a `main` (LOW 37, com o R-105) | Incorporada a `main`: LOW 36. O R-101 vai para a nota "Não entram". |
| **BAIXA-7**: comentário e documento desatualizados; lista de status pagos repetida | Comentário de `checkoutSessionAction` atualizado. `CHECKOUT_PRO.md` §9.2 alinhado: devolver no painel do Mercado Pago e anotar na observação interna do pedido. `stockConsumedStatuses` reutilizado (fonte única). typecheck e lint com log (`review-checks.log`). |

- **Impacto:** só textos e duas condições de exibição no painel do pedido. Nenhuma regra de dinheiro, estoque, pedido ou
  acesso muda, nada é automatizado e não há migration.
- **Rollback:** reverter o commit da correção. Os textos voltam aos do `b6a7068`; não há dado gravado a desfazer.
- **Cenários de falha:**
  - **Disputa num pedido já pago e entregue:** o bloco não diz mais "não exige ação" e manda acompanhar e responder no painel do Mercado Pago, dentro do prazo.
  - **Segunda cobrança retida num pedido pago:** a linha da sessão manda seguir a orientação da cobrança, que é devolver. Sem contradição.
  - **Conta ou ambiente divergente depois do pagamento:** manda revisar a configuração.
  - **Retida por juros (K7):** não oferece "aceitar". Diz que a cobrança não paga o pedido e que, sem a devolução, o dinheiro fica retido. Isso evita o cenário de cobrança dupla.
  - **Concorrência, resposta perdida, provedor fora, acesso de outra pessoa:** sem mudança, porque é só texto.
- **Fica registrado como risco (R-110, LOW)**, fora do escopo, com resíduos que já existiam:
  - a cobrança retida nunca sai da prontidão, mesmo depois de devolvida no Mercado Pago;
  - a prontidão fala em "prazo vencido em pedido aguardando/cancelado", mas conta só os aguardando.

## Conferência do delta (SHA `7738bee`) e correções
A conferência (Opus 5.5, revisor + financeira) deu **CORREÇÃO OBRIGATÓRIA**: 1 MÉDIA e 5 BAIXA, nenhuma BLOQUEANTE ou ALTA.
Escrito antes da correção. Os testes novos falham no `7738bee` (`docs/evidence/r101/delta-before.log`).

| Achado | Correção |
|---|---|
| **MÉDIA-A:** o pedido pago com **exceção aberta** ainda lia "esta sessão não exige ação". Acontece em dois casos: a segunda aprovação pelo mesmo link (`unmatched_provider_payment`) e o Pix tardio sem estoque (`paid_without_stock`). | `sessionNeedsChargeAction(cobranças, exceçõesAbertas)`: a exceção de pagamento aberta no pedido também conta como pendência. O texto passa a citar os três casos: **"Pedido já pago, mas há pendência de pagamento (cobrança retida, em disputa ou aviso de exceção): siga a orientação de cada uma abaixo…"**. Há teste de banco nos dois estados reais. |
| **BAIXA-B:** "sem a devolução, o dinheiro fica retido" supõe cobrança aprovada, mas a retida também pode estar recusada ou pendente. | "…**se estiver aprovada, devolva por lá** — sem a devolução, o dinheiro fica retido." |
| **BAIXA-C:** a mesma cobrança com disputa e com orientação de devolver. | O texto da disputa acrescenta: "Antes de devolver por fora, confira se a disputa já devolve o valor ao comprador (não devolva duas vezes)". O comportamento real só a homologação prova (K4). |
| **BAIXA-D:** o §9.2 manda devolver toda retida; os rótulos de conta, ambiente e moeda não dizem isso. | Anotado no **R-110 (c)**. |
| **BAIXA-E:** o R-110 estava sob o título das revisões do PR #38. | Seção própria no registro. |
| **BAIXA-F:** a asserção negativa do "aceitar" era frouxa. | Nenhum "aceit…" além de "não há como aceitá-la aqui". |

- **Impacto e rollback:** iguais aos da rodada anterior. Só texto e condição de exibição; reverter o commit.
- **Capturas novas:** o pedido pago com a segunda aprovação (exceção aberta) e os textos ajustados.

## Terceira conferência (SHA `8e9ca2c`): PODE SEGUIR, 6 BAIXA, corrigidas antes do "sim" do dono
Decisão da coordenação: corrigir agora, num push só, com capturas novas das telas que mudaram (E e F).

| Achado | Correção |
|---|---|
| **BAIXA-1:** a cobrança retida pendente ou em análise ficava sem orientação, e o `held_method` começava com "Pago com…", em conflito com "se estiver aprovada". | Valor e meio ganham a frase "Se estiver pendente ou em análise, confira de novo depois com “Verificar no Mercado Pago”". O meio passa a dizer "Cobrança com…". |
| **BAIXA-2:** o teste de banco da MÉDIA-A tinha os dois cenários juntos; no `7738bee` o segundo não chegou a rodar. O README dizia que a asserção da BAIXA-F falhava antes, mas ela passava (era de cobertura). | Agora são dois testes, cada um com a asserção positiva: "há pendência de pagamento…". Eles são de cobertura e passam no `8e9ca2c`, porque a correção já estava lá. O README foi corrigido. |
| **BAIXA-3:** "próximo livre: R-111" caía no bloco do "próximo trilho". | Decisão da coordenação: a `main` segue no bloco **111–130**; o próximo trilho passa para **131–140**. O bloco 91–110 está esgotado. O #52 fica alinhado. |
| **BAIXA-4:** o comentário, a linha do R-101 e os §9.2/§9.3 estavam desatualizados. | Atualizados: exceção aberta, "se estiver aprovada", pendente ou em análise, "não devolver duas vezes". |
| **BAIXA-5:** pedido pago com conta/ambiente divergente e exceção aberta. | A linha diz "siga a orientação de cada cobrança e de cada aviso abaixo". |
| **BAIXA-6:** no pago sem estoque, "estorne o pagamento por inteiro" não dizia onde. | Agora diz: "no Checkout Pro, pelo painel do Mercado Pago, e depois use “Verificar devolução no Mercado Pago”". |

Testes rodados antes da correção (`docs/evidence/r101/d2-before.log`):
- **Falham:** BAIXA-1 (texto da retida), BAIXA-5 e BAIXA-6.
- **Passam:** os dois de banco da BAIXA-2, de cobertura.
