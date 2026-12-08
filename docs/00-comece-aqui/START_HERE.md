# START HERE — Infinity Technology (loja virtual)

> [Índice da documentação](../README.md) › **Comece aqui**

> Ponto de entrada para quem chega ao repositório SEM o histórico das conversas (pessoa ou Claude Code).
> Este arquivo é um ÍNDICE: aponta para a fonte de verdade de cada assunto em vez de repeti-la.
> Ordem de leitura: este arquivo → [`CURRENT_STATE.md`](CURRENT_STATE.md) → [`NEXT_STEPS.md`](NEXT_STEPS.md) →
> [`../../PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md) (regras e decisões) → o documento vivo do assunto em que for trabalhar (índice em [`../README.md`](../README.md)); o histórico por etapa e por PR está nos diários de [`../08-historico/`](../08-historico/DIARIO_CURRENT_STATE.md).
> `CURRENT_STATE.md` e `PROJECT_CONTEXT.md` são **fotos de hoje**: PR novo as atualiza (substitui) e o histórico vai para os diários (`DIARIO_CURRENT_STATE.md`, `DIARIO_PROJECT_CONTEXT.md`).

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
  (ex.: [`../rollback`](../rollback); as de `20260930` a `20261005` e as do SEC-01/01B ficam em `scripts/dev/rollback-*.sql`; as 14 de `20260917` a `20260929` não têm script de rollback) + rollback do código.

## 6. Comandos do dia a dia
| Comando | Uso |
|---|---|
| `pnpm dev` | desenvolvimento |
| `pnpm build` · `pnpm start` | build e servidor de produção |
| `pnpm typecheck` · `pnpm lint` | portões rápidos |
| `pnpm test` | Vitest completo (precisa do banco `_test`) |
| `pnpm test:e2e` | E2E completo, como no CI (suítes `main`, `endereco` e `checkout-pro`, banco e fixtures recriados por suíte) |
| `pnpm test:e2e:smoke` | E2E rápido (jornadas críticas) |
| `pnpm e2e:prepare` | só recria o banco de E2E com todas as fixtures |
| `pnpm jobs:run` / `pnpm jobs:once` | worker de jobs |
| `pnpm ops:readiness` | checagem de prontidão para produção (sai com 1 se houver BLOCKED) |
| `pnpm ops:backup` (só desenvolvimento, sem cifra — no servidor: `ops:backup-offsite`) / `ops:restore` / `ops:smoke` | operação |
E2E em detalhe (arquitetura, mapa spec → fixture, artefatos, troubleshooting): [`HANDOFF_26C.md`](../08-historico/HANDOFF_26C.md) §26C.2 "CI ARCHITECTURE".

## 7. CI
`.github/workflows/ci.yml`, em todo PR e push no `main`, em três partes que rodam ao mesmo tempo e uma que as junta:
`verify-static` (install pelo lockfile, typecheck, lint, Vitest sem banco), `verify-db` (Postgres efêmero, migrations, Vitest com banco
`_test`), `verify-e2e` (build de produção e E2E: suítes `main`, `endereco` e `checkout-pro`; artefatos só se falhar) e `verify` (exige as
três verdes). Least privilege, segredos efêmeros, nenhuma credencial real. Um PR só entra com o CI VERDE no SHA exato do merge.
Onde roda (GitHub ou runners do PC do dono) e como: [`CI_LOCAL.md`](CI_LOCAL.md).

## 8. Mapa dos documentos
O índice completo, por categoria e com a fonte de verdade de cada assunto, é [`docs/README.md`](../README.md) — fonte única;
não repetir a lista aqui. Fora de `docs/`: [`PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md) (foto de hoje: regras invioláveis, conceitos, decisões;
o histórico por etapa está em [`DIARIO_PROJECT_CONTEXT.md`](../08-historico/DIARIO_PROJECT_CONTEXT.md)) e [`CLAUDE.md`](../../CLAUDE.md) (instruções permanentes para o Claude Code).

