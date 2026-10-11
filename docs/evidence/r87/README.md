# R-87 — evidências

- `before.log`: `tests/db/r87-guest-orders.test.ts`, escrito ANTES, na `main` `a3d563c` → **11 de 12 falham**: o checkout sem
  login sobrescrevia nome, telefone e documento da conta, gravava o endereço e ligava o carrinho; nada marcava o pedido; a
  sessão da dona do e-mail abria a página pública e o pagamento; a conta recebia endereço, observação e documentos; não havia
  pós-venda pela permissão do pedido, motivo de troca, selo de arrependimento nem a coluna da migration. O 12º (o e-mail da
  conta aponta para "Minha conta") já passava.
- `after.log`: o mesmo arquivo depois da implementação, junto do `hardening.test.ts` (o teste de acesso à página do pedido
  afirmava que a conta dona abria pedido feito SEM login — exatamente o que o R-87 muda; agora: sem login → só a permissão
  do pedido; com a conta → a conta abre) → **23/23**. Suíte completa local: 1603/1610 — as **7** falhas restantes são do
  ambiente Windows (2 do `ops.test.ts`, já conhecidas; as outras 5, testes de banco que estouram os 5 s, entre eles os de
  rollback de migration). Correção da conferência do delta: antes dizia "6"; o log da suíte inteira não foi guardado.
- Capturas (computador e celular: página do pedido sem conta com o formulário e a confirmação; conta com o pedido marcado;
  painel com o selo de arrependimento; texto do checkout) vão para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Revisão independente do PR #38 (M-1 a M-5 e BAIXA de código)
- `review-before.log`: os testes reforçados rodando no `e212486` → **7 falhas**: selo (dias do calendário e troca), preenchimento
  (ramo do orçamento e lógica invertida), padrão da coluna (`DEFAULT true`), rollback atômico, "Meus pedidos" redirecionando
  quem está logado, texto "com pagamento, envio e documentos" e a devolução sem conta (etiqueta e e-mail).
- `review-after.log`: depois das correções, suíte por suíte (R-87, `hardening`, pós-venda, conta, pedidos, orçamento → Checkout
  Pro, devoluções, anexos, concorrência, estornos). No Windows, rodar muitas suítes de banco num só processo estoura os 5 s
  dos testes (a máquina fica sem fôlego); uma por vez, todas passam. O CI Linux é a referência.

## Conferência do delta `e212486..89df803` (D-1 e BAIXA B-1 a B-5)
- `delta-before.log`: os testes novos ANTES da correção, sobre o `89df803` → **3 falhas** pelos motivos certos: "estornar
  logo" com pagamento tardio em pedido cancelado (B-1), estornos ausentes na página do pedido (B-2) e o texto "logo abaixo"
  na página pública (B-2). Os testes de comportamento do B-5 (logado → código → Checkout Pro; rota da etiqueta) já passam:
  cobrem o que o `89df803` corrigiu, agora sem regex de código-fonte.
- `delta-before-e212486.log`: o teste "M-2 (e-mails)" (devolução e estorno de pedido marcado → Meus pedidos), separado do teste
  da etiqueta, rodando sobre o código do `e212486` (só `src` e `config` daquele SHA; testes deste) → **falha** (o e-mail levava
  à conta).
- `delta-after.log`: depois da correção, suíte por suíte (uma por vez, no Windows): delta, cartão da devolução, R-87,
  `hardening`, pós-venda, estornos (26C.3), devoluções (25), conta.
- `rollback.log`: ensaio do rollback num banco DESCARTÁVEL do container local (`infinity_r87_rollback_test`, apagado no fim):
  com uma solicitação de troca, o rollback é **recusado** e nada muda; sem troca, reverte (coluna, CHECK e registro da
  migration); `migrate deploy` reaplica com o padrão MARCADO. Script: `rollback-rehearsal.sh`.
- `delta-checks.log`: `typecheck` (0 erros), `lint` (0 erros), `build` (compila; só o `EPERM` de link simbólico do Windows na
  etapa `standalone`), E2E da conta (`conta.spec.ts`, com o D-1) **11/11** e a suíte E2E `main` inteira **117 passaram, 3
  pulados, 0 falhas** — servidor de produção local, banco recriado com as fixtures do E2E.

**Bancos locais (B-4):** a migration `20261028130000` mudou (padrão e preenchimento) depois de a versão do `e212486` ser
aplicada em bancos locais de teste. O `migrate deploy` não reaplica migration já registrada: banco local ou de demonstração que
aplicou a versão do `e212486` deve ser **recriado** (o de teste do E2E é recriado a cada rodada). Homologação e produção nunca
aplicaram essa versão.
