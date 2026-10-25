# CP-07 — Checkout Pro: saldo do Mercado Pago e cartão de débito pagam o pedido

> Escrito ANTES da implementação (regra de mudança sensível do `CLAUDE.md`). Base: `main` 9b7c59b. Autor: Arquiteto 9.

## 1. Decisão e motivo
**Decisão do dono (26/10/2026, chat da coordenação — opção "A"):** aceitar também **saldo em conta** (`account_money`) e
**cartão de débito** (`debit_card`) como pagamento normal, além de Pix e cartão de crédito.

**Prova:** na compra-teste real de 25/10/2026, pedido nº 2 (registro no PR #148, `docs/evidence/deploy-9b7c59b/servidor.log`, e nas notas do Arquiteto 9), a página do Mercado Pago ofereceu
saldo em conta, mesmo com só boleto excluído (`excluded_payment_types=[ticket]`, que é o que o MP aceita: a lista longa deu
HTTP 400 — `CP06_PREFERENCIA_400.md`). A cobrança `account_money` aprovada de R$ 11,94 ficou **retida** (`held_method`).

A retenção funcionou como projetada: o pedido não foi pago e nenhum link novo foi entregue (R-89). Mas a experiência é ruim.
O cliente paga um meio que o próprio Mercado Pago oferece, e a loja não reconhece o pagamento. O pedido fica aguardando, e o
dinheiro só volta por estorno manual no painel. Com o MP oferecendo saldo e débito, reter vira caso comum, não exceção.

## 2. O que muda
- `checkoutProConfig.acceptedCharges` passa a aceitar `credit_card`, `debit_card`, `account_money` e `bank_transfer`+`pix`.
- **Continuam retidos** (`held_method`): pré-pago (`prepaid_card`), Linha de Crédito / Mercado Crédito (`digital_currency`) e
  qualquer tipo desconhecido. A regra é a lista explícita de aceitos: o que não estiver nela é retido.
- Enum `PaymentMethod` ganha `account_money`, numa migration ADITIVA (`ALTER TYPE … ADD VALUE`), porque a cobrança ligada grava
  `payments.method`. `debit_card` já existe no enum desde o init.
- Rótulos: "Saldo do Mercado Pago" no painel e na conta do cliente.
- O aviso da etapa de pagamento (#145) muda para "Aceitamos Pix, cartão de crédito, cartão de débito e saldo do Mercado Pago."
- `cardBrand` é gravado também para débito (bandeira do MP, ex. `debvisa`), como já acontece no crédito.
- `held_method` passa a ser **persistente**: uma observação retida por meio não vira `linked` numa consulta posterior (§4).

## 3. O que NÃO muda
- **Valor (K7):** o valor da cobrança tem de ser igual ao do pedido, senão `held_amount`.
- **Conta (`held_account`), ambiente (K6, `held_environment`), moeda e identidade:** sem mudança.
- **Estorno (A-10):** só no painel do Mercado Pago. Nenhum estorno automático.
- **`checkout_sessions.methods`** (CHECK `credit_card`/`pix`): é o que a sessão declara oferecer, não a lista do que se aceita.
  Fica igual, sem mudança de CHECK.
- **K1/K6 continuam bloqueando a produção**, e R-06 continua aberto.
- **Liquidação:** usa a mesma linha única e o mesmo `settle` de hoje. O meio só muda o rótulo gravado.

## 4. Cenários de falha
- **Resposta perdida, duplicidade, clique duplo, concorrência:** o caminho de ligação é o mesmo do cartão (uma linha por
  `externalId`, uma liquidação; testes de concorrência existentes). Os testes novos repetem replay de webhook e de descoberta
  para saldo e débito.
- **Débito ou saldo aprovado em dobro (dois pagamentos):** cai na exceção `order_already_paid` de hoje, visível e sem estorno
  automático.
- **Saldo ou débito estornado ou com chargeback no MP:** a mesma leitura de estado que já existe para o cartão.
- **Provedor fora:** nada muda; a descoberta tenta de novo.
- **Pré-pago e Linha de Crédito:** continuam retidos, sem link novo (R-89). O cliente vê "não pague de novo" na página do
  pedido.
- **Cobrança antiga já retida (`held_method` de `account_money`, pedido nº 2 de 25/10/2026 em produção):** HOJE a conferência
  reavalia uma observação retida sem pagamento ligado a cada consulta (só a retenção sobre cobrança já LIGADA é persistente). Com
  a regra nova, a próxima descoberta ligaria esse saldo e marcaria o nº 2 como **pago**, mesmo com o dono estornando. Isso é
  dinheiro e estoque decididos por uma regra que não valia quando a cobrança chegou. Por isso **`held_method` passa a ser
  persistente**: uma observação já retida por meio não volta a `linked` sozinha. A cobrança fica para revisão humana, e o dono
  estorna no painel. Teste cobre isso.
- **Acesso de outra pessoa:** nada muda na autorização. A conferência é do servidor, por consulta ao MP por id.

## 5. Migration
`20261031090000_payment_method_account_money`: `ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'account_money';`.
- Aditiva e sem reescrita de tabela. O valor só é usado depois do commit.
- O timestamp vem depois da última da `main` (`20261030090000`) e de todo PR aberto. Os PRs da IA ficam na faixa
  `20261010`–`20261016`, a reservar `20261023`–`20261027`.
- **Rollback da migration: NÃO existe.** O Postgres não remove valor de enum sem recriar o tipo, e o enum precisa FICAR: o
  Prisma Client valida o enum ao ler, então um cliente gerado sem `account_money` FALHA ao ler qualquer `payments` com
  `method = 'account_money'` ("Value 'account_money' not found in enum"). Isso derruba o pedido no painel, a conta do cliente,
  o e-mail e o financeiro (revisão do #149, A-2).

## 6. Rollback (código) — parcial, nunca o PR inteiro
- **Reverter SÓ `checkoutProConfig.acceptedCharges`** (volta a crédito + Pix) e os textos (aviso, detalhe e revisão da etapa de
  pagamento, rótulo do painel). Saldo e débito voltam a ser retidos em cobranças NOVAS.
- **Manter** `account_money` no `schema.prisma`, a migration, os rótulos e a trava do `held_method`.
- **Nunca** reverter o PR inteiro (`git revert`) depois do deploy, porque ele leva junto o enum do `schema.prisma`.
- Cobranças já ligadas continuam ligadas: a volta não desfaz pagamento nem estoque.

## 6.1 Notas de operação
- **Trava do `held_method` no painel:** a cobrança retida antes do CP-07 e que a regra nova ligaria fica com o detalhe
  `held_sticky_method:<tipo>:<meio>`. A auditoria registra `checkout_charge.held_sticky` na primeira vez. O texto do painel diz
  "retida antes de o meio entrar nessa lista": é o caso do pedido nº 2 (saldo de R$ 11,94), e quem resolve é o estorno no
  painel do MP.
- **Pagamento combinado do MP (saldo + cartão):** o Checkout Pro pode dividir o valor em duas cobranças, e cada uma vem com
  `transaction_amount` parcial. As duas caem em `held_amount` (K7, lado seguro, sem efeito). Duas retidas no mesmo pedido não
  são bug (revisão do #149, B-4).

## 7. Testes (escritos antes da correção)
`tests/db/checkout-pro-charges.test.ts`:
- saldo aprovado → ligado, `method=account_money`, pedido pago, uma baixa de estoque; replay sem efeito;
- débito aprovado → ligado, `method=debit_card`, pedido pago;
- pré-pago e Linha de Crédito → `held_method`;
- `held_method` antigo de saldo (gravado como retido) não vira pago numa nova consulta (webhook ou descoberta).

Outros testes:
- `tests/db/r89-no-second-charge.test.ts`: os casos de cobrança retida passam a usar pré-pago.
- `payment-model.test.ts`: o aviso novo.
