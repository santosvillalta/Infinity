# HANDOFF — sessão "Arquiteto" (Claude Code na nuvem)

> Branch **só** deste arquivo: `claude/arquiteto-handoff` (sem PR, sem merge). Atualizado ao fim de cada etapa e antes de
> qualquer tarefa longa. Se os créditos da nuvem acabarem, uma sessão LOCAL continua daqui: leia tudo, confira o estado real no
> GitHub (os SHAs abaixo) e siga "3. Próximos passos". Pasta `handoff/` = scripts que antes só existiam na sessão.
>
> **Última atualização:** 2026-10-10 07:40 UTC · sessão `session_018gjEGMbhqP9n24W1geZz1L`

## 0. SESSÃO LOCAL ASSUMIU (2026-10-10 09:55 UTC)

A sessão na nuvem ficou **2 h sem nenhuma atividade no GitHub** (última: 07:46 UTC). A sessão LOCAL "Arquiteto chat
continuidade" (computador do dono) assumiu a fila a pedido do dono. **Se a sessão da nuvem voltar: não faça push nas
branches abaixo sem antes ler a seção 0 atualizada** — duas sessões escrevendo na mesma branch se atropelam.

- **Sem merge na `main` nesta retomada.** O dono foi dormir sem responder ao pedido de merge da sessão local; tudo fica
  "pronto para merge" e a decisão é dele de manhã (a trava do §1 continua sendo a regra quando ele autorizar).
