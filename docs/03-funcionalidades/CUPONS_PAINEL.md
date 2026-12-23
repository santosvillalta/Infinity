# Painel › Cupons + R-213 (limite total de usos) — Arquiteto 34, 08/11/2026

Pedido do dono (08/11): criar o cupom dos cartões das encomendas (VOLTEI10) pelo painel. Até aqui o módulo de cupons
(`src/modules/coupons/coupons.service.ts`) e a aplicação no carrinho/checkout existiam, mas **nenhuma tela** criava cupom.
Escrito ANTES do código (CLAUDE.md, "Segurança e dinheiro vêm antes de prazo").

## 1. O que muda

| Parte | Antes | Depois |
|---|---|---|
| Tela | não existe | `/admin/cupons` (lista + novo + detalhe/editar + pausar/reativar + usos) |
| Permissão | `products.write` (estoque também tinha) | **`coupons.write`**, só o Administrador (migration `20261108140000_coupons_permission`, só INSERT) |
| Reautenticação | — | criar, editar e reativar pedem o código do Authenticator (`coupon.save`, `coupon.resume`); pausar não (só tira desconto) |
| Validação no servidor | % 1–100, fixo ≥ 1 | % **1–50**; fixo **R$ 1,00–R$ 500,00** e exige compra mínima **maior** que o valor; frete grátis com valor 0; fim depois do início e no futuro (ao criar, ou ao editar QUANDO a data de fim foi mudada — r221, B-2); usos por cliente ≤ limite total; código 3–30 letras/números/hífen, sem espaço, único sem diferença de maiúscula/minúscula (`config/coupons.ts`) |
| Criar/editar (fonte de regra) | `upsertCoupon` (sem tetos) era a API do módulo | **uma fonte só**: `coupons-admin.service.ts` (tetos, foto, auditoria). `upsertCoupon`/`deactivateCoupon`/`listCoupons` saíram do código de produção; o `upsertCoupon` virou ajudante SÓ de teste (`tests/db/helpers/coupons.ts`, para os testes do checkout montarem cenários fora dos tetos). Teste estático `config/__tests__/coupons-single-writer.test.ts`: só esse service grava na tabela `coupons` (r221, M-1) |
| Editar | `upsertCoupon` sobrescrevia tudo pelo código | código nunca muda; tipo só muda enquanto nenhum pedido usou; o resto muda com a "foto" que a tela viu (duas abas: a segunda é recusada) |
| Apagar | não havia | continua **não havendo**: cupom usado fica para sempre (pedido e auditoria apontam para ele); pausar é o "desligar" — e **pausar vence sempre**, mesmo com a foto velha (freio de emergência; reativar confere a foto — r221, B-1) |
| Auditoria | `coupon.created/updated/deactivated` | + `coupon.paused`, `coupon.resumed`, com antes/depois |
| Regra do desconto | `validateCoupon` | **a mesma** (nada duplicado); só a CONTAGEM do limite total muda (R-213, §3). A tela conta as vagas na mesma régua, numa consulta só (r221, B-5) |

A tela reutiliza o service: `validateCoupon`, `lockCoupon` e o cálculo (`percentOf`, `Math.min`) não mudam. O checkout
(`checkout.service.ts`) e o carrinho não são tocados.

## 2. Cenários de falha

| Cenário | O que acontece |
|---|---|
| Clique duplo em "Criar" | o 2º esbarra no código único → "Já existe um cupom com este código" (nada duplicado) |
| Duas abas editando | cada formulário leva a foto do cupom que mostrou; o servidor trava a linha e recusa se mudou ("Este cupom mudou desde que você abriu a tela") |
| Editar enquanto um cliente fecha pedido | a edição trava a mesma linha que o checkout (`lockCoupon`, `FOR NO KEY UPDATE`): ficam em série. O pedido usa a regra de antes OU a de depois, nunca uma mistura |
| Resposta perdida (a tela não recebe o "salvo") | recarregar mostra o estado real; repetir "Criar" cai no código único; repetir "Editar" cai na foto (recusa sem estragar) |
| Pessoa sem permissão (Estoque, Atendimento, Financeiro) | rota bloqueada no middleware e o service recusa (`coupons.write`) — teste |
| Sessão roubada sem o celular | criar/editar/reativar pedem o código do aplicativo (vale 5 min) |
| Desconto absurdo digitado por engano (ex.: 90%, R$ 5.000) | recusado no servidor (teto), com a explicação |
| Cupom de valor fixo maior que o carrinho | recusado na criação (compra mínima > valor); no checkout o `Math.min` + R-181 (total zero não vira pedido) continuam |
| Cupom já usado e pausado | some do checkout na hora ("Cupom inválido ou indisponível", R-149); pedidos antigos ficam como estão |
| Robô sem conta cria pedidos sem pagar para esgotar o limite total (R-213) | ver §3 |
| Provedor fora | não se aplica (nada sai da loja) |

