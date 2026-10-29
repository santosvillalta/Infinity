# Fase 0 — baseline, inventário e fronteira

> Engine modular · 29/10/2026 · branch `claude/engine-fase0` · base `origin/main` = `c6586131` (PR #157)
> Prompt de origem: `prompt-engine-modular-v2.md` (do dono). Relatório de entrada: `RELATORIO_ARQUITETURA.md` (commit `e3a04364`).

## Resumo para o dono

- **O sistema atual está saudável.** No commit de hoje do `main`: typecheck e lint limpos, 1.428 testes unitários e 2.308 testes
  de banco passando, e o E2E (158 jornadas) passando no commit equivalente. Nada falhou no baseline, então não há motivo para parar.
- **Nada do projeto atual foi tocado.** O trabalho está num clone separado (`Downloads/infinity/engine`); a pasta
  `infinity-store-etapa-23D-final/infinity-store` foi só lida e copiada; nenhum banco, porta ou contêiner existente foi usado.
- **Achados novos:** os ciclos de import que o relatório deixou em aberto existem e passam por `quotes`, `portfolio` e `insights`
  (§4); há cookies e identificadores com "infinity" que o relatório não listou, e alguns **não podem ser renomeados** sem quebrar
  os backups já feitos (`docs/engine/FRONTEIRA.md`, Correções).
- **Preciso de decisões suas** para seguir (§8). As principais: onde a engine mora, quais skills viram base, e se posso
  instalar a medição de cobertura.

## 1. Como a fase foi feita (isolamento)

| Item | Valor |
|---|---|
| Pasta de trabalho | `C:\Users\evo\Downloads\infinity\engine` — **clone independente** do GitHub (tem `.git` próprio) |
| Pasta antiga | `infinity-store-etapa-23D-final/infinity-store`: só leitura e cópia (o dono pediu). Ela está na branch `claude/hardening-payment-creation`, 950 commits atrás do `main`, com alterações não comitadas — nada disso foi mexido |
| Copiado da pasta antiga | `RELATORIO_ARQUITETURA.md` (e o `.pdf`, ignorado pelo Git) e `.graphifyignore` (não versionado) |
| Banco e portas | nenhum banco subido nesta fase; nenhuma porta aberta |
| Por que não rodei os testes de banco e o E2E aqui | no momento, o runner de CI do PC estava rodando jobs de outro PR e outra sessão tinha banco aberto (`arq13-pg`). A skill `infinity-windows-dev` registra que suítes pesadas em paralelo geram falhas falsas nos outros (V-54). Como a CI já tinha rodado essas suítes no mesmo código (§2), usei o resultado dela |

## 2. Baseline

| Suíte | Onde rodou | Commit | Resultado | Duração |
|---|---|---|---|---|
| `pnpm typecheck` | este PC, clone `engine` | `c6586131` | ✅ 0 erros | 119 s |
| `pnpm lint` | este PC | `c6586131` | ✅ 0 erros, 5 avisos (variáveis não usadas) | 82 s |
| Vitest unitário (`src/ config/`, sem banco) | este PC, mesmo comando do CI | `c6586131` | ✅ 145 arquivos · **1.428 passaram**, 90 pulados, 0 falharam | 675 s |
| Vitest com banco (`tests/`) | CI `verify-db`, run `40318354265` tentativa 2, runner `infinity-pc-2`, 29/10 22:55 UTC | `c6586131` (mesmo commit) | ✅ 51 migrations aplicadas · 183 arquivos · **2.308 passaram**, 0 falharam | 2.147 s |
| E2E Playwright (`main` + `endereco` + `checkout-pro`) | CI `verify-e2e`, run `40268414321` (todas as partes verdes), 26/10 | `e2692f68` (código equivalente, ver abaixo) | ✅ main 141 passaram + 3 pulados · endereco 6 · checkout-pro 11 · **158 passaram**, 0 falharam | ~14 min |
| Cobertura (`vitest --coverage`) | — | — | ⏸ **não medida**: o pacote `@vitest/coverage-v8` não está instalado, e dependência nova exige o ok do dono (§8, pergunta 3) | — |

**Por que o E2E de `e2692f68` vale para `c6586131`:** `git diff e2692f68 c6586131`, fora de `docs/` e `scripts/deploy/`, muda um
único arquivo, `config/__tests__/deploy-abertura.test.ts`, que é teste unitário e passou na linha 3 acima. `scripts/deploy/` são
scripts do servidor da Infinity, que o E2E não executa.

**Atenção (fora do escopo da engine, mas o dono deve saber):** a CI do próprio `main` (`c6586131`, run `40318354265`) está
**vermelha**. Na tentativa 2, `verify-static` e `verify-e2e` falharam no passo de preparo do runner (`./.github/actions/setup`),
antes de rodar qualquer teste; na tentativa 1, db e e2e foram cancelados. É problema de infraestrutura do runner, não de código,
mas o `main` está sem CI verde completa desde 26/10.

Logs brutos ficaram fora do repositório (pasta de rascunho da sessão); aqui só o resumo, como pede a regra de registro.

## 3. Graphify

| Pergunta | Resposta |
|---|---|
| Versão | `graphify 0.9.73` (CLI em `~/.local/bin/graphify`) |
| Como roda | `graphify update .` na raiz (só análise de código, sem chamada de IA nem custo). Consulta: `graphify query "<pergunta>"`, `graphify path "<A>" "<B>"`, `graphify explain "<conceito>"`. Regras de uso em `CLAUDE.md` §graphify |
| `graphify-out/` versionado? | **Não.** Ignorado em `.gitignore:69` ("nunca versionar — incidente do PR #38"). A regra está também em `CLAUDE.md` e na skill `infinity-windows-dev` §5 |
| `.graphifyignore` | **não versionado**: existia só na pasta antiga; copiado para o clone (ignora `node_modules`, `.next`, `coverage`, `graphify-out`, `.env*`, chaves e certificados) |
| Skill e hooks | só locais na pasta antiga: `.claude/skills/graphify/`, hooks `graphify hook-guard` em `.claude/settings.json` e `.codex/hooks.json` (ver `INVENTARIO_SKILLS.md`, itens 20–23) |
| Tempo e tamanho (hoje) | 196 s · 10.756 nós, 34.134 ligações, 433 comunidades · `GRAPH_REPORT.md` **123 KB** (~1.800 linhas) · `graph.json` **18 MB** · `graph.html` 0,7 MB |
| Consequência | o `GRAPH_REPORT.md` é grande demais para uma IA ler inteiro a cada tarefa: na Fase 1, a regra deve ser "consultar com `query`/`path`/`explain` e o catálogo; ler o relatório só por seção" |

## 4. Ciclos de import

O `GRAPH_REPORT.md` lista 9 ciclos, todos no mesmo laço. Para confirmar (o relatório de arquitetura marcou como "não
confirmado"), rodei um script próprio sobre o compilador TypeScript (imports de código; imports só de tipo excluídos; sem testes).

**Nível de arquivo — 1 ciclo de 14 arquivos:**
`lib/runtime-guard.ts → modules/ops/readiness.ts → modules/payments/*.service.ts (checkout-charges, checkout-sessions,
payment-creation, payments, payment-exceptions, refunds) → modules/notifications/{notifications.service, owner-notices,
email-layout, email-brand}.ts → integrations/email/outbox/outbox-sender.ts → lib/runtime-guard.ts`, e **`modules/quotes/quote-notice.ts`**
dentro do mesmo laço (via `notifications.service.ts`). A raiz é `runtime-guard` importar a prontidão inteira.

**Nível de módulo — ciclos que atravessam módulos que vão virar opcionais:**

| Ciclo | Arquivos que criam a ligação | Efeito para a engine |
|---|---|---|
| `checkout` ↔ `quotes` | `checkout/checkout.service.ts → quotes/quote-values.ts`; `quotes/quotes.service.ts → checkout/checkout.service.ts` | desligar `orcamento` quebra o checkout. Resolver na Fase 4 (contrato público ou evento "orçamento aceito") |
| `notifications` ↔ `quotes` | `notifications.service.ts → quotes/quote-notice.ts`; `quotes/* → notifications/*` | o núcleo de e-mail conhece orçamento. O texto do aviso de orçamento deve morar em `quotes` e ser registrado no núcleo (ponto de encaixe) |
| `src/lib` → `quotes` | `lib/customer-session.ts → quotes/quote-access.ts` | o núcleo de sessão do cliente conhece orçamento |
| `src/lib` ↔ `portfolio` | `lib/portfolio-upload-route.ts` | arquivo do portfólio morando em `lib/`: mover para o módulo |
| `analytics` ↔ `insights` | `analytics/analytics.service.ts → insights/insights.service.ts` e volta | o núcleo de analytics conhece o módulo experimental |
| `promotions` ↔ `insights` | `promotions/suggestions.ts → insights/insights.service.ts` e volta | idem |
| `ai` ↔ `insights` ↔ `attention` | entre os três | ciclo interno do grupo experimental; aceitável se o grupo for um módulo só |
| `modules/ai` ↔ `integrations/ai`, `modules/marketplace` ↔ `integrations/marketplace` | service importa o adapter concreto, adapter importa o port | trocar por registro de adapter (como `shipping/logistics.registry.ts`) |

**Quem importa os opcionais hoje** (código, sem testes): `quotes` ← after-sales, checkout, notifications, portfolio, privacy,
security-alerts, support, app, jobs, lib · `portfolio` ← seo, app, lib · `insights` ← ai, analytics, attention, promotions, app,
components · `attention` ← app, components, jobs · `ai` ← attention, app, components · `maintenance-plans` ← só app ·
`marketplace` ← só app (e o próprio adapter) · `imports` ← marketplace, app.

**Leitura:** `maintenance-plans`, `marketplace` e `imports` já podem ser desligados só escondendo rotas e menu. `quotes` é o mais
entranhado (10 importadores) e vai exigir a Fase 4 antes de ser opcional. Também há `src/lib → modules/*` (auth, customers, orders,
quotes, portfolio, ops), o que contradiz "lib é utilitário": registrado em `FRONTEIRA.md`.

## 5. Fronteira

Entregue em `docs/engine/FRONTEIRA.md`: cada pasta de `src/`, `config/`, `prisma/`, `scripts/`, `tests/` e da raiz classificada
em NÚCLEO / MÓDULO / CLIENTE / INFINITY-ONLY, com as marcas "(misto)" e "(acoplado)". Sete correções ao relatório no fim do
arquivo. As que mudam o plano:

- **Identificadores de formato do backup** (`"infinity-backup v1"` etc.) **não podem** ser renomeados na Fase 2: o critério
  "`git grep -i infinity` só no tema" precisa de uma lista de exceções.
- Mais 3 cookies `infinity_*` fora de `config/customer-account.ts` (`infinity_cart`, `infinity_sid`, `infinity_stats`).
- `storeDefaults.name` ainda é "Infinity Technology".
- 460 menções a "infinity" em 137 arquivos (o relatório contou 442 em 133, num commit anterior).

## 6. Inventário de skills

Entregue em `docs/registro/INVENTARIO_SKILLS.md` (feito por um subagente, conferido por mim). 24 itens: 18 versionados, 6 só
locais. Por classe: 17 MISTA, 6 GENÉRICA, 1 ESPECÍFICA DA INFINITY. Recomendação: 17 viram base **depois de generalizar**
(tirar R-xx, Mercado Pago, faixas de porta, caminhos de docs da Infinity), 3 viram base direto, 1 fica só com a Infinity
(handoffs históricos), 1 aposentar (`.claude/CLAUDE.md` local, repetido), 2 a confirmar (hooks do graphify).
Faltam por completo: criar módulo, escrever manifesto/contratos, criar cliente novo, promover módulo.

## 7. Onde a engine vai morar (proposta)

| | A. Branch de longa duração (`engine`) no repo da Infinity | **B. Repositório novo com o histórico (recomendado)** |
|---|---|---|
| Como | branch `engine` em `santosvillalta/Infinity` | repo privado novo (ex.: `santosvillalta/engine`), criado com `git push` de todo o histórico do `main` |
| Infinity em produção | divide o repo, a CI e a proteção do `main` com a engine; cada PR da engine roda a CI no PC junto com os da Infinity | **não muda nada**: o repo da Infinity segue igual até a Fase 10 |
| Modelo "cada cliente = cópia do template" (decisão 1) | o template seria uma branch de um repo de cliente — invertido | o repo da engine **é** o template; a Infinity vira cliente nº 1 ao adicionar a engine como `upstream` (Fase 9, item 7) |
| Histórico | preservado | preservado (mesmos commits) |
| Custo | nenhum agora; conflitos crescentes depois (o `main` da Infinity teve ~950 commits em um mês) | criar o repo (1 comando, com seu ok) e configurar a CI dele |

Recomendo **B**. Até você decidir, esta fase fica na branch `claude/engine-fase0`; se for B, ela vai junto para o repo novo.

## 8. Perguntas ao dono (liberam a Fase 1)

1. **Onde a engine mora?** A (branch no repo da Infinity) ou **B (repo novo, recomendado)**? Se B: nome do repo e se pode ser
   privado na sua conta `santosvillalta`.
2. **Skills:** aceita as recomendações do `INVENTARIO_SKILLS.md` (§1 e "Perguntas ao dono" no fim dele)? As principais: como
   `.agents/` (Codex) e `.claude/skills` (Claude) convivem, se o Codex continua só revisor, e se a skill e os hooks do graphify
   passam a ser versionados.
3. **Cobertura:** posso adicionar `@vitest/coverage-v8` (dependência de desenvolvimento, gratuita, da mesma equipe do Vitest)
   só para medir? Sem ela, a medição da Fase 0 fica pendente.
4. **PDFs:** o `.gitignore` ignora todo `*.pdf`. O PDF deste relatório foi gerado, mas fica **só no PC**
   (`docs/registro/fases/FASE-0.pdf`). Quer que os PDFs de `docs/registro/` passem a ir para o GitHub?
5. **PR desta fase:** abrir PR faz a CI rodar no runner do seu PC (~1 h). Abro agora ou espero a decisão 1?

## 9. Pendências e riscos novos

- Cobertura não medida (pergunta 3).
- CI do `main` vermelha por falha no preparo do runner (§2): não é da engine, mas tira a rede de proteção do baseline futuro.
- Testes de banco e E2E não rodaram **neste PC** nesta fase; o resultado é o da CI no mesmo código (§2). Quando a Fase 1 criar
  o `pnpm demo` e o banco próprio da engine, eles passam a rodar também aqui, com banco `_test` e portas próprias.
- `.graphifyignore` não é versionado: decidir na Fase 1 junto com a automação do grafo.
- Risco para as Fases 3–4: `quotes` tem 10 importadores; tirar orçamento do núcleo é o trabalho mais delicado da separação.

## Arquivos desta fase

- `docs/registro/fases/FASE-0.md` (este) e `FASE-0.pdf` (só local)
- `docs/registro/INVENTARIO_SKILLS.md`
- `docs/engine/FRONTEIRA.md`
- `RELATORIO_ARQUITETURA.md` (copiado da pasta antiga, entrada do projeto)
