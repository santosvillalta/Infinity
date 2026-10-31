# R-83 a R-86 — bloqueios de produção

> [Índice da documentação](../README.md) › **Lançamento**

> Achados da revisão do sistema inteiro (`main` `a401ea6`, 10/10/2026), ordem 4 da fila autorizada pelo dono (mesmo critério
> de merge). Branch `claude/production-blockers`. Escrito ANTES da implementação (regra do `CLAUDE.md`). Depende do PR #30
> (R-52: `src/lib/runtime-env.ts` e o gancho `src/instrumentation.ts`, que delega a `src/instrumentation-node.ts` — #172).

## Problemas
- **R-83 (HIGH):** a prontidão (`pnpm ops:readiness`, o "portão de go-live") pode responder PRONTO sem fiscal (R-39),
  backup com restore provado (R-04) e alertas (R-23) — não há checagem para eles.
- **R-84 (MEDIUM):** a identidade do runtime não é conferida. Com `APP_ENV=staging-demo` ou `NODE_ENV=development` num servidor
  de produção, a prontidão sai PRONTO (com avisos) e as guardas de produção ficam desligadas. O Checkout Pro aceita
  `MP_EXPECTED_ENVIRONMENT=homologation` em runtime de produção (só a prontidão bloqueia): com token real, venda real sem
  K1/K6 provados. Os scripts de demonstração/E2E que mexem em preço e estoque e criam equipe com senhas públicas só olham
  `NODE_ENV`.
- **R-85 (MEDIUM):** o app sobe em produção com segredo público ou fraco (`AUTH_SECRET` de exemplo, `APP_ENCRYPTION_KEY="x"`)
  → sessões e permissões assinadas forjáveis. A prontidão bloqueia, mas o app sobe.
- **R-86 (MEDIUM):** religar a cobrança direta (`PAYMENT_DIRECT_CHARGE_ENABLED=true`) é só AVISO na prontidão.

## Correção
### Regras puras, numa fonte só (`src/lib/runtime-env.ts`, sem dependências)
- `clientIpPolicyValid(env)` (a regra que o R-52 já usa na subida) e `productionSecretsError(env)`: `AUTH_SECRET` com pelo
  menos 32 caracteres, fora da lista de valores públicos conhecidos (os de exemplo do repositório) e não trivial (menos de 10
  caracteres diferentes); `APP_ENCRYPTION_KEY` em base64 com pelo menos 32 bytes, também não trivial. A prontidão passa a usar estas funções e `isProductionRuntime` em vez de cópias próprias
  (achado 4 da revisão do #30).

### R-85 — segredos na subida
O gancho do R-52 (`src/instrumentation.ts` → `registerNode()` em `src/instrumentation-node.ts`) também recusa subir em produção com segredo fraco ou conhecido, com mensagem que
diz qual variável trocar e como gerar (`openssl rand -base64 32`), sem escrever o valor. ~~`.env.example` passa a trazer
`AUTH_SECRET=""`~~ — **mudou na implementação:** o `.env.example` mantém o valor de exemplo, marcado como público e só para
desenvolvimento. O login (Auth.js) exige um segredo até em desenvolvimento (`MissingSecret`), então esvaziar o exemplo quebraria
o login de quem roda a loja localmente sem ganho de segurança: em produção o servidor já recusa esse valor (contém
`change-me`), com ou sem sufixo.

### R-84 — identidade do runtime e homologação
- **Prontidão:** checagem `RUNTIME` — PRONTO só com `NODE_ENV=production` e `APP_ENV` vazio ou `production`; qualquer outro
  valor é BLOQUEADO, com o motivo (ex.: `APP_ENV=staging-demo` desliga as guardas de produção).
- **Servidor de homologação declara quem é:** `APP_ENV=homologation`. Continua sendo produção para todas as guardas
  (`isProductionRuntime` não o isenta) e a prontidão o mostra BLOQUEADO para go-live (`RUNTIME` e `CHECKOUT_PRO`), como deve.
  `HOMOLOGACAO_R06.md` §2.2 passa a pedir esse valor.
- **Checkout Pro:** `productionBlockers` ganha o bloqueio `homologation_outside_homologation_server` — com
  `MP_EXPECTED_ENVIRONMENT=homologation`, em runtime de produção, sem `APP_ENV=homologation`, **não abre sessão nova nem
  oferece o pagamento**. A observação de sessões e cobranças que já existem não muda (não passa por `productionBlockers`):
  nada que já foi cobrado deixa de ser conferido. Demonstração local (`staging-demo`) e testes não mudam.
  **Exceção (decisão do dono, a autorizar por escrito):** a compra-teste real da Trilha B no servidor de PRODUÇÃO ainda fechado
  (fase 0). O `infinity-pagamento homologacao` declara `APP_ENV=homologation` lá só com a senha de porta ativa e deixa um
  ALERTA, e o `desligar` volta `APP_ENV` a vazio (`GUIA_MERCADO_PAGO_PRODUCAO.md` §12.4; condição da fase 3 em
  `IMPLANTACAO_SERVIDOR.md` §10).
- **Scripts:** `assertNotProduction` (usada pelos 20 scripts de `scripts/dev` e `scripts/e2e` que gravam dados de
  demonstração) passa a exigir também um banco cujo nome termine em `_test`, além de runtime fora de produção. O E2E e a
  demonstração já usam bancos assim (`infinity_store_test`, `infinity_demo_test`); quem roda os scripts de desenvolvimento
  contra o banco `infinity_store` do `.env.example` precisa de um banco `*_test`. **Na implementação:** os dois adapters de
  TESTE que usavam a mesma guarda (`OutboxEmailSender`, `FixtureAddressProvider`) ficam só com a regra de runtime
  (`assertNotProductionRuntime`): exigir `_test` neles quebraria o desenvolvimento local (o banco do `.env.example` é
  `infinity_store`), e eles não gravam dados de demonstração.

### R-83 — gates que faltavam na prontidão
- `FISCAL` (R-39): ~~sempre BLOQUEADO até o Stage 27 existir~~ — desde 15/10/2026 (decisão do dono, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae): PRONTO só com a declaração da
  nota emitida à mão, `FISCAL_MANUAL_INVOICE_DECLARED_AT=AAAA-MM-DD` e `FISCAL_MANUAL_INVOICE_DECLARED_BY` (responsável); sem ela,
  BLOQUEADO. Ver `docs/07-lancamento/NF_EMITIDA_A_MAO.md`.
- `BACKUP_RESTORE` (R-04): PRONTO só com `BACKUP_RESTORE_PROVEN_AT=AAAA-MM-DD` — data de um restore provado do banco E dos
  arquivos, com backup criptografado e cópia externa. Sem a data, BLOQUEADO.
- `ALERTS` (R-23): PRONTO só com `ALERTS_CONFIGURED_AT=AAAA-MM-DD` — alertas de 5xx, checkout, webhook, `refund.*`,
  `email.failed`, jobs e monitor externo do `/api/health`. Sem a data, BLOQUEADO.
- Mesmo modelo do `MP_HOMOLOGATED_AT`: a data é uma declaração de quem fez a prova, registrada no ambiente; data inválida ou
  no futuro é BLOQUEADO.

### R-86 — cobrança direta
`PAYMENT_PATH` com `PAYMENT_DIRECT_CHARGE_ENABLED=true` passa a ser BLOQUEADO em runtime de produção (continua AVISO fora dele).

### Junto
O texto do `PAYMENT_HOMOLOGATION` deixa de citar boleto (excluído do Checkout Pro).

## O que NÃO muda
Comportamento da loja e do painel em desenvolvimento, testes, E2E e demonstração; cálculo de valores; pedidos, estoque e
cobranças existentes; a observação de sessões do Checkout Pro; o worker; migrations (nenhuma).

## Análise de impacto
- **Produção real:** ainda não existe. Quem publicar precisa de `NODE_ENV=production`, `APP_ENV` vazio, segredos fortes e, para
  a prontidão chegar a PRONTO, das três declarações por data e da emissão fiscal — o que já era pré-condição documentada.
  *(Regra até 15/10/2026; hoje o `FISCAL` vale com a declaração da nota emitida à mão, registrada pelo `pnpm ops:fiscal-declare` —
  [`NF_EMITIDA_A_MAO.md`](NF_EMITIDA_A_MAO.md).)*
- **Homologação real:** precisa declarar `APP_ENV=homologation` (antes, `APP_ENV` vazio). Sem isso, o Checkout Pro não abre
  sessão (mensagem clara no painel e na prontidão). Ainda não houve homologação.
- **Dinheiro:** o único efeito é RECUSAR abrir sessão nova numa configuração errada — lado seguro. Nenhuma cobrança, estorno ou
  estado de pedido é alterado; sessões existentes continuam observadas.
- **Cenários de falha da regra do dono:** resposta perdida, duplicidade, clique duplo, concorrência, atraso e provedor fora não
  mudam (a recusa vem antes de qualquer gravação ou chamada externa, como as outras de `productionBlockers`). Acesso de outra
  pessoa: segredo fraco é exatamente o que permitiria forjar sessão ou permissão — agora o servidor não sobe.
- **Testes existentes:** os que esperam a prontidão PRONTO passam a esperar só os novos bloqueios (ex.: `FISCAL`), porque
  PRONTO fica impossível sem as declarações (desde 15/10/2026 o `FISCAL` aceita a da nota emitida à mão) — é o objetivo do R-83.

## Rollback
- **Operacional:** configurar o que a mensagem pede (segredo forte, `APP_ENV` correto, banco `_test` para scripts). Não há
  variável de contorno.
- **Código:** reverter o PR. Sem migration, schema nem dado.

## Testes (antes da correção)
`tests/db/production-blockers.test.ts`, que falha no código atual:
- prontidão com ambiente de produção completo → `FISCAL`, `BACKUP_RESTORE` e `ALERTS` BLOQUEADOS; com as datas válidas, só
  `FISCAL`; data inválida ou no futuro → BLOQUEADO *(teste deste PR, até 15/10/2026; o `FISCAL` com a declaração registrada está
  em `tests/db/fiscal-declaration.test.ts`)*;
- `RUNTIME`: `staging-demo`, `development`, `e2e`, `homologation` → BLOQUEADO; produção com `APP_ENV` vazio ou `production`
  → PRONTO;
- `PAYMENT_PATH` com cobrança direta em runtime de produção → BLOQUEADO;
- `productionBlockers`/`checkoutProOffered`/`openCheckoutSession` com `homologation` em produção sem `APP_ENV=homologation`
  → recusado antes de qualquer gravação ou chamada ao gateway (gateway falso sem chamadas, nenhuma sessão criada); com
  `APP_ENV=homologation`, ou fora de produção, abre como hoje;
- `assertNotProduction` com banco sem `_test` → recusa sem tocar no banco;
- segredos: `productionSecretsError` e o `register()` recusam `AUTH_SECRET` curto ou de exemplo e chave com menos de 32 bytes,
  sem escrever o valor; fora de produção, nada muda.
Mais a prova real de subida (como no R-52) e as suítes de prontidão, Checkout Pro e scripts.

## Resultado (implementação, 10/10/2026)
| Verificação | Resultado |
|---|---|
| `production-blockers.test.ts` contra a `main` `df99680` (com o #30) | **9 de 10 falham** (`docs/evidence/r83-r86/before.log`) |
| idem, depois | **10/10** (`after.log`) |
| `ops`, `r52-production-ip-policy`, `payment-direct-off`, `checkout-pro-charges`, `checkout-pro-homolog-fixes`, `admin-ops`, `stage26c3-refunds`, `db-timezone`, `r37-payment-creation`, `r37-stock-settlement`, `config/env` | 208/211 numa rodada única no Windows: as 2 falhas conhecidas e alheias do `ops.test.ts` no Windows (regex `\n` × CRLF; `export.sh` sem zip) e 1 estouro de 5 s por lentidão da máquina no `checkout-pro-charges`, que passa sozinho (39/39). O CI Linux é a referência |
| typecheck / eslint | limpos (eslint: 1 aviso antigo em `admin-redirect.ts`, fora do PR) |
| **Prova real de subida** (`next build` + `next start`, `NODE_ENV=production`) — `docs/evidence/r83-r86/boot-proof.log` | `AUTH_SECRET` do `.env.example`, o mesmo com sufixo, `APP_ENCRYPTION_KEY="x"` ou de 16 bytes → encerra com código 1 em ~2 s, mensagem `[R-85]` com a variável e sem o valor, `/api/health` nunca responde; sem política de IP e segredo fraco → as duas mensagens (R-52 e R-85); segredos fortes → sobe (200); `APP_ENV=staging-demo` com o segredo de exemplo → sobe (200). O modo standalone não foi gerado no Windows (raiz do build inferida pelo lockfile do repositório pai); o mesmo gancho já foi provado em standalone no R-52 (Linux) |

**Mudanças em relação ao plano acima** (todas no lado seguro):
- o `.env.example` mantém o `AUTH_SECRET` de exemplo (ver R-85 acima);
- os adapters de teste usam `assertNotProductionRuntime` (ver R-84 acima);
- o teste confere o motivo da recusa do Checkout Pro no campo `reason` do erro
  (`production_blocked:homologation_outside_homologation_server`), não na mensagem: a mensagem é a que o cliente vê e não
  deve expor código interno;
- `HOMOLOGACAO_R06.md` §2.2: além do `APP_ENV=homologation`, o `EMAIL_TRANSPORT=outbox` sai das opções (é recusado em runtime
  de produção, e o servidor de homologação é produção para as guardas) e a prontidão esperada lista os BLOQUEADOS corretos.

## Revisão independente (10/10/2026, modelo Opus 5.5, SHA `5a9f350`)
Veredito: **APROVADO COM RISCO RESIDUAL DOCUMENTADO** — nenhum BLOQUEANTE nem ALTA (comentário no PR #33). Destino de cada achado:

| # | Sev. | Achado | Destino |
|---|---|---|---|
| 1 | MÉDIA | `HOMOLOGACAO_R06.md` §11.2 dizia `CHECKOUT_PRO` WARNING "nunca BLOCKED" | **corrigido**: BLOCKED é o correto no servidor de homologação; proibido `staging-demo`/`e2e`/`test`/`development` ali (§2.2 e §11.2) |
| 2 | BAIXA | `CHECKOUT_PRO.md` §5 sem a regra nova | **corrigido** |
| 3 | BAIXA | R-86 bloqueia só a prontidão; o texto podia ser lido como trava no app | **texto corrigido** (CURRENT_STATE, LAUNCH_READINESS) e **resíduo registrado** no R-86 |
| 4 | BAIXA | regra olhava o valor bruto; o app usa o aparado em `config/env.ts` (o Auth.js lê o cru, que nunca é mais fraco que o aparado) (chave com `\n` no fim era recusada) | **corrigido**: as duas regras aparam o valor; teste novo (`review-fixes.log`: antes falha, depois 11/11) |
| 5 | BAIXA | valores triviais e segredos fixos dos testes não eram recusados | **corrigido em parte**: valor trivial (menos de 10 caracteres diferentes) é recusado; os segredos dos testes viram **resíduo** no R-85; as chaves fixas dos testes passaram a ser aleatórias |
| 6 | BAIXA | resíduo do R-84 impreciso (o `server.js` força `NODE_ENV=production`) | **resíduo corrigido** no R-84 e no CURRENT_STATE |
| 7 | BAIXA | `CHECKOUT_PRO` mostra o mesmo texto quando abre e quando recusa | **PR dos baixos (fila, item 7)**: muda texto da tela Status (aprovação do dono) |
| 8 | BAIXA | falta teste de webhook/reconcile/jobs com a trava ativa e de pedido com sessão `open`/`unknown` | **PR dos baixos (item 7)** |
| 9 | BAIXA (anterior ao PR) | `MP_HOMOLOGATED_AT` aceita data futura e dia inexistente | **PR dos baixos (item 7)** (os testes usam `2026-10-15` como data válida; mudar exige ajustá-los) |