## 3. R-213 — limite total esgotável por pedidos não pagos (MÉDIA, achado da Revisão Geral 2)

**Antes:** `validateCoupon` contava TODA linha de `coupon_redemptions` (criada junto com o pedido, ainda não pago). Um robô
sem conta, com um cupom de "100 usos", criava 100 pedidos sem pagar e o cupom acabava para os clientes de verdade — para sempre,
porque nada apagava a linha.

**Depois** (só a contagem, em `coupons.service.ts`): o uso ocupa a vaga quando o pedido

- foi pago (`paid`, `preparing`, `shipped`, `delivered`), ou
- ainda aguarda pagamento **segurando estoque** (reserva `active` — a mesma régua do estoque, que já respeita o teto da cobrança
  com resultado desconhecido, R-37/R-40) **ou** foi criado há menos de `reservationTtlMinutes` (pedido sem reserva).

Não ocupa: pedido cancelado, estornado, ou não pago cuja reserva já venceu e foi liberada.

**Lado seguro:** na dúvida, conta (reserva ativa mesmo já vencida, até o job liberar; cobrança desconhecida segura a reserva). A
vaga só volta com a mesma prova que devolve o estoque.

**Exceção aceita (a mesma já aprovada para o estoque):** um pedido que perdeu a vaga e é pago depois volta a contar; o limite
pode passar por pouco. A tela mostra "usos pagos" × limite e, quando passa, avisa (na lista: "passou N do limite (pagamento
atrasado)"; no detalhe: um aviso explicando o porquê) — pedido da coordenação, 08/11. Teste: `r213-cupom-limite-total.test.ts`
("exceção aceita"). Tetos (1–50%; R$ 1–500 com compra mínima maior) e timestamp da migration confirmados pela coordenação (08/11). Para o VOLTEI10 não importa: ele não tem
limite total.

**Limite por cliente (R-214, BAIXA, sem código neste PR):** continua contando todo pedido do cliente, inclusive o cancelado. É
o lado seguro (nunca dá dois descontos), mas o cliente cujo pedido foi cancelado pela loja não consegue usar o cupom de novo. Se
acontecer, o dono cria um cupom próprio para ele. Correção possível depois: não contar pedido cancelado sem pagamento.

O R-180 (visitante sem conta segura só parte da prateleira) continua limitando quantos pedidos não pagos um robô consegue manter.

## 4. Impacto

- **Cliente:** nada muda no carrinho/checkout, a não ser que um cupom com limite total "esgotado por pedidos não pagos" volte a
  valer (R-213). Mensagens iguais (R-149).
- **Dinheiro:** o desconto só existe se o dono criar o cupom; os tetos evitam erro de digitação. Pagamento tardio pode passar o
  limite total por pouco (§3).
- **Banco:** 1 migration só de dados (permissão). Nenhuma tabela/coluna nova.
- **Quem perde acesso:** o papel Estoque deixa de poder criar cupom pelo service (nunca houve tela). Só o Administrador.

## 5. Rollback

1. `git revert` do merge + deploy (a tela some; o checkout volta à contagem antiga).
2. Opcional: `docs/rollback/20261108140000_coupons_permission.down.sql` (tira a permissão). Os cupons criados **ficam**: são
   dados do dono, os pedidos apontam para eles; o checkout antigo continua aplicando-os.
3. Ensaio: `docs/evidence/cupons-painel/rollback.log`.

## 6. Como o dono cria o VOLTEI10 (depois do merge e da instalação)

1. Painel → **Promoções** → aba **Cupons** → **Novo cupom**.
2. Código `VOLTEI10` · Tipo **Porcentagem** · Valor `10` · Compra mínima **vazia** · Usos por cliente `1` · Limite total
   **vazio** · Começa **vazio** · Termina **28/02/2027 23:59** · Ativo **ligado**.
3. Digite o código do Authenticator → **Criar cupom**.
4. Teste: entre numa conta de cliente, ponha um produto no carrinho e digite `voltei10` → aparece 10% de desconto. Saindo da
   conta, aparece "Este cupom é só para clientes com conta."

## 7. Testes e evidências