**Mapa do código (graphify).** O mapa válido da `main` é o de `%USERPROFILE%\Downloads\infinity\graphify-main\graphify-out` (atualizado pela
coordenação depois de cada merge). A pasta principal do projeto pode estar numa branch antiga e ter um `graphify-out/` velho: antes de
confiar em qualquer mapa, compare `git rev-parse HEAD` (ou `origin/main`) com a linha "Built from commit" do `GRAPH_REPORT.md`. O mapa serve
para achar o arquivo certo; em dinheiro, estoque, acesso, migration e provedor externo a fonte de verdade continua sendo o código e os testes.
`.log` e `.diff` ficam fora do mapa (`.graphifyignore`).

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
- **Corpo do PR:** o `gh pr create --body` não aplica o modelo do GitHub sozinho; o corpo escrito à mão segue o mesmo roteiro de
  `.github/pull_request_template.md` (o porquê, o tipo, o que o `CLAUDE.md` exige em dinheiro/acesso/dado pessoal, reserva de R-xx e travas do merge).
- **PR que mexe em `Dockerfile`, compose ou script de deploy/backup:** vale o checklist de deploy da skill `infinity-secure-change` §3.1 e §4 —
  smoke da imagem (`scripts/ci/docker-image-smoke.sh`, log em `docs/evidence/<item>/`) para imagem, ensaio do script com entrada vazia e malformada para script de deploy/backup, os dois se o compose mexer na imagem —
  porque o CI não sobe o estágio `tools` (V-58, V-59).
- **Revisão independente e modelos** (decisão do dono, 10/10/2026): quem revisa nunca é o autor; a revisão lê o PR pelo SHA e
  vira comentário no PR. Modelo por tipo de trabalho: **Opus 5.5** no trabalho normal (código, documentos, revisão de PR);
  **Sonnet 5.5** em conferências simples (delta pequeno, só texto ou só incorporação da `main`); **Fable 5.1** só na revisão
  final de dinheiro e segurança (Checkout Pro, estorno, estoque, login e contas, dados pessoais).
- IDs de risco/bug (`R-xx`, `B-xx`): número novo só com reserva da coordenação, em
  [`RESERVAS.md`](../06-riscos-e-bugs/RESERVAS.md) (arquivo só da coordenação); um PR nunca renumera IDs da `main` nem de outro
  trilho. No [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md) o PR acrescenta só a sua linha — o resumo por severidade
  é gerado (`pnpm risk:summary`), não contado à mão.
- Migration nova: timestamp **posterior** à última migration da `main` **e** de todo PR aberto (a última da `main` está em `prisma/migrations/`; os PRs abertos, no GitHub; resumo em
  `gh pr list` e a foto em [`CURRENT_STATE.md`](CURRENT_STATE.md) §4). Datas intercaladas fazem um banco novo e um banco já
  existente aplicarem as migrations em ordens diferentes e embaralham a sequência de rollback. **No merge:** se a `main` já
  tiver migration com timestamp maior que alguma do PR, renomeie as do PR para depois da última da `main` antes do merge
  (só enquanto nenhuma base de homologação/produção a tiver aplicado; depois disso, corrigir com migration nova), ou anexe
  prova de composição nos SHAs finais (banco novo × banco existente → schema idêntico; rollback seletivo).
  **Reserva vigente (dono, 10/10/2026):** as datas `20261023`–`20261027` são da Infinity AI — o trilho estacionado (PRs #15 →
  #17 → #19 → #23, cujas migrations `ai_*` hoje têm datas anteriores à última da `main` e mudam para a faixa reservada ao
  retomar) e o trabalho da sessão IA IMPLEMENTAÇÃO (branch `claude/infinity-ai-integration`, ainda sem push). Migration nova
  da loja usa `20261028` ou depois, até a IA ser integrada ou a reserva ser liberada pelo dono. Se uma migration da loja
  (`20261028`+) entrar na `main` antes da IA, as da IA na faixa reservada ficam ANTERIORES a ela: no merge da IA vale a regra
  **No merge** acima (renomear para depois da última da `main` ou anexar prova de composição).
- Respostas ao dono do projeto em português do Brasil; código, arquivos e identificadores podem ficar em inglês.
