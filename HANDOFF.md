# HANDOFF — sessão "Arquiteto" (Claude Code na nuvem)

> Branch **só** deste arquivo: `claude/arquiteto-handoff` (sem PR, sem merge). Atualizado ao fim de cada etapa e antes de
> qualquer tarefa longa. Se os créditos da nuvem acabarem, uma sessão LOCAL continua daqui: leia tudo, confira o estado real no
> GitHub (os SHAs abaixo) e siga "3. Próximos passos". Pasta `handoff/` = scripts que antes só existiam na sessão.
>
> **Última atualização:** 2026-10-10 06:08 UTC · sessão `session_018gjEGMbhqP9n24W1geZz1L`

## 1. Tarefa em andamento

**Missão da noite (autorizada pelo dono, 10/10, ~05:15 UTC):**
- fechar os pacotes de segurança;
- integrar o **Checkout Pro como ÚNICA forma de pagamento**;
- revisar tudo para trás;
- organizar, categorizar e padronizar a documentação;
- deixar a loja pronta para o dono rodar e testar no computador dele (Docker, `localhost`);
- tudo funcionando até a "etapa 2" do roteiro.

**Merge autorizado sob travas:** CI verde no último commit **e** revisão independente (agente Fable/Opus seguindo
`.agents/skills/infinity-reviewer` + `infinity-financial-review`) sem achado bloqueante.

**Agora (05:56 UTC):** aguardando as revisões independentes (agentes em segundo plano; uma sessão local NÃO as recebe — refaça a
revisão se precisar):

| Revisão | Alvo |
|---|---|
| R-71 (Fable) | PR #21 |
| Checkout Pro (Fable) | PR #9 |
| Documentação (Opus) | PR #20 |
| Docker (Opus) | PR #22 |
| Trilho do orçamento (Fable) | PRs #10/#12/#13 |

