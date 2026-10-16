# Lembrete de pagamento por e-mail

Decisão do dono (12/10/2026, opção "A"): **um único** e-mail, simpático, cerca de 10 minutos **antes** de a reserva do pedido
vencer, para o pedido em "aguardando pagamento". Toca pedido e pagamento → rito completo: este documento (impacto, falhas e
rollback) vem **antes** do código; teste antes; revisão independente (pedida pela coordenação). Risco residual: **R-119** (renumerado de R-117 — o R-117 é do PR #59).

## 1. O que o cliente recebe

- **Quando:** a reserva dura `checkoutConfig.reservationTtlMinutes` (hoje **30 min**, `config/checkout.ts`), sem extensão
  automática. O lembrete sai quando faltam **entre 10 e 5 minutos** para o fim da reserva — na prática, uns 20 minutos depois
  do pedido (o job roda a cada minuto). O horário é o mesmo da página do pedido ("Itens separados até …"): o fim da reserva
  ATIVA mais próxima do pedido.
- **Texto (proposta para o "sim" do dono, pela captura):**
  - Assunto: `Pedido N: falta só o pagamento`
  - Corpo:
    > Olá, Maria! *(sem nome na compra: "Olá!")*
    >
    > Seus itens estão separados até **14:35** (horário de Brasília). Falta só concluir o pagamento.
    >
    > *(com conta)* Para pagar, abra o pedido na sua conta: `<site>/minha-conta/pedidos/N`
    > *(sem conta)* Para pagar, abra o link abaixo e informe o e-mail da compra; enviaremos um código para ele.
    > `<site>/meus-pedidos?numero=N`
    >
    > Se você já pagou, não pague de novo: a confirmação pode levar alguns minutos e aparece na página do pedido.
    >
    > Este é o único lembrete deste pedido.
- **Sem valores:** nenhum total, item ou meio de pagamento — só o número do pedido e o horário.
- **Link certo para cada caso** — mesma regra dos outros e-mails (R-87, `followLine` do `notifications.service`): pedido
  DA conta (feito com ela e e-mail comprovado) → página do pedido na conta (que mostra "Pagamento pendente" e "Ver e pagar");
  senão → "Meus pedidos" com o número já preenchido (código por e-mail → página do pedido, onde estão o pagamento e o aviso
  "se você já pagou, não pague de novo / Verificar agora"). O link sozinho não dá acesso: pede a conta ou o código.

## 2. Quando NÃO sai

Decidido **sob a trava do pedido** (`SELECT … FOR UPDATE` em `orders`, a mesma trava sob a qual a cobrança nova nasce — R-37),
na hora do envio; qualquer dúvida = não envia:

| Situação | Por quê |
|---|---|
| Pedido pago, cancelado, estornado ou além | só "aguardando pagamento" |
| Nenhuma reserva ATIVA (venceu, foi liberada ou consumida) | "itens separados até" seria falso |
| Faltam mais de 10 min ou menos de 5 min (ou já venceu) | fora da janela; worker atrasado não manda lembrete com o prazo no fim |
| Pedido com menos de 10 min | proteção se a reserva for encurtada na configuração: o lembrete nunca encosta no "Pedido recebido" |
| **Cobrança em andamento** — `chargeInProgress` (R-89/#49): tentativa viva (em criação/desconhecida, Pix gerado, cartão em análise, aprovada) ou cobrança RETIDA pela conferência | a página nunca convida a pagar de novo; o lembrete também não |
| **Checkout Pro sem link a oferecer** — sessão mais recente (não `failed`) em `creating`, `unknown`, `env_mismatch`, `term_elapsed`, ou `open` sem link entregável | resultado desconhecido ou nada a oferecer: a página mostra "verificando"/sem link |
| Nenhum meio de pagamento ligado (Checkout Pro desligado/bloqueado e cobrança direta desligada) e sem sessão aberta com link | convidaria a pagar sem ter como |
| Já houve lembrete para o pedido (marca `payment_reminder.claimed` na auditoria) | **um único** e-mail por pedido, mesmo se a reserva for realocada com prazo novo |
| Sem e-mail na compra ou conta excluída | — |
| Chave `PAYMENT_REMINDER_EMAIL=off` | rollback sem deploy (§6) |

## 3. Como funciona

- **Job novo `payment-reminders`** no worker que já existe (`src/jobs/runner.ts`, a cada 60 s, trava `22_011`); sem serviço
  externo novo.
- **Busca (só leitura):** pedidos `awaiting_payment` cuja reserva ativa mais próxima vence na janela, sem a marca na
  auditoria; lote de 100 (usa o índice `stock_reservations_status_expires_at_idx`).
- **Por pedido, transação curta:** `FOR UPDATE` do pedido → revalida tudo da §2 (decisão numa função pura, testada sem banco)
  → grava `payment_reminder.claimed` na auditoria → commit. **Depois** do commit, envia e grava `email.sent.payment_reminder`
  ou `email.failed` (`kind: payment_reminder`, sem destinatário na falha).
- **No máximo uma vez:** a marca vem ANTES do envio. Falha do provedor ou queda entre a marca e o envio = nenhum lembrete
  (fica `email.failed` ou só a marca na auditoria); nunca dois. Lembrete é cortesia: o lado seguro é não repetir.
- **Só lê e grava auditoria:** nada muda em pedido, pagamento, estoque, reserva ou sessão do Checkout Pro.

## 4. Impacto

- **Código:** `config/checkout.ts` (janela), `config/env.ts` + `.env.example` (chave), `src/modules/payments/payment-reminder.service.ts`
  (decisão + marca), `src/modules/notifications/notifications.service.ts` (e-mail; a regra do link da conta passa a ser uma
  função única usada pelo `followLine` e pelo lembrete), `src/jobs/payment-reminders.ts` + `runner.ts` (job).
- **Sem migration, sem tela nova** (só o e-mail novo — captura para o "sim" do dono). O painel do pedido mostra as ações novas
  no histórico bruto (`payment_reminder.claimed`, `email.sent.payment_reminder`), como os outros e-mails.
- **Carga:** uma consulta indexada por minuto; até 100 transações curtas por rodada (na prática, poucas).
- **Ambientes:** em desenvolvimento/prévia vai para a caixa de saída local; sem Resend em produção, o adapter de console
  (como os outros e-mails).

## 5. Cenários de falha

| Cenário | Resultado |
|---|---|
| Provedor de e-mail fora / resposta perdida | marca já gravada → não reenvia; `email.failed` na auditoria |
| Queda entre a marca e o envio | não envia (no máximo uma vez) |
| Duas cópias do worker / rodada manual fora da trava | trava `22_011`; e, mesmo sem ela, a segunda vê a marca sob o `FOR UPDATE` do pedido → um e-mail só |
| Cliente paga enquanto o job decide | cobrança criada antes da trava → vista, não sai; criada logo depois do commit da marca → o e-mail pode chegar depois do pagamento (**R-119**): o texto diz "se você já pagou, não pague de novo" e a página mostra o pagamento em andamento sem link (R-89) |
| Pix pago no Mercado Pago e ainda não descoberto | mesmo caso acima (R-119); a descoberta do Checkout Pro continua igual |
| Resultado desconhecido (sessão `unknown`, tentativa `requesting`/`unknown`, retida) | não sai |
| Worker parado e volta tarde | passou da janela → não sai; nunca depois de vencida |
| Reserva realocada (pagamento recomeçado depois de vencer) | não há segundo lembrete (marca por pedido) |
| Acesso de outra pessoa | o e-mail vai só para o e-mail da compra; o link não abre o pedido sem conta ou código |
| Relógio | tempos pelo relógio da aplicação (como os outros jobs); horário formatado em `America/Sao_Paulo` |
| Legado | pedidos antigos sem reserva ativa não são candidatos; no deploy, quem já estiver na janela recebe (é o desejado) |

## 6. Rollback

- **Sem deploy:** `PAYMENT_REMINDER_EMAIL=off` e reiniciar o worker — o job roda e não envia nada. Valor desconhecido = ligado
  (a chave só existe para desligar); `off`, `false` e `0` desligam.
- **Com deploy:** reverter o PR. Não há migration; as linhas de auditoria ficam inertes (ninguém mais as lê).
- **Incidente** (lembrete indevido): desligar a chave; a lista de quem recebeu está na auditoria (`email.sent.payment_reminder`).

## 7. Testes (escritos antes do código)

- **Puros** (`src/modules/payments/__tests__/payment-reminder.test.ts`): cada linha da §2 na função de decisão; limites da
  janela (10 min, 5 min, vencida); horário de Brasília (UTC → −03:00, virada de dia); link com conta × sem conta; corpo sem
  valores ("R$"), com "se você já pagou, não pague de novo"; chave `on`/`off`.
- **Banco** (`tests/db/payment-reminder.test.ts`): envia UMA vez dentro da janela (com conta e sem conta, horário certo);
  segunda rodada não reenvia; fora da janela (cedo, tarde, vencida) não envia; Pix gerado, tentativa desconhecida e cobrança
  retida → não envia; sessão `unknown`/`term_elapsed` → não envia, `open` com link → envia; pago e cancelado → não envia;
  sem meio de pagamento → não envia; provedor de e-mail fora → `email.failed` e não tenta de novo; duas rodadas simultâneas →
  um e-mail; reserva realocada depois do lembrete → nenhum segundo; chave `off` → nada.
- `tests/db/ops.test.ts`: o job entra na lista do worker.
- Captura do e-mail (computador e celular, pela caixa de saída de teste): pasta da coordenação `capturas/lembrete-pagamento/`.

## 8. Implementação e evidência

- Ordem: este documento (`92efc50`) → testes (`ce988b3`) → **antes** → código → **depois**. Evidência em
  [`docs/evidence/lembrete-pagamento/`](../evidence/lembrete-pagamento/README.md).
- Achado durante os testes (sem mudar a regra): o ambiente de teste liga a cobrança direta; o caso "sem meio de pagamento"
  precisa desligar as duas formas — o código acertou ao enviar com a cobrança direta pronta.
- Contraprovas no teste de banco: Pix pendente que vira recusado, cobrança retida recusada no Mercado Pago e meio de
  pagamento religado → o lembrete sai; prova de que cada "não envia" acontece pelo motivo certo.
- **CI de `dd9ed6c` (run 38206193212): `payment-reminder.test.ts` caiu por "Hook timed out in 60000ms"** (todos os testes do
  arquivo passaram). Causa, anterior a este PR: a trava do worker (`src/jobs/runner.ts`, `/runner/.test(process.argv[1])`) via
  "runner" no CAMINHO do vitest — o runner do CI fica em `/actions-runner/...` — e o worker inteiro subia dentro de qualquer
  teste que importasse `runner.ts` (este arquivo importa para conferir o job), rodando jobs no banco de teste ao mesmo tempo e
  segurando a limpeza do `afterAll`. Correção: `src/jobs/entrypoint.ts` — só o NOME EXATO do arquivo inicia o worker (e o job
  avulso `payment-reminders.ts`); `pnpm jobs:run` (`tsx src/jobs/runner.ts`) continua igual. Teste antes/depois em
  `src/jobs/__tests__/runner-ci-import.test.ts` (importar com o caminho do CI não sobe o worker) e `runner-entrypoint.test.ts`.
