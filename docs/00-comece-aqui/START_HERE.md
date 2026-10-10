# START HERE — Infinity Technology (loja virtual)

> [Índice da documentação](../README.md) › **Comece aqui**

> Ponto de entrada para quem chega ao repositório SEM o histórico das conversas (pessoa ou Claude Code).
> Este arquivo é um ÍNDICE: aponta para a fonte de verdade de cada assunto em vez de repeti-la.
> Ordem de leitura: este arquivo → [`CURRENT_STATE.md`](CURRENT_STATE.md) → [`NEXT_STEPS.md`](NEXT_STEPS.md) →
> [`../../PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md) (regras e decisões) → o HANDOFF da etapa em que for trabalhar.

## 1. O que é
E-commerce próprio da Infinity Technology (peças e manutenção de painéis de LED), com painel administrativo, pós-venda,
atendimento, analytics e integração (somente leitura) com o Mercado Livre. Visão geral e regras de negócio:
[`PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md) §1–§5.

## 2. Stack
- Next.js 15 (App Router, Server Actions, `next start` do build de produção) · React 19 · TypeScript · Tailwind CSS 4.
- PostgreSQL 16 + Prisma 6 (migrations SQL versionadas; várias regras vivem no banco: triggers, CHECKs, views).
- Auth.js (next-auth 5 beta) para a equipe; conta de cliente própria. Zod para validação.
- Vitest (unitários + integração no banco `_test`) · Playwright (E2E contra o build de produção) · GitHub Actions.
- Node 22 (`.nvmrc`) · pnpm 9.15.9 (`packageManager`).
Detalhe e ADRs: [`02-ARQUITETURA.md`](../02-arquitetura/02-ARQUITETURA.md), [`PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md) §2 e §10.

## 3. Arquitetura (mapa rápido)
| Onde | O quê |
|---|---|
| `src/modules/<domínio>/` | regras de negócio (services). Única camada que fala com o Prisma e com as integrações |
| `src/integrations/<tipo>/<provedor>/` | adapters atrás de ports (`src/modules/*/ports`): Mercado Pago, Melhor Envio, Resend, Mercado Livre, storage, IA, fixtures de TESTE |
| `src/app/` | rotas (loja `(storefront)`, painel `(admin)`, `api/`). UI não acessa Prisma nem integração direto |
| `config/` | configuração tipada (`env.ts`), rótulos, papéis/permissões, regras de status |
| `prisma/` | `schema.prisma`, `migrations/` (SQL), `seed/` |
| `src/jobs/` | worker (`runner.ts`) com trava no Postgres: reservas, pagamentos, estornos, rastreio, avisos… |
| `scripts/` | `e2e/` (fixtures do E2E, só `_test`), `ops/` (readiness, backup/restore, smoke), `dev/` |
| `tests/` | `db/` (integração), `e2e/` (Playwright), `scripts/` |
Mapa de módulos e acoplamentos: [`CORE_PLATFORM_MAP.md`](../02-arquitetura/CORE_PLATFORM_MAP.md). Modelo de dados: [`03-MODELO-DADOS.md`](../02-arquitetura/03-MODELO-DADOS.md).

## 4. Instalação e ambiente
```bash
pnpm install --frozen-lockfile        # postinstall roda `prisma generate`
cp .env.example .env                  # desenvolvimento; NUNCA commitar .env*
```
- Todas as variáveis estão documentadas em [`.env.example`](../../.env.example) e validadas em `config/env.ts`.
- Sem credenciais reais, as integrações ficam inativas por construção (nada é simulado em produção).
- Adapters de TESTE (`*_MODE=fixture`, `EMAIL_TRANSPORT=outbox`, `ADDRESS_LOOKUP_PROVIDER=fixture`) são recusados em produção.

## 5. Banco e migrations
- Desenvolvimento: `docker compose up -d` (Postgres 16 em `localhost:5432`, banco `infinity_store`). Guia: [`banco.md`](../02-arquitetura/banco.md).
- Testes: banco próprio cujo nome termina EXATAMENTE em `_test`, em `.env.test` (gitignored). Os comandos destrutivos
  (`truncateAll`, `reset.sh`, `playwright.config.ts`) RECUSAM qualquer outro nome — não enfraqueça essa trava.
- Migrations: `pnpm db:migrate` (= `prisma migrate deploy`, o mesmo da produção) · `pnpm db:migrate:status` · seed: `pnpm db:seed`.
- Migrations são ADITIVAS; nunca edite uma migration já aplicada. Rollback = script manual por migration
  (ex.: [`../rollback`](../rollback)) + rollback do código.

## 6. Comandos do dia a dia
| Comando | Uso |
|---|---|
| `pnpm dev` | desenvolvimento |
| `pnpm build` · `pnpm start` | build e servidor de produção |
| `pnpm typecheck` · `pnpm lint` | portões rápidos |
| `pnpm test` | Vitest completo (precisa do banco `_test`) |
| `pnpm test:e2e` | E2E completo, como no CI (suítes `main` + `endereco`, banco e fixtures recriados por suíte) |
| `pnpm test:e2e:smoke` | E2E rápido (jornadas críticas) |
| `pnpm e2e:prepare` | só recria o banco de E2E com todas as fixtures |
| `pnpm jobs:run` / `pnpm jobs:once` | worker de jobs |
| `pnpm ops:readiness` | checagem de prontidão para produção (sai com 1 se houver BLOCKED) |
| `pnpm ops:backup` / `ops:restore` / `ops:smoke` | operação |
E2E em detalhe (arquitetura, mapa spec → fixture, artefatos, troubleshooting): [`HANDOFF_26C.md`](../08-historico/HANDOFF_26C.md) §26C.2 "CI ARCHITECTURE".

## 7. CI
`.github/workflows/ci.yml`, em todo PR e push no `main`: install (lockfile) → Postgres efêmero → migrations → typecheck →
lint → Vitest → build → E2E → artefatos só se o E2E falhar. Least privilege, segredos efêmeros, nenhuma credencial real.
Um PR só entra com o CI VERDE no último commit.

## 8. Mapa dos documentos
| Documento | Para quê |
|---|---|
| [`CURRENT_STATE.md`](CURRENT_STATE.md) | estado real agora (concluído / aberto) |
| [`NEXT_STEPS.md`](NEXT_STEPS.md) | ordem aprovada do que vem a seguir (inclui Stage 27 — NF-e) |
| [`../../PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md) | regras invioláveis, decisões, histórico por etapa |
| [`../../CLAUDE.md`](../../CLAUDE.md) | instruções permanentes para o Claude Code |
| [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md) | riscos R-xx (severidade, evidência, próxima ação) |
| [`BUG_TRIAGE.md`](../06-riscos-e-bugs/BUG_TRIAGE.md) | bugs B-xx |
| [`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md) | veredito e gates de lançamento (G-*) |
| [`PRODUCTION_ROLLOUT_PLAN.md`](../07-lancamento/PRODUCTION_ROLLOUT_PLAN.md) | fases de lançamento com critérios de entrada/saída |
| [`SECURITY_HARDENING_PLAN.md`](../05-seguranca/SECURITY_HARDENING_PLAN.md) · [`SECURITY_BASELINE.md`](../05-seguranca/SECURITY_BASELINE.md) · [`THREAT_MODEL_ADMIN.md`](../05-seguranca/THREAT_MODEL_ADMIN.md) | segurança |
| [`REVERSIBILITY_POLICY.md`](../05-seguranca/REVERSIBILITY_POLICY.md) | ações irreversíveis do painel |
| [`HANDOFF_26C.md`](../08-historico/HANDOFF_26C.md) | 26C.1 (IP confiável), 26C.2 (CI), 26C.3 (estorno ambíguo/conciliação), R-37 (cobrança ambígua, pagamento × estoque, exceções de pagamento) |
| `HANDOFF_24B3.md`, `HANDOFF_25.md`, `HANDOFF_26.md`, `HANDOFF_26A.md` | etapas anteriores (pós-compra, logística, atendimento, 26A) |
| `00`–`06-*.md`, `admin-*.md`, `auth-admin.md`, `carrinho.md`, `loja-publica.md`, `seed.md`, `banco.md` | análise inicial, modelo, guias por área |

## 9. Regras de segurança (resumo — a lista completa está em `CLAUDE.md` e `PROJECT_CONTEXT.md` §5)
- Nunca commitar `.env*` (exceto `.env.example`), tokens, cookies, traces, screenshots, dumps, backups ou logs com dados.
- Nunca usar banco externo nem credenciais reais em teste; banco de teste termina em `_test`; nunca enfraquecer as travas.
- Nunca alterar dados comerciais reais (produto, preço, estoque) para preencher layout; seed destrutivo, reset de banco e
  atualização de dependências só com necessidade e confirmação.
- Dinheiro: "não recebi confirmação" ≠ "não aconteceu" (resultado desconhecido fica reservado — ver HANDOFF_26C §26C.3).
  PAN/CVV nunca chegam ao servidor.
- Mudanças de alto risco (checkout, pagamento, estoque, pedidos, migrations, auth) exigem análise de impacto e plano de rollback.
- Nenhum `.skip`, retry, `|| true` ou `continue-on-error` para esconder falha; teste instável = causa raiz.

## 10. Workflow Git
- `main` é a base; trabalho em branch própria por bloco (`claude/<assunto>`), nunca direto no `main`.
- Um commit por bloco (commits separados só com justificativa técnica); mensagens em inglês; histórico preservado
  (merge commit, sem rebase/force-push em branch compartilhada).
- Push, PR e merge só com autorização explícita do dono do projeto. Merge só com CI verde no último commit.
  **Autorização vigente** (dono, na sessão do arquiteto no Claude Code, 10/10/2026): merge **sem nova consulta** dos PRs da fila aprovada, na ordem, com CI verde no último commit, revisão independente com veredito APROVADO ou APROVADO COM RESSALVAS e **nenhum achado BLOQUEANTE ou ALTA aberto**, e aprovação visual do dono registrada no PR quando houver mudança visual.
  Na escala da skill `infinity-reviewer` (§6): valem APROVADO PARA AVANÇAR e APROVADO COM RISCO RESIDUAL DOCUMENTADO
  (riscos já registrados); severidade crítica conta como BLOQUEANTE; CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR impede o
  merge; BLOCKER DE PRODUÇÃO só com o bloqueio já aplicado no código/readiness e registrado no `RISK_REGISTER.md` —
  senão, consultar o dono. Fora dessa trava, merge continua sendo decisão do dono.
- Depois do merge, a próxima etapa começa numa branch NOVA a partir do `origin/main` atualizado.
- IDs de risco/bug (`R-xx`, `B-xx`): cada trilho de PRs usa a faixa reservada na tabela "Numeração de IDs" do
  [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md); um PR nunca renumera IDs da `main` nem de outro trilho.
- Migration nova: timestamp **posterior** à última migration da `main` **e** de todo PR aberto (lista em
  [`CURRENT_STATE.md`](CURRENT_STATE.md) § "Fila de PRs abertos"). Datas intercaladas fazem um banco novo e um banco já
  existente aplicarem as migrations em ordens diferentes e embaralham a sequência de rollback. **No merge:** se a `main` já
  tiver migration com timestamp maior que alguma do PR, renomeie as do PR para depois da última da `main` antes do merge
  (só enquanto nenhuma base de homologação/produção a tiver aplicado; depois disso, corrigir com migration nova), ou anexe
  prova de composição nos SHAs finais (banco novo × banco existente → schema idêntico; rollback seletivo).
  **Reserva vigente (dono, 10/10/2026):** as datas `20261023`–`20261027` são da Infinity AI (branch
  `claude/infinity-ai-integration`). Migration nova da loja usa `20261028` ou depois, até a IA ser integrada ou a reserva ser
  liberada pelo dono.
- Respostas ao dono do projeto em português do Brasil; código, arquivos e identificadores podem ficar em inglês.