| PR | Branch | Head | CI | Estado |
|---|---|---|---|---|
| [#20](https://github.com/santosvillalta/Infinity/pull/20) docs + regras de coordenação + regra de segurança no CLAUDE.md | `claude/epic-hypatia-s4336i` | `3464d4c` | verde (run 38026692339) | aguardando revisão → merge |
| [#21](https://github.com/santosvillalta/Infinity/pull/21) R-71 cookie de pedido assinado | `claude/r71-signed-order-access` (base = branch do #20) | `6c322bf` | verde (run 38027502206) | aguardando revisão → merge depois do #20 (mudar base para `main`) |
| [#22](https://github.com/santosvillalta/Infinity/pull/22) 5 correções do Dockerfile de produção + `.dockerignore` completo | `claude/fix-docker-build` | `74bdb8f` | rodando (15f37b0 verde) | revisão: APROVADO COM RESSALVAS → ressalvas aplicadas em `74bdb8f` (validado no Docker) → merge quando o CI ficar verde |
| [#9](https://github.com/santosvillalta/Infinity/pull/9) Checkout Pro + "só Checkout Pro" | `claude/checkout-pro-sessions` | `51246ca` | rodando | aguardando revisão; falta incorporar a `main` depois de #20/#21/#22 |
| (sem PR ainda) demonstração local em Docker | `claude/local-demo-docker` | `f9c977f` (sobre `5afe3d4`) | — | abrir PR depois do merge do #9 (rebase sobre a `main`) |
| #10 → #12 → #13 trilho do orçamento | `claude/sec-01-quote-access` (`99e58a4`) → `claude/quote-email-lookup` (`e3800f5`) → `claude/quote-request-experience` (`45da8f7`) | verdes | revisão: APROVADO COM RESSALVAS (ver §3 passo 4) | corrigindo A1/A2/A4/A5 antes de integrar (depois do #9) |
| #11 skill de revisão visual (docs do Codex) | `codex/visual-accessibility-review-skill` | — | — | merge simples depois |
| #15 → #17 → #19 IA | — | — | — | **estacionados** (decisão do dono); não integrar |

## 2. Feito e validado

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

**Integrando** (sessão `session_01Rqk6sPJsxFBe45qz4t78ZK`): o A-5 está correto (`32b77fe`/`5afe3d4`, CI verde run 38025548436). A sessão confirmou que não faz mais push até nova mensagem.

## 3. Próximos passos (em ordem)

1. Ler cada revisão e corrigir os achados bloqueantes/altos (teste antes/depois). Registrar os médios/baixos no `RISK_REGISTER`.
2. Merge do #20 (merge commit). No #21: base → `main` (`update_pull_request base=main`), conferir CI e fazer o merge. Merge do #22.
3. **#9:** na branch do #9, `git merge origin/main`. Conflitos esperados: `docs/RISK_REGISTER.md`, `docs/CURRENT_STATE.md`, `NEXT_STEPS`. A rota `retorno-mp` usa `parseOwnedOrders` e é compatível com o R-71. Depois:
   - rodar typecheck, lint, Vitest completo (**sozinho**, sem build em paralelo), build, `pnpm test:e2e` (`main` + `endereco`) e a suíte `checkout-pro` (`E2E_SUITE=checkout-pro`; confira `scripts/e2e/run.sh` do #9);
   - push, CI verde, merge.
4. **Trilho do orçamento** — revisão Fable (06:05) = APROVADO COM RESSALVAS. Corrigir ANTES de integrar (testes antes/depois):
   - **A1 (média):** `placeOrderFromQuote` (`checkout.service.ts` ~L330) lê itens FORA da transação e sem trava → `SELECT … FROM quotes WHERE id FOR UPDATE` + reler itens dentro da transação + `expectedFrom` no `convertAction`; atualizar R-56;
   - **A2 (média):** `requestQuoteAction` sem Origin/limite → `requestHasAllowedOrigin()` + limites por e-mail e IP (config em `customerAccount.rate`); registrar R-72;
   - **A4 (baixa):** `quote-access.ts` parse deduplica antes do MAC → aceitar se ALGUMA entrada assina;
   - **A5 (baixa):** `expectedFrom` obrigatório nas actions do painel (ausente = conflito);
   - **A3 (média, doc):** `CLIENT_IP_SOURCE` é pré-condição de lançamento → ampliar R-52;
   - A6/A7 (doc/dívidas) → RISK_REGISTER, `PROJECT_CONTEXT` §11g, `.env.example` `QUOTE_PUBLIC_ACCESS`.
   Conflito SEMÂNTICO com o R-71: o merge "limpo" de `customer-auth.service.ts` remove `import { env }` que o trilho usa (`quotePublicAccessOpen`) → manter o import.

   - na branch do #10, `git merge origin/main`;
   - resolver conflitos: o único previsto é `RISK_REGISTER` (o R-50 do trilho vira **R-71**, já na main: remover a linha duplicada do trilho e trocar as referências; manter R-51–R-57);
   - `quote-access.ts`: trocar o import de `accessGrantMac` para `@/lib/access-grant` e apagar a cópia em `customer-auth.service.ts`;
   - migrations `20261020`–`22` já são posteriores às do #9 (ok);
   - testes completos, push, CI, merge;
   - depois #12 (base → `main`, `merge main`), e então #13. Visual do #12/#13 **aprovado pelo dono**.
5. Merge do #11 (`AGENTS.md` + skill; conferir conflitos).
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
- **IA:** estacionada (sequência aprovada pelo dono). Ao retomar: renumerar R-41–R-43 → R-61–R-63, restaurar o R-41 da main e renomear as migrations `ai_*` para datas depois de `20261022`.

## 5. Regras e limites seguidos
- `CLAUDE.md` (pt-BR, arquitetura modular, segurança primeiro, nada de seed destrutivo/reset fora de `_test`, sem atualizar dependências sem necessidade) e `PROJECT_CONTEXT.md` §5.
- **Merge:** só com CI verde no último commit + revisão independente sem bloqueante. Merge commit; nunca rebase/force-push em branch compartilhada; nunca pular, desligar ou colocar em quarentena um teste.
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