| O quê | Onde |
|---|---|
| R-213: falha ANTES (2 de 6: vaga não volta após a reserva vencer; cancelado não devolve) e passa DEPOIS | `tests/db/r213-cupom-limite-total.test.ts`; `docs/evidence/cupons-painel/r213-before.log` e `r213-after.log` |
| Painel: permissão (Estoque/Atendimento/Financeiro recusados), reautenticação por chave, tetos, código (espaço, acento, `_`/`%`, maiúscula), datas, VOLTEI10 do dono (10%, 1 por cliente só com conta, fim 28/02/2027 23:59 BRT), pausar (clique duplo = 1 auditoria) → recusado → reativar, editar (código fixo, foto velha recusada, tipo trava depois de usado), usos pagos e desconto concedido, duas abas, clique duplo em Criar; r221: pausar com foto velha vence (reativar não), cupom vencido editado sem mexer no fim, pedido antigo intacto depois de editar/pausar | `tests/db/cupons-painel.test.ts` (13); `docs/evidence/cupons-painel/painel-db.log` |
| Suítes antigas de cupom sem regressão | `r146-cupom-frete` (21), `r149-cupom-tentativas` (9), `pricing` (12), `cart` (13), `checkout` (13), `hardening` (11), `insights` (16) |
| E2E: criar (recusa 60%) → cliente com conta aplica no celular → pausar → "Cupom inválido ou indisponível." → reativar com código → aplica de novo; Estoque não vê a tela | `tests/e2e/cupons.spec.ts` (local, servidor de desenvolvimento: `docs/evidence/cupons-painel/e2e-local.log`; a prova oficial é o CI) |
| Estáticos: catálogo de reautenticação, painel de impacto, menu (item novo no fim do grupo) | `config/__tests__/admin-step-up.test.ts`, `admin-action-impact.test.ts`, `admin-menu.test.ts` |
| Rollback da migration ensaiado (ida, volta com o cupom preservado, ida de novo) | `docs/evidence/cupons-painel/rollback.log` |

## 8. Autorrevisão (Opus, autor — NÃO substitui a revisão independente)

Lida com `infinity-reviewer`, `infinity-financial-review` e `infinity-security-review`:
- **Resultado desconhecido nunca vira "não pago" por suposição:** a vaga só volta com a mesma prova que devolve o estoque (reserva
  liberada pelo job, que já segura a cobrança desconhecida até o teto R-37) ou com o pedido cancelado/estornado. Reserva vencida
  mas ainda `active` conta (teste).
- **Trava:** a contagem nova roda dentro da transação do pedido, depois de `lockCoupon` (R-147 inalterado; os testes de corrida do
  R-147 passam). Editar/pausar trava a mesma linha (`FOR NO KEY UPDATE`); ordem de trava do checkout (produtos → cupom) preservada,
  o painel só trava o cupom: sem ciclo.
- **Dinheiro:** nenhuma regra de desconto nova; `validateCoupon`/`percentOf`/`Math.min`/R-181 intocados. Tetos evitam digitação errada.
- **Acesso:** `coupons.write` no service (não só na tela), rota no middleware, reautenticação ANTES do service, auditoria na mesma
  transação com antes/depois. Sem apagar. Código só `[A-Z0-9-]` (sem curinga; unicidade por `upper(code) =`, nunca ILIKE).
- **Oráculo (R-149):** mensagens ao cliente inalteradas.
- **Limite conhecido:** pagamento tardio pode passar o limite total por pouco (§3); R-214 (limite por cliente conta cancelado) fica
  documentado para depois.

## 9. Revisão independente r221 (Fable, 08/11) — APROVADO COM RESSALVAS 0/0/1/6, tratadas no mesmo PR

| Achado | O que mudou | Prova |
|---|---|---|
| M-1 porta lateral `upsertCoupon` sem tetos | saiu do código de produção (com `deactivateCoupon`/`listCoupons`); ajudante só de teste | `config/__tests__/coupons-single-writer.test.ts` |
| B-1 pausar recusado por foto velha | pausar vence sempre; reativar confere a foto | `cupons-painel` "B-1" |
| B-2 editar vencido exigia novo fim | a regra "fim no futuro" só vale se a data de fim mudou (ao minuto) | `cupons-painel` "B-2" |
| B-3 pedido antigo não conferido | asserção: desconto, total e código do pedido iguais depois de editar e pausar | `cupons-painel` "B-3" |
| B-4 E2E do Estoque fraco | `/admin/cupons` e `/admin/cupons/novo` → `/admin?sem-permissao=1` | `tests/e2e/cupons.spec.ts` |
| B-5 N+1 em `usageOf` | vagas ocupadas no mesmo SQL agregado (mesma régua de `heldUseWhere`) | `r213`: tela = checkout nos casos 1 e 5 |
| B-6 `ForbiddenError` cru em novo/detalhe | "Sem permissão" amigável, igual à lista | (o middleware já barra; ver B-4) |

> **Arq 51 (20/12/2026, R-221):** os cupons de **parceiro** (link com desconto automático, código interno `PARCEIRO-…`) não aparecem nesta
> tela e não são editáveis aqui (`lockById` recusa); o %, o pausar e as datas deles ficam em Promoções › Parceiros ([`LINK_PARCEIRO.md`](LINK_PARCEIRO.md)).
> O escritor continua um só (`coupons-admin.service.ts`).
