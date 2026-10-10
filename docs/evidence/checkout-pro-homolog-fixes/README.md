# Evidência — correções dos achados da homologação local (PR #9)

Achados: `docs/HOMOLOGACAO_LOCAL_RESULTADOS.md` §6. SHA revisado: `0aa479d`.

## Falha antes da correção (testes de banco e unidade)

`before-0aa479d/`: `repro.sh` (mesmo método de `../checkout-pro-review1/`). Cria worktree descartável de `0aa479d`, banco
`_test` próprio com as migrations daquele SHA, copia os testes ATUAIS e os helpers e roda. Sem shim (`shim.diff` vazio).

```
REPO=<clone> SP=<pasta temporária> bash docs/evidence/checkout-pro-homolog-fixes/repro.sh 0aa479d before-0aa479d - \
  tests/db/helpers/fake-mp.ts tests/db/helpers/fake-mp-refunds.ts tests/db/checkout-pro-homolog-fixes.test.ts \
  tests/db/db-timezone.test.ts tests/db/checkout-pro-actions.test.ts \
  src/integrations/payments/mercadopago/__tests__/mp-checkout-pro.test.ts \
  src/components/store/checkout/__tests__/payment-model.test.ts
```

Resultado em `0aa479d`: **14 testes falham e 39 passam (53)**. Além disso, o arquivo `payment-model.test.ts` não carrega,
porque o módulo do A-2 não existe naquele SHA. Por achado:

| Achado | Falha no SHA revisado |
|---|---|
| A-1 | o redirecionamento vai para o host da requisição (`https://localhost:3000/...`), não para o site configurado |
| A-3 | o corpo da preferência exclui só `ticket` |
| A-5 | `closeUnknownRefund` não existe (não havia saída para `unknown`) |
| A-6 | com o banco em America/Sao_Paulo a sessão da aplicação fica em `America/Sao_Paulo`; o readiness não tem `DATABASE_TIMEZONE` |
| A-7 | `APP_USR-` com homologação declarada aparece como READY |
| A-8 | webhook de id que o gateway não conhece lança exceção (vira 500) |

Os mesmos testes passam no código corrigido (veja o resumo do PR).

## A-2 (visual) — E2E da suíte `checkout-pro`

`e2e-a2-before.log`: commit `cc0bee1` (já com A-8 a A-3, sem o A-2) mais o spec atual. Os 2 testes do A-2 falham: a etapa
"Pagamento" não mostra o Mercado Pago. No E2E o gateway da cobrança direta não está pronto, então a tela antiga dizia
"pagamento online ainda não está ativo". Com o gateway pronto (caso da homologação) ela oferecia Pix e Boleto, o que o teste
unitário `payment-model.test.ts` cobre.
`e2e-a2-after.log`: a suíte inteira passa (6/6). As capturas de tela não são versionadas (padrão do E2E).

## A-8 — limite de consultas: só 404 contam, pagamento conhecido nunca é limitado

`a8-limit-mutations.log`: os testes do A-8 contra três mutações do serviço e contra a correção atual.

| Mutação | Testes que falham |
|---|---|
| M1: o limite conta todas as notificações do id, não só as que deram 404 | 3 (entre eles "consultas bem-sucedidas nunca contam") |
| M2: conta tudo e sem isenção de recurso conhecido | 5 (inclusive "pagamento real com 8 notificações processado em todas") |
| M3: só 404, mas sem isenção (versão `8225d37`) | 1 ("pagamento que deu 404 cinco vezes e depois ficou conhecido") |
| Correção atual | nenhum (9 de 9 passam) |

## A-10 — estorno do Checkout Pro só no painel do Mercado Pago

`before-a10-93ba8a2/`: `tests/db/checkout-pro-a10.test.ts` no commit anterior ao A-10 (`93ba8a2`), com `shim-a10.py`. O shim só
torna opcional a função de teste que fixa o canal de estorno (`shim.diff`). Resultado: **6 testes falham e 3 passam (9)**.

- **Falham:** o padrão do painel não existe; o servidor aceitou o estorno pelo pedido e pelo cancelamento; a lista de estornos
  feitos no Mercado Pago não existe (`listObservedProviderRefunds is not a function`).
- **Passam:** comportamento que já existia e que o teste documenta. A solicitação de cancelamento não se conclui sozinha depois
  do estorno externo (regra do R-38), o `unknown` antigo segue reservado, e o caminho de estorno pela Infinity existe quando a
  reversão está ligada.

## Revisão independente de `a89c0e1`

`review-a89c0e1/`. Mercado Pago SIMULADO; nada aqui comprova contrato real.

- `before-sha.txt` / `before-vitest.log`: os testes NOVOS rodados contra o código de `a89c0e1` (sem nenhuma mudança em `src/`).
  - **A-8 (defeito real):** falha — o 404 de pagamento CONHECIDO respondia 200 (`promise resolved … instead of rejecting`).
  - **A-10 corrida no modo manual e trava de produção:** falham porque o ponto de teste/trava não existiam.
  - **A-5 (a), (b), (c):** passam — o código já estava correto; faltava cobertura. A prova é por mutação (abaixo).
- `after-vitest.log`: `checkout-pro-homolog-fixes` + `checkout-pro-a10` com as correções: 30 de 30 passam.
- `mutations.log`: cada guarda removida do código corrigido e os testes rodados de novo. As 7 mutações são detectadas:

| Mutação | Teste que falha |
|---|---|
| A-5 (a): sem recusa de `unknown` com id do gateway | (a) — o encerramento libera R$ 7,00 que saíram (`releasedCents: 700`) |
| A-5 (b): sem revalidação do id externo | (b) — encerra com o id externo trocado |
| A-5 (c): sem gravar a evidência `close_unknown` | (c) — o estorno do painel visto só na consulta não vira observação |
| A-10: sem a barreira sob trava | corrida no modo manual |
| A-10: sem a pré-checagem | "recusados ANTES de qualquer consulta" (`listRefunds` passa a ser chamado) |
| A-8: 404 de recurso conhecido volta a 200 | "404 de pagamento CONHECIDO continua 500" |
| sem a trava de produção do canal de estorno | "em NODE_ENV=production lança erro" |