- Estado conferido às 09:50 UTC: `main` = `afb71df` (#20, #21, #22, #11 integrados). #9 = `2085604`, CI verde, `main`
  incorporada. #13 = `48c378f` (teto de TENTATIVAS commitado), CI verde.
- O que a sessão local está fazendo: ver "Retomada local" no fim deste arquivo (atualizado a cada etapa).

## 1. Tarefa em andamento

**Missão da noite (autorizada pelo dono, 10/10, ~05:15 UTC):**
- fechar os pacotes de segurança;
- integrar o **Checkout Pro como ÚNICA forma de pagamento**;
- revisar tudo para trás;
- organizar, categorizar e padronizar a documentação;
- deixar a loja pronta para o dono rodar e testar no computador dele (Docker, `localhost`);
- tudo funcionando até a "etapa 2" do roteiro.

**Trava do merge (fonte única: `docs/START_HERE.md` §10, no PR #20; registrada também no comentário
https://github.com/santosvillalta/Infinity/pull/20#issuecomment-6095078800):** merge sem nova consulta dos PRs da fila
aprovada, **na ordem**, com CI verde no último commit, revisão independente com veredito APROVADO ou APROVADO COM
RESSALVAS e **nenhum achado BLOQUEANTE ou ALTA aberto** (na escala da skill `infinity-reviewer`: crítica = BLOQUEANTE;
CORREÇÃO OBRIGATÓRIA impede; BLOCKER DE PRODUÇÃO só com o bloqueio aplicado e registrado), e aprovação visual do dono
registrada no PR quando houver mudança visual. Fora disso, merge é decisão do dono.

**Agora (07:40 UTC):** `main` = `103fa65`. Revisões das últimas rodadas (relatórios só nesta sessão — uma sessão local
NÃO os recebe; refaça a revisão se precisar):

| PR | Head | Revisão | CI | Próximo |
|---|---|---|---|---|
| [#20](https://github.com/santosvillalta/Infinity/pull/20) docs + regras | `039e76a` | **APROVADO** (3ª conferência, sem ressalva aberta) | rodando (run 38034175338) | merge assim que o CI ficar verde |
| [#21](https://github.com/santosvillalta/Infinity/pull/21) R-71 | `dc0286f` (= #21 + #20 `039e76a`) | APROVADO COM RESSALVAS (5 baixos → PR de acompanhamento, §3 5c) | rodando | depois do #20: base → `main`, CI, merge |
| [#9](https://github.com/santosvillalta/Infinity/pull/9) Checkout Pro | `eab562e` | **APROVADO** (3ª conferência; só baixos) | rodando (run 38033851298). O CI do `30dbafb` falhou no Vitest (teste desconhecido: o log não baixa daqui) → suíte completa rodando localmente no `eab562e` | depois do #21: `git merge origin/main` + ajuste do teste do adapter (baixo), CI, conferência curta do revisor, merge |
| #10 → #12 → #13 orçamento | `99e58a4` → `e3800f5` → `f2d9caa` | re-revisão de `f2d9caa`: APROVADO COM RESSALVAS (1 MÉDIA: custo de validação sem teto) | `f2d9caa` verde | MÉDIA sendo corrigida no worktree `wt-quote` (balde de TENTATIVAS, ver §2); depois do #9: integrar |

Baixos novos da revisão do #9 (registrar no PR de docs, §3 7): pedido **sob encomenda** (`allowBackorder`) perde o
caminho de pagamento quando a reserva vence (`allocateOrderStock(reserve)` ignora `allow_backorder`; preexistente, também
em `payOrder`); calibrar `minTermSeconds` (5 min) com o tempo real de pagamento medido na homologação (talvez 10 min).

## 2. Feito e validado

**Desde 07:05 UTC:**
- **#20:** `9c2ec7c` (3 médias de texto da re-revisão: toda migration é alto risco; teste ANTES da correção; impacto e
  rollback ANTES de implementar; uma trava só) e `039e76a` (trava na escala da skill; `CURRENT_STATE` aponta o §10 como
  fonte única; regra do `CLAUDE.md` vale desde o merge, ajuste em PR próprio). Comentário com decisões e trava no PR #20.
  Corpo do PR #12: "Checkpoint 1 aprovado pelo dono em 10/10"; checkpoint 2 ("Minha conta → Orçamentos") fica para PR próprio.
- **#21:** `4e99f83` e `dc0286f` = merges do #20 (conflito só na linha R-71 do `RISK_REGISTER`, mantida a do #21).
- **#9 `eab562e`** (re-revisão de `30dbafb`): prazo mínimo do link 5 min (`minTermSeconds`) com mensagem "termina às
  HH:MM"; reserva VENCIDA mas ainda `active` é liberada e realocada (30 min) no início do pagamento
  (`allocateOrderStock(reserve, { releaseExpiredAt })`, mesma auditoria do job, nunca com cobrança viva); `opensAt` →
  `expiration_date_from`; página mostra a reserva mais curta; teste das ações monta o cookie com `addOwnedOrder` (compatível
  com o R-71). 348/348 nas suítes de pagamento/estoque/R-37/adapter. Evidência em `docs/evidence/checkout-pro-review/`.
- **Orçamento `f2d9caa`** (re-revisão de `b92ff10`): validação de itens/fotos antes da contagem; `peek`; mensagem com o
  tempo real; testes das ações (`tests/db/quote-actions.test.ts`); A1 com `pg_blocking_pids`. 126/126; CI verde.
- **Orçamento — em andamento (não commitado, `wt-quote`):** balde de TENTATIVAS (`config/quotes.ts`
  `attemptsPerIp` 30/h, `attemptsPerEmail` 15/h; `hitPublicQuoteAttempt` logo depois do schema, antes de qualquer banco);
  nova ordem: schema → tentativa → reenvio (devolve o número mesmo com a cota de criação esgotada) → `peek` da criação →
  validação → `hit` da criação → grava (orçamento e manutenção). Testes novos em `quote-review-fixes.test.ts`; docs R-72,
  UX §5, `PROJECT_CONTEXT`, SEC-01 (texto neutro sobre #20/#21).
- **R-33/R-57** (`wt-ip`, branch local `ip-trusted`, sem commit): 135/135 nas suítes afetadas.
- **Docker:** o achado MÉDIO da revisão (`.dockerignore`) já foi corrigido no `74bdb8f` (#22, merged).


**PR #20** (`c171be8`, `3464d4c`) — só documentação:
- `CURRENT_STATE` (fila de PRs, decisões);
- regra de faixas de IDs de risco: main ≤ R-41 · #9 R-42–R-50 · orçamento R-51–R-60 · IA R-61–R-70 · novos R-71+;
- **R-71 (HIGH)** registrado;
- B-08 marcado como corrigido;
- regra de timestamp de migration;
- regra permanente do dono no `CLAUDE.md`: **segurança e dinheiro vêm antes de prazo**.

**PR #21 R-71** (`1fee950` código, `6c322bf` docs):
- entradas do cookie `infinity_orders` = `<uuid>.<exp>.<hmac>` assinadas;
- `src/lib/access-grant.ts` (segredo + MAC, sem dependências de domínio);
- `config/customer-account.ts` → `orderAccess`.

Validação local (Linux):

| Verificação | Resultado |
|---|---|
| `r71-order-access.test.ts` | 8/8; os 2 de reprodução falham em `e8d483a` — evidência em `docs/evidence/r71/` |
| Vitest completo | 1251. Único timeout: `r37-review-blockers`, rodando junto com `next build`; isolado 22/22 ×3 |
| typecheck / lint | limpos (lint com 4 avisos antigos) |
| build | OK |
| E2E `main` | 108 + 3 pulados |
| E2E `endereco` | 6/6 |

**PR #22 Dockerfile** (`15f37b0` + `74bdb8f`), validado num daemon Docker real. Antes, nenhuma imagem montava e o worker não rodava. Correções:
- `corepack@0.31.0`, versão fixa;
- `COPY patches`;
- `DATABASE_URL` fictícia só no build;
- `mkdir -p public`;
- `COREPACK_HOME=/opt/corepack` legível;
- em `74bdb8f`: `.dockerignore` espelhando o `.gitignore` com `**/` (chaves, dumps, `.env` em subpastas, `.claude`, artefatos e `src/generated` fora do contexto) e `COREPACK_ENABLE_NETWORK=0`.

Revisão: APROVADO COM RESSALVAS. Ficaram para registrar como risco BAIXO (R-72+), no PR final de documentação:
- CI sem `docker build`;
- corepack instalado pelo registry (alternativa: Node 22.14+ fixado por digest);
- código da imagem gravável pelo usuário `app` (`--chown`);
- `.nvmrc` = 22 flutuante × imagem 22.12.0.

**PR #9** (meus commits sobre `5afe3d4`):
- `8160adb` — `PAYMENT_DIRECT_CHARGE_ENABLED` (padrão false): `payOrder` recusa no servidor; com o Checkout Pro mal configurado, falha fechada; telas usam `directChargeReady()`; prontidão `PAYMENT_PATH`; `MP_PUBLIC_KEY` só exigida com cobrança direta; `back_urls`/`auto_return` só com HTTPS (o Mercado Pago recusa `localhost`); testes `tests/db/payment-direct-off.test.ts` (6) e caso sem HTTPS em `mp-checkout-pro.test.ts`; suítes antigas ligam a cobrança direta via `tests/db/env-setup.ts` e Playwright `main`/`endereco`, e a suíte `checkout-pro` roda com ela desligada;
- `edf42a4` — `ops.test` de produção com o Checkout Pro ligado e contratos simulados;
- `51246ca` — docs (`CHECKOUT_PRO.md`, tabela de decisões).

Vitest completo nesta branch: 1425/1426. A falha era o `ops.test`, já corrigido: 17/17.

**Demonstração Docker** (`f9c977f`, branch `claude/local-demo-docker`):
- arquivos: `docker-compose.demo.yml`, `scripts/local/demo-setup.sh`, `.env.demo.example` (+ exceção no `.gitignore`), `docs/RODAR_LOCAL.md`;
- validado: imagens montam com o Dockerfile do #22; `setup` idempotente; app saudável; worker rodando jobs; teste de fumaça no navegador (`handoff/demo-smoke.cjs`) entrou no painel e criou o pedido nº 7.

**Trilho do orçamento — correções da revisão** (`b92ff10` na branch do #13; worktree local `wt-quote`, banco `infinity_quote_test`):
- **A1/R-56 (fechado):** `placeOrderFromQuote` trava a linha do orçamento (`FOR UPDATE`) e relê itens/preços dentro da
  transação; conversão repetida devolve o mesmo pedido (e-mail uma vez). Antes: pedido R$ 49,75 × orçamento R$ 0,01 e
  erro de índice único em conversão dupla.
- **A2/R-72:** `requestPublicQuote` (Origin + cota por IP confiável 20/h e por e-mail 5/h, `config/quotes.ts`
  `quoteRequestRate`); `requestPublicMaintenance` usa a MESMA cota; `/api/manutencao` passou a usar `rateLimitIpKey`
  (antes: 1º X-Forwarded-For, burlável) e devolve 429 para `rate_limited`.
- **A4:** `quote-access.ts` não desduplica antes da assinatura. **A5:** `src/modules/quotes/quote-admin-input.ts`
  (`seenQuoteStatus`, falha fechada sem `from`).
- Docs: R-50 → R-71 (linha removida; o R-50 é do #9), R-51/R-52 ampliados, R-56 fechado, R-58/R-59 novos, R-72 (faixa da
  `main`), `PROJECT_CONTEXT` §11g, `.env.example` `QUOTE_PUBLIC_ACCESS`, ordem dos rollbacks, seção 5 do
  `ORCAMENTO_MANUTENCAO_UX.md`; página `/orcamento` sem Prisma (`quoteRequestProduct`); `truncateAll` limpa
  `quote_viewer_sessions` e `access_code_verify_marks`.
- Provas: `tests/db/quote-review-fixes.test.ts` (8) + teste da rota em `maintenance.test.ts`; antes/depois em
  `docs/evidence/quote-review/` (antes: 3 falhas + rota burlável; depois: verde). Vitest completo 1165/1169 — as 4 falhas
  foram corrigidas/explicadas (rota; `marketplace` exige `APP_ENCRYPTION_KEY`, que o CI define).

**Integrando** (sessão `session_01Rqk6sPJsxFBe45qz4t78ZK`): o A-5 está correto (`32b77fe`/`5afe3d4`, CI verde run 38025548436). A sessão confirmou que não faz mais push até nova mensagem.

## 3. Próximos passos (em ordem)

1. Orçamento: terminar o balde de TENTATIVAS (rodar `quote-review-fixes` contra o código de `f2d9caa` para o log "antes",
   depois as suítes de orçamento/manutenção/SEC-01/ações), commit, push e pedir conferência ao revisor.
2. Merge do #20 (merge commit) com CI verde. No #21: base → `main` (`update_pull_request base=main`), CI verde, merge.
3. **#9:** na branch do #9, `git merge origin/main`. Conflitos esperados: `docs/RISK_REGISTER.md`, `docs/CURRENT_STATE.md`, `NEXT_STEPS`. A rota `retorno-mp` usa `parseOwnedOrders` e é compatível com o R-71. Depois:
   - rodar typecheck, lint, Vitest completo (**sozinho**, sem build em paralelo), build, `pnpm test:e2e` (`main` + `endereco`) e a suíte `checkout-pro` (`E2E_SUITE=checkout-pro`; confira `scripts/e2e/run.sh` do #9);
   - push, CI verde, merge.
**Correções de integração descobertas no ensaio (aplicar nos merges reais; o `git rerere` deste clone já guarda as
resoluções de docs):**
- **#9 × R-71:** `tests/db/checkout-pro-actions.test.ts` monta o cookie com UUID cru (`jar.set(ORDERS_COOKIE, orderId)`) →
  12 testes falham com o R-71. Corrigir no merge da `main` no #9: importar `addOwnedOrder` e usar
  `addOwnedOrder(undefined, orderId)` em `asBrowserOf`. O CÓDIGO do #9 já é compatível (todos leem por `parseOwnedOrders`).
- **Orçamento × R-71:** em `customer-auth.service.ts` manter `import { env } from "@config/env"` (o R-71 o remove; o
  orçamento usa em `quotePublicAccessOpen`), APAGAR o `accessGrantMac` do trilho e trocar o import em
  `src/modules/quotes/quote-access.ts` para `@/lib/access-grant` (mesma chave e rótulo `grant|`).
- **Orçamento × #9:** acrescentar `tests/db/quote-checkout-pro.test.ts` (está no commit `f4dd360` da branch local `rehearsal`).

4. **Trilho do orçamento** — correções da revisão FEITAS em `b92ff10` (ver §2). Falta integrar (depois do #9). Na integração:
   - conflito SEMÂNTICO com o R-71: o merge "limpo" de `customer-auth.service.ts` remove `import { env }` que o trilho usa
     (`quotePublicAccessOpen`) → manter o import;
   - `RISK_REGISTER`: juntar o R-72 do trilho à tabela "R-71 em diante" da `main` e trocar "próximo livre" para **R-73**;
   - **provar a hipótese (c)7 da revisão:** pedido nascido de orçamento (`source: "quote"`, frete `provider: "quote"`) é
     pagável pelo Checkout Pro — teste de banco: converter → criar sessão do Checkout Pro → itens/valor da preferência;
   - conversão a partir de tela antiga: a revisão sugeriu `expectedFrom` no `convertAction`; com a trava + releitura o
     pedido sempre sai igual ao orçamento ATUAL, então não foi feito (registrar se um revisor insistir).

   - na branch do #10, `git merge origin/main`;
   - resolver conflitos: o único previsto é `RISK_REGISTER` (o R-50 do trilho vira **R-71**, já na main: remover a linha duplicada do trilho e trocar as referências; manter R-51–R-57);
   - `quote-access.ts`: trocar o import de `accessGrantMac` para `@/lib/access-grant` e apagar a cópia em `customer-auth.service.ts`;
   - migrations `20261020`–`22` já são posteriores às do #9 (ok);
   - testes completos, push, CI, merge;
   - depois #12 (base → `main`, `merge main`), e então #13. Visual do #12/#13 **aprovado pelo dono**.
5. ~~Merge do #11~~ — feito (`103fa65`).
5b. **R-33/R-57 — limites por IP só pela origem confiável** (rascunho pronto na branch LOCAL `ip-trusted`, worktree `wt-ip`,
   sobre o ensaio): troca `requestIp()` (1º X-Forwarded-For, forjável — REMOVIDO) por `trustedRequestIp`/`rateLimitIpKey` em
   entrar, meus-pedidos, checkout, endereço, frete do produto, busca e analytics; login do painel passa `limitKey`
   (`rateLimitIpKey`) separado do IP auditado (R-57). Teste `tests/db/r33-r57-trusted-ip.test.ts` (ainda NÃO rodado — rodar
   sozinho). Docs: RISK_REGISTER (R-33/R-57 corrigidos), CURRENT_STATE, SECURITY_HARDENING_PLAN, SEC-01, NEXT_STEPS.
   Abrir PR depois que o trilho do orçamento entrar (a linha R-57 vem dele); revisão Fable; CI; merge.
5c. **PR de acompanhamento do R-71** (achados baixos da revisão): tipo verificado em `OrderAccess.ownedOrderIds`, testes de
   borda (dedup, maiúsculas, `exp == agora`, espaços), nota de `ttlDays` em `R-71_ACESSO_PEDIDO.md`, comando no log de evidência.
6. Demo: rebase de `claude/local-demo-docker` sobre a `main` (descartando o `Dockerfile`, que vem do #22), abrir PR, CI, merge.
7. **Documentação:**
   - rodar `python3 handoff/reorganize_docs.py .` na `main` atualizada;
   - copiar `handoff/docs-README.md` para `docs/README.md` e `handoff/check-doc-links.py` para `scripts/dev/`;
   - corrigir os 2 links quebrados preexistentes (`docs/deploy.md` e `docs/operacao.md` em `04-PLANO-IMPLEMENTACAO.md`: nunca foram criados; apontar para `PROJECT_CONTEXT.md` §11m e `PRODUCTION_ROLLOUT_PLAN.md`);
   - `check-doc-links.py` sem erros; atualizar `CURRENT_STATE`/`NEXT_STEPS`/`LAUNCH_READINESS` com o estado final; PR, CI, merge.
8. **Regressão final na `main`:** banco do zero (`prisma migrate deploy`), typecheck, lint, Vitest, build, E2E nas 3 suítes, demo Docker com build e fumaça.
9. Atualizar o painel (`https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq`) e o relatório final ao dono, separando o que foi provado com o Mercado Pago **simulado** do que só a homologação real prova.

## 4. Decisões pendentes do dono
- **Fiscal (STAGE 27):** conversar com o contador sobre MEI (nota por tipo de cliente, limite de faturamento ML + site) antes da 27A.
- **Homologação real do Mercado Pago (R-06):** exige domínio público com HTTPS (webhooks reais). O teste local cobre só as contas de teste, com confirmação por consulta a cada ~2 min.
- **Estorno `unknown` preso:** definir o procedimento de liberação com prova positiva do Mercado Pago na homologação. Hoje fica reservado, que é o lado seguro.
- **Prazo do cookie de pedido** (90 dias, igual ao anterior): decisão de produto se quiser encurtar.
- **R-72 (resíduo):** o limite reduz volume, mas 1 pedido com o e-mail de outra pessoa ainda aparece na consulta dela (texto
  plantado). Recomendação: pedido ainda não analisado aparece na consulta só como "aguardando análise", sem os textos, até a
  equipe abrir. É mudança visível → precisa de aprovação do dono.
- **IA:** estacionada (sequência aprovada pelo dono). Ao retomar: renumerar R-41–R-43 → R-61–R-63, restaurar o R-41 da main e renomear as migrations `ai_*` para datas depois de `20261022`.

## 5. Regras e limites seguidos
- `CLAUDE.md` (pt-BR, arquitetura modular, segurança primeiro, nada de seed destrutivo/reset fora de `_test`, sem atualizar dependências sem necessidade) e `PROJECT_CONTEXT.md` §5.
- **Merge:** só pela trava do §1 (CI verde no último commit + revisão independente sem BLOQUEANTE/ALTA aberto + aprovação visual registrada quando houver). Merge commit; nunca rebase/force-push em branch compartilhada; nunca pular, desligar ou colocar em quarentena um teste.
- **Pagamento: só Checkout Pro.** Estorno de Checkout Pro só no painel do Mercado Pago (A-10). Resultado desconhecido nunca vira "falhou" (fica reservado).
- **IDs de risco** pela faixa do trilho; **migrations** sempre posteriores à main e aos PRs abertos.
- Nunca pedir nem colar segredo em chat; `.env*` nunca versionado (exceções: `.env.example`, `.env.demo.example`).
- Esta branch: sem PR, sem merge.
- A sessão "Integrando" está parada a pedido desta. Avisar por `send_message` quando quiser que ela volte.

## 6. O que só estava na cabeça (comandos, armadilhas, hipóteses)

**Ambiente**
- **Banco local (nuvem):**
  - `service postgresql start`;
  - papel `infinity`/`infinity` (superuser);
  - bancos `infinity_store_test` (pasta principal), `infinity_cp_test` (worktree do #9), `infinity_demo_test` (Docker);
  - `.env.test` por worktree, com `DATABASE_URL`, `APP_ENV=test`, `NEXT_PUBLIC_SITE_URL=http://localhost:3200`, `SEED_ADMIN_PASSWORD=dev-only-change-me`.
- **Segredos para testes:** `export AUTH_SECRET=$(openssl rand -base64 32) APP_ENCRYPTION_KEY=$(openssl rand -base64 32)`.
- **E2E na nuvem:** `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm test:e2e` (o Playwright 1.51 não tem o próprio Chromium aqui). O build precisa existir antes (`DATABASE_URL=postgresql://nobody:nobody@127.0.0.1:1/none pnpm build` com `NEXT_PUBLIC_SITE_URL` igual ao do E2E).
- **Não rodar Vitest e `next build` ao mesmo tempo:** a disputa de CPU dá timeout de 5 s em `r37-review-blockers` ("fora de ordem…"). Isolado, passa.

**Docker na nuvem (só para validar)**
- `dockerd` iniciado à mão, em segundo plano.
- O Docker Hub funciona; o CDN do ECR é bloqueado.
- Os builds precisam da CA do proxy. Fazer isso **só numa cópia de validação**, nunca commitado: `COPY .sandbox-ca.crt` + `NODE_EXTRA_CA_CERTS` + `npm_config_cafile` no estágio `base`, antes do corepack.
- `apt-get` não funciona dentro do build (DNS do Debian). Por isso o OpenSSL não foi adicionado; o aviso do Prisma é inofensivo.

**Integrações e ambiente de teste do Mercado Pago**
- O Mercado Pago **não é alcançável** daqui (`api.mercadopago.com` bloqueado). O teste real com contas de teste só roda na máquina do dono.
- O Mercado Pago **não aceita `localhost` em `back_urls`**. Por isso o retorno automático só é enviado com HTTPS.
- Estorno por API com credencial de teste dá 401 (homologação de 02/10).
- **Prontidão:** o Checkout Pro em `production` fica BLOQUEADO até K1/K6 serem comprovados por mudança de código revisada, depois da homologação. É proposital.

**Armadilhas de código**
- **Ciclo de import:** não importar `customer-auth.service` a partir de `orders/order-access`. O caminho é pagamentos → `ops/readiness` → política de senha: `KNOWN_WEAK_PASSWORDS is not iterable`. Use `src/lib/access-grant.ts`.
- `.gitignore` é Latin-1: editar por bytes, não como UTF-8.
- O trilho do orçamento define `accessGrantMac` em `customer-auth.service`. O merge de teste com o R-71 mesclou sozinho; só o `RISK_REGISTER` conflitou.

**Testes (descobertos nesta etapa)**
- `*.log` está no `.gitignore`: evidência em `docs/evidence/**` entra com `git add -f` (já sanitizada: sem caminhos do
  sandbox, sem segredos).
- `tests/db/setup.ts` `truncateAll` lista as tabelas À MÃO: tabela nova sem FK para uma tabela da lista sobra entre
  execuções (foi o caso de `quote_viewer_sessions`). Rodar uma suíte 2× seguidas revela isso.
- Teste de limite por IP confiável na rota: muda `env.CLIENT_IP_SOURCE`/`TRUSTED_PROXY_HOPS` dentro do teste com
  `try/finally` (o `env` é lido a cada chamada de `clientIpPolicy()`).

**Documentação e demonstração**
- `docs/rollback/*.sql` e `docs/evidence/` **não podem mudar de lugar** (testes leem os rollbacks). O script de reorganização não os move.
- Demo: o `.env.demo` do dono precisa de `CHECKOUT_PRO_ENABLED=true`, `MP_ACCESS_TOKEN` (vendedor de TESTE) e `MP_EXPECTED_ACCOUNT_ID`, sem aspas. A caixa de e-mails de teste fica em `/dev/caixa-de-saida`. Contas fictícias em `docs/RODAR_LOCAL.md`.

**Hipóteses**
- O timeout do `r37-review-blockers` é só disputa de CPU: o CI passou.
- A Preferences API é "legada" (R-50 do #9); migrar para a Orders API trocaria só o adapter.

**Painel do dono:** `https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq`. O fonte HTML está só na sessão da nuvem. Uma sessão local pode lê-lo com a ferramenta Artifact e republicar.

### Comandos úteis
```bash
# estado
git fetch origin && git log --oneline -3 origin/main
# atualizar este arquivo
git -C <worktree-do-handoff> add HANDOFF.md handoff && git commit -m "handoff: <etapa>" && git push origin claude/arquiteto-handoff
# links da documentação
python3 handoff/check-doc-links.py
# demonstração local (dono)
docker compose -f docker-compose.demo.yml up --build -d && curl -s http://127.0.0.1:3000/api/health
```

## Retomada local (sessão "Arquiteto chat continuidade", computador do dono)

| Hora (UTC) | Etapa | Resultado |
|---|---|---|
| 09:55 | Assumiu; conferiu `main`, #9 e #13 no GitHub | ver §0 |
| 10:00 | Conferência do #9 desde `eab562e` (só testes, docs e merges da `main`; conflitos só em docs, via `--remerge-diff`) | **APROVADO** — comentário no #9. CI do `2085604` já roda as 3 suítes E2E (`checkout-pro` 11/11): a suíte local não foi necessária |
| 10:02 | Conferência do teto de TENTATIVAS do orçamento (`48c378f`) | **APROVADO** — comentário no #13 (sem IP confiável fica só o balde por e-mail: é o R-52, já registrado) |
| 10:07 | PR de acompanhamento do R-71 (§3 5c) | **#24** (`claude/r71-followup`, base `main`): `VerifiedOrderId`, 5 testes de borda, nota do `ttlDays`, README da evidência. Local 24/24, typecheck/lint limpos. Falta revisão independente |
| 10:13 | R-33/R-57 refeito (a branch `ip-trusted` da nuvem se perdeu) | **#25** (`claude/r33-r57-trusted-ip`, base = branch do #13): antes 5 falhas, depois 6/6; suítes de IP 171/171; typecheck/lint limpos. Revisão de código da própria sessão (não independente): 2 correções em `b79010f`, 4 pontos para o revisor/dono no comentário do PR |
| 10:25 | Painel do dono atualizado (versão 3) | https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq |

**Armadilhas locais (Windows):** não rodar duas suítes de banco ao mesmo tempo no MESMO banco (`truncateAll` de uma apaga a outra; usar um banco por rodada). `ops.test` tem 2 falhas só no Windows (regex com `
` × CRLF; `export.sh` com caminho do Windows) — o CI Linux é a referência. Postgres local da retomada: container `infinity-arq-pg`, porta 5440, bancos `infinity_store_test` e `infinity_quote_test`.

**Próximo (depende do dono):** autorizar merge do #9 → integrar o trilho do orçamento (§3 item 4) → #25 (base → `main`) → #24 → demo (§3 item 6) → documentação (§3 item 7) → regressão final (§3 item 8).

Plano desta retomada (sem merge):
1. Conferência curta do #9 desde `eab562e` (só testes + docs + merges da `main`) e suíte E2E `checkout-pro` local no
   `2085604` — o CI roda só `main` + `endereco`, então o `checkout-pro` com o R-71 ainda não foi provado.
2. Conferência do revisor sobre o teto de TENTATIVAS do orçamento (`48c378f`).
3. PR de acompanhamento do R-71 (§3 5c), a partir da `main`.
4. Refazer o rascunho R-33/R-57 (a branch `ip-trusted` ficou só na nuvem e se perdeu).
5. Relatório da manhã ao dono + painel.
