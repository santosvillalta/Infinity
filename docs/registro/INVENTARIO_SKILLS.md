# Inventário de skills e regras de IA

- **Data:** 29/10/2026
- **Commit analisado:** `c6586131` (branch `claude/engine-fase0`, clone de `santosvillalta/Infinity`)
- **Objetivo:** saber quais skills e regras de IA viram base da engine modular e quais ficam só com a Infinity (cliente nº 1).

**Fontes lidas**

| Onde | O quê |
|---|---|
| Clone (versionado) | `.agents/skills/*/SKILL.md` (9) e `.agents/skills/*/references/*` (3) = 12 arquivos; `AGENTS.md`; `CLAUDE.md`; `PROJECT_CONTEXT.md` (§1, §4–§11: regras, tarefas, ADR); `.github/pull_request_template.md`; `docs/00-comece-aqui/START_HERE.md` (§7–§10); `docs/00-comece-aqui/CURRENT_STATE.md` (trechos de processo); `docs/06-riscos-e-bugs/RESERVAS.md` (regra); `docs/08-historico/coordenacao/*` (7 arquivos; `HANDOFF_COORDENACAO.md` §1–§3 lido por inteiro, os demais pelo cabeçalho e títulos) |
| Só no PC, não versionado (pasta `C:\Users\evo\Downloads\infinity\infinity-store-etapa-23D-final\infinity-store\`) | `.claude/CLAUDE.md`, `.claude/settings.json`, `.claude/launch.json`, `.claude/skills/graphify/SKILL.md` + 8 `references/*.md` + `.graphify_version`; `.codex/hooks.json` |
| Só citados (não lidos) | `.claude/settings.local.json` (pode ter dados locais), `.claude/scheduled_tasks.lock`, `.claude/worktrees/` |

Nada nesta pasta local foi alterado. Nenhum valor de segredo foi copiado.

---

## 1. Tabela-resumo

Legenda da ferramenta: **Codex** = carregada pelo Codex a partir de `.agents/`; **Claude** = lida pelo Claude Code; **ambas** = o Codex carrega e o `CLAUDE.md` manda o Claude seguir pelo caminho.

| # | Item | Onde mora | Ferramenta | O que faz | Quando é usada | Classificação | Recomendação |
|---|---|---|---|---|---|---|---|
| 1 | `infinity-reviewer` | `.agents/skills/infinity-reviewer/SKILL.md` (versionado) | ambas | Revisão read-only e adversarial de PR, com classes de achado e veredito. | Toda revisão de PR, commit, migration, teste ou prontidão. | MISTA | base da engine após generalizar |
| 2 | `project-invariants` (ref.) | `.agents/skills/infinity-reviewer/references/project-invariants.md` (versionado) | ambas | Lista das regras que o código deve cumprir (o que "deve ser"). | Junto com o item 1. | MISTA | base da engine após generalizar (separar regras da engine × regras do cliente) |
| 3 | `infinity-financial-review` | `.agents/skills/infinity-financial-review/SKILL.md` (versionado) | ambas | Revisão read-only de dinheiro: estados, cobrança/estorno duplicado, webhook. | Mudança em pagamento, estorno, pedido, reserva, estoque, webhook. | MISTA | base da engine após generalizar |
| 4 | `financial-invariants` (ref.) | `.agents/skills/infinity-financial-review/references/financial-invariants.md` (versionado) | ambas | Princípios de dinheiro: efeito único, "desconhecido" fica reservado, teto de estorno. | Junto com o item 3. | GENÉRICA | base da engine |
| 5 | `infinity-security-review` | `.agents/skills/infinity-security-review/SKILL.md` (versionado) | ambas | Revisão de segurança "com cabeça de atacante": até onde o invasor chega. | Mudança em acesso, painel, dados pessoais, uploads, segredos; revisão pré-lançamento e trimestral. | MISTA | base da engine após generalizar |
| 6 | `infinity-secure-change` | `.agents/skills/infinity-secure-change/SKILL.md` (versionado) | ambas | Checklist do autor antes de escrever e antes do push em mudança sensível. | Antes de codar e antes de cada push em mudança sensível. | MISTA | base da engine após generalizar (lições da Infinity viram anexo) |
| 7 | `infinity-claude-handoff` | `.agents/skills/infinity-claude-handoff/SKILL.md` (versionado) | Codex | Transforma a revisão num pedido de correção completo para o Claude. | Depois de revisão que exige mudança. | MISTA (leve) | base da engine após generalizar |
| 8 | `handoff-template` (ref.) | `.agents/skills/infinity-claude-handoff/references/handoff-template.md` (versionado) | Codex | Modelo de 26 seções do pedido de correção. | Junto com o item 7. | MISTA (leve) | base da engine após generalizar |
| 9 | `infinity-ux` | `.agents/skills/infinity-ux/SKILL.md` (versionado) | Codex (Claude só se mandado) | Checklist de experiência do usuário da loja e do painel. | Autor antes de criar tela; revisor em PR de interface. | MISTA | base da engine após generalizar |
| 10 | `infinity-visual-accessibility-review` | `.agents/skills/infinity-visual-accessibility-review/SKILL.md` (versionado) | Codex | Revisão visual, celular/computador e acessibilidade (WCAG 2.2 A/AA). | Junto com o item 1 em revisão de interface. | GENÉRICA | base da engine (só renomear e trocar 1 link) |
| 11 | `infinity-windows-dev` | `.agents/skills/infinity-windows-dev/SKILL.md` (versionado) | ambas | Armadilhas do Windows do dono (worktrees, portas, banco de teste, Playwright). | Ao rodar, testar ou capturar telas no PC do dono. | MISTA | base da engine após generalizar |
| 12 | `infinity-coordination` | `.agents/skills/infinity-coordination/SKILL.md` (versionado) | ambas (na prática, Claude) | Processo da sessão que fala com o dono, faz merge, cuida do CI e do painel. | Sessão de coordenação. | MISTA | base da engine após generalizar |
| 13 | `AGENTS.md` | raiz (versionado) | Codex | Papel do Codex: só lê e revisa; Claude é o único que implementa. | Toda sessão do Codex. | MISTA | base da engine após generalizar |
| 14 | `CLAUDE.md` | raiz (versionado) | Claude | Regras permanentes do Claude: idioma, arquitetura, "segurança e dinheiro antes de prazo", graphify. | Toda sessão do Claude. | MISTA | base da engine após generalizar |
| 15 | `PROJECT_CONTEXT.md` (§4–§6, §10) | raiz (versionado) | ambas | Regras de negócio que não podem ser quebradas, receitas de tarefas e decisões. | Antes de qualquer mudança relevante. | MISTA | base da engine após generalizar (só as regras genéricas da §5); resto só da Infinity |
| 16 | Modelo de PR | `.github/pull_request_template.md` (versionado) | ambas | Roteiro do corpo do PR: tipo, dinheiro/acesso, riscos, travas do merge. | Todo PR. | MISTA | base da engine após generalizar |
| 17 | Workflow Git e trava de merge | `docs/00-comece-aqui/START_HERE.md` §9–§10 (versionado) | ambas | Regras de branch, merge, revisão independente, modelos e migrations. | Todo trabalho com Git. | MISTA | base da engine após generalizar |
| 18 | Protocolo de reserva de IDs de risco | `docs/06-riscos-e-bugs/RESERVAS.md` (versionado) | ambas | Só a coordenação reserva números R-xx/B-xx; PR não edita o arquivo. | Ao abrir risco ou bug novo. | MISTA | base da engine após generalizar (a regra); a tabela fica com a Infinity |
| 19 | Handoffs da coordenação | `docs/08-historico/coordenacao/*.md` (versionado, 7 arquivos) | Claude | Diário e trocas de sessão de 11 a 16/10/2026. | Hoje só consulta histórica. | ESPECÍFICA DA INFINITY | só da Infinity (histórico; já substituído pelo item 12) |
| 20 | Skill `graphify` | `.claude/skills/graphify/` na pasta local (só local, versão 0.9.73) | Claude | Monta um "mapa" do código para achar arquivos e ligações. | Comando `/graphify` ou pergunta sobre o código com `graphify-out/` presente. | GENÉRICA | base da engine como ferramenta opcional; versionar a cópia: decisão do dono |
| 21 | `CLAUDE.md` local | `.claude/CLAUDE.md` na pasta local (só local) | Claude | Diz para usar a skill graphify quando o usuário digitar `/graphify`. | Toda sessão do Claude naquela pasta. | GENÉRICA | aposentar (repete a seção graphify do `CLAUDE.md` da raiz) |
| 22 | Hooks do graphify (Claude) | `.claude/settings.json` na pasta local (só local) | Claude | Antes de Bash/Grep/Read/Glob roda `graphify hook-guard`. | Automático, a cada busca ou leitura. | GENÉRICA | a confirmar (depende da decisão sobre o graphify) |
| 23 | Hooks do graphify (Codex) | `.codex/hooks.json` na pasta local (só local; **não ignorado pelo Git** naquela pasta) | Codex | Mesmo hook do item 22, para o Codex. | Automático. | GENÉRICA | a confirmar; se mantido, uma fonte só com o item 22 |
| 24 | Servidores de prévia | `.claude/launch.json` na pasta local (só local) | Claude | Define `loja-dev` (`pnpm dev`) e `loja-dev-existente`, porta 3000. | Quando o Claude abre a prévia da loja. | MISTA (leve) | base da engine após generalizar (nome e porta por cliente) |

**Contagem:** 24 itens. GENÉRICA 6 · ESPECÍFICA DA INFINITY 1 · MISTA 17.
Por recomendação: base da engine 3 (itens 4, 10 e 20, este como opcional) · base após generalizar 17 · só da Infinity 1 · aposentar 1 · a confirmar 2.

---

## 2. Item por item

### 1. `infinity-reviewer` — MISTA
O método (identificar SHA, postura adversarial, classes de achado, 4 vereditos, status documental) serve a qualquer cliente.
**Infinity a tirar:** nome `infinity-*`; tabela de docs da §1 (`HANDOFF_26C.md`, `RISK_REGISTER.md`, `LAUNCH_READINESS.md`, `CORE_PLATFORM_MAP.md` etc.); §4.1 inteira (lições V-50 a V-58, PRs #86, #89, #90, #94, #99, #102, #103, #106); exemplos "R-06 Mercado Pago, SEFAZ"; trava `FISCAL` no veredito BLOCKER DE PRODUÇÃO.
**Fica:** §2, §3, §5, §6, §7, §8 quase iguais.

### 2. `project-invariants` — MISTA
Mistura regras de engine e regras de loja.
**Genérico:** §0 (o que É × o que DEVE SER), §1 (navegador nunca é fonte de verdade), §2 (camadas app → modules → Prisma, ports/adapters), dinheiro em centavos, UTC, histórico append-only, banco `_test`, migrations aditivas, cartão nunca guardado.
**Infinity:** §3 (domínios Order/Payment/Refund/Reservation/Shipment/FiscalDocument são de comércio), §4 frete do Mercado Livre negativo, §6 custo/margem/estoque exato, §8 NF emitida à mão (decisão de 15/10/2026, R-39, `FISCAL_MANUAL_INVOICE_DECLARED_AT`, `pnpm ops:fiscal-declare`), §8 "não implementar multi-tenancy prematuramente" (rever à luz da engine).

### 3. `infinity-financial-review` — MISTA
Método serve a qualquer módulo que mexa com dinheiro.
**Infinity:** Mercado Pago no texto e na descrição; `docs/08-historico/HANDOFF_26C.md`; R-37/R-38; caminhos `src/modules/payments|orders|returns|inventory|checkout` (válidos só se a engine mantiver os mesmos módulos); "pagamento × estoque" (§4) é de loja.
Na engine deve ser a skill do **módulo de pagamentos/pedidos**, carregada só por clientes que usam esse módulo.

### 4. `financial-invariants` — GENÉRICA
Princípios valem para qualquer sistema que cobre: efeito único, falha ≠ não executado, UNKNOWN, conciliação só consulta, idempotência, teto de estorno, webhook como gatilho.
Única referência à Infinity: cita `PROJECT_CONTEXT.md` e `HANDOFF_26C.md` como origem. Trocar por link neutro.

### 5. `infinity-security-review` — MISTA (muito conteúdo da Infinity)
Estrutura (objetivos do atacante, tabela "conseguiu X → até onde chega", camadas, roteiros de ataque, cadência) é ótima base.
**Infinity:** "Princípio do dono (15/10/2026)"; Mercado Pago em várias linhas (`MP_ACCESS_TOKEN`, conta do MP); Mercado Livre e `/admin/integracoes`; coluna "Lacunas conhecidas" com R-02, R-04, R-14, R-15, R-23, R-25, R-33/R-57, R-52, R-77, R-85, R-88, R-99, R-71, R-72, SEC-01, R-08; lições V-42, V-43, V-45, V-55, V-56, V-57; "golpe em nome da Infinity"; "Fable 5.1" na revisão pré-lançamento; caminhos de config (`config/admin-actions.ts`, `config/admin-action-impact.ts`).
**Sugestão:** a tabela vira modelo vazio na engine; cada cliente preenche a sua coluna de lacunas.

### 6. `infinity-secure-change` — MISTA (muito conteúdo da Infinity)
O roteiro (ler regras → doc de impacto e rollback antes → teste que falha primeiro → checklist antes do push) é genérico.
**Infinity:** descrição com R-71, R-72, R-87, R-88, R-89, R-99, R-102, R-104; tabela da §2 inteira aponta para docs R-xx da Infinity (orçamento, CDC art. 49, Checkout Pro); faixa de migration da IA `20261023`–`20261027`; lista de migrations sem rollback (`20260917`–`20260929`, `20260930`–`20261005`, `20261020`–`20261022`); §3.1 Cloudflare (lista de recursos a desligar), V-58 a V-62, R-141, monitor do `/api/health`; "~30 min de CI no PC do dono"; `RESERVAS.md`.
**Sugestão:** separar em (a) checklist genérico da engine e (b) anexo "lições da Infinity". Várias lições (CDN não reescreve HTML, nome de classe que parece anúncio, trava em shell falha fechada) são genéricas e merecem subir para (a), sem os números V-xx.

### 7. `infinity-claude-handoff` — MISTA (leve)
Quase tudo é genérico (fatos × hipóteses, efeitos de segunda ordem, testes, regra de parada).
**Infinity:** nome; lista fixa de domínios de loja (Payment, Refund, Order, Reservation, Inventory, Shipment, Fiscal); "Cliente/Loja/Admin" nos links de revisão visual.

### 8. `handoff-template` — MISTA (leve)
**Infinity:** título "Infinity Technology"; seção 7 com domínios de loja; seção 1 cita HANDOFF/RISK_REGISTER. O resto é genérico.

### 9. `infinity-ux` — MISTA
Pergunta-mestra, §2.1–§2.4, §2.8 e §3 servem a qualquer loja ou painel.
**Infinity:** WhatsApp flutuante, orçamento e manutenção (§2.7), checkout e Pix (§2.5), "Buscas sem resultado", `src/lib/pt-format.ts`, `guided-form.tsx`, `safe-img.tsx`, `UIUX_ERRO_FORMULARIO_A_VISTA.md`, `06-PRINCIPIOS-UX.md`, tabela §5 (auditoria de 24/10/2026), CDC art. 49.
Para nichos sem loja (clínica, escritório), a §2 inteira é opcional: dividir em "painel" (base) e "loja" (só para quem tem loja).

### 10. `infinity-visual-accessibility-review` — GENÉRICA
WCAG 2.2, celular/computador, teclado, estados, matriz de verificação. Serve a qualquer cliente.
**A ajustar:** nome; link para `docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md`; "storefront, customer account and admin" na descrição.

### 11. `infinity-windows-dev` — MISTA
As armadilhas do Windows (caminho longo, CRLF, `MSYS_NO_PATHCONV`, junction do `node_modules`, Playwright fora do `cmd.exe`, laço que sobrevive ao parar) valem para qualquer projeto da engine no mesmo PC.
**Infinity:** faixas de porta por sessão (Arquiteto 3240–3259, IA 3260–3279, UI/UX 3290–3299, demo 3000); faixas do CI 20000–29999 e 30000–31999; teste "23B usuários"; `tests/db/ops.test.ts`; `legacy-publish.ts`; números V-47, V-49, V-54; caminho do Python do `uv` (é do PC, não da Infinity).
Com vários clientes no mesmo PC, as faixas de porta precisam ser por cliente: a confirmar.

### 12. `infinity-coordination` — MISTA
O processo (dono leigo, lista A/B/C com recomendação, nunca aprovar sem "sim" explícito, trava de merge em 4 condições, um merge por comando, resolução de conflito com conferência de 0 marcas) é reaproveitável.
**Infinity:** repositório `santosvillalta/Infinity`; runner `infinity-pc`; "Painel da Infinity" (Artifact com `db`); worktree `demo-loja` e `docker-compose.demo.yml`; pasta `%USERPROFILE%\Downloads\infinity\coordenacao\`; "PR empilhado anterior ao #39"; V-41, V-46, V-48, V-54; decisão do dono de 18/10; política de modelos.

### 13. `AGENTS.md` — MISTA
Papel read-only do Codex (§1–§3, §2.1, §2.2) e regras de comunicação são genéricos.
**Infinity:** título; tabela de skills `infinity-*` (§4); "chamar SEFAZ real"; "Fable 5.1"; link para `LAUNCH_READINESS.md`; "Infinity pronta para produção".

### 14. `CLAUDE.md` — MISTA
Genérico: idioma, ler contexto antes, arquitetura modular, UI sem Prisma, ports/adapters, regra "segurança e dinheiro antes de prazo" com os 4 requisitos, checkpoints visuais, seção graphify.
**Infinity:** exceção da reserva de estoque (`reservationTtlMinutes`, `reservationHoldMaxMinutes`, R-37/R-40); caminhos `.agents/skills/infinity-*`; links para `CURRENT_STATE.md` e `START_HERE.md` §10.

### 15. `PROJECT_CONTEXT.md` — MISTA
Não é skill, mas funciona como regra para a IA ("leia antes de qualquer alteração").
**Genérico (subir para a engine):** §5 regras 1, 2 (sem a lista de colunas), 11, 12, 14, 15, 16, 17.
**Infinity:** §1 (painéis de LED, Mercado Livre); §4 conceitos (pack de pixel, bundle, canal ML); §5 regras 3–10, 13 (preços, financeiro com tarifa ML, frete negativo, `-A/-B`, imposto MEI 0 %, semana na segunda); §9 teste da semana 2026-09-07; §10 (Mercado Pago, Melhor Envio); §11b em diante (histórico de etapas).

### 16. Modelo de PR — MISTA
Roteiro genérico.
**Infinity:** "os PRs da Infinity AI (#15, #17, #19, #23) não são tocados"; `RESERVAS.md` e `pnpm risk:summary` (dependem do registro de riscos existir na engine).

### 17. START_HERE §9–§10 — MISTA
Genérico: branch por bloco, commits em inglês, sem force-push, CI verde no SHA exato, revisão independente, timestamp de migration posterior.
**Infinity:** autorização do dono de 10/10/2026; reserva de migrations `20261023`–`20261027` da Infinity AI e branch `claude/infinity-ai-integration`; modelos com nomes e datas; `HANDOFF_26C`.

### 18. Protocolo `RESERVAS.md` — MISTA
A regra "só a coordenação reserva número; PR nunca renumera" é genérica.
**Infinity:** a tabela de blocos e reservas, os exemplos R-41/R-42/R-50/R-57 e B-11.

### 19. Handoffs da coordenação — ESPECÍFICA DA INFINITY
`HANDOFF_COORDENACAO.md`, `HANDOFF_ARQUITETO_2.md`, `HANDOFF_UIUX*.md`, `impacto-acoes.md`, `lista-aprovacoes.md`: diário, estado de PRs e aprovações de 11 a 16/10. As regras de §1–§3 do `HANDOFF_COORDENACAO.md` já estão no item 12. Ficam como histórico da Infinity; não servem como regra viva.
Obs.: `HANDOFF_COORDENACAO.md` §1 cita "memórias do projeto" num `MEMORY.md` local do Claude. Não foi lido; existência e conteúdo: a confirmar.

### 20. Skill `graphify` — GENÉRICA
Skill de terceiros (pacote `graphifyy`, versão 0.9.73): 719 linhas no `SKILL.md` e 8 referências (`add-watch`, `exports`, `extraction-spec`, `github-and-merge`, `hooks`, `query`, `transcribe`, `update`). Nada da Infinity dentro. Hoje está só no PC porque `.claude/` está no `.gitignore` (linha 55 na pasta local; linha 59 no clone).
Versionar uma cópia de terceiro tem custo: ela envelhece em relação à ferramenta instalada. Como a skill é instalada no projeto (se por comando ou à mão): a confirmar.

### 21. `.claude/CLAUDE.md` local — GENÉRICA
Três linhas que só apontam para a skill graphify. Repete a seção "graphify" do `CLAUDE.md` da raiz. **Aposentar** (ou fundir uma frase no `CLAUDE.md` da raiz).

### 22 e 23. Hooks do graphify (`.claude/settings.json` e `.codex/hooks.json`) — GENÉRICA
Os dois arquivos têm o mesmo conteúdo (PreToolUse → `graphify hook-guard search|read`, prazo de 10 s). Só funcionam com o graphify instalado; sem ele, a ferramenta pode falhar a cada busca: a confirmar.
Atenção: na pasta local, `.codex/` aparece como "não rastreado" no Git (não está ignorado). Um `git add .` o colocaria no repositório. O `.gitignore` do clone também não ignora `.codex/`.

### 24. `.claude/launch.json` — MISTA (leve)
Configura a prévia `loja-dev` (`pnpm dev`, porta 3000). Útil para qualquer cliente; nome "loja" e porta são da Infinity. Com vários clientes no mesmo PC, a porta precisa ser por cliente.

---

## 3. Sobreposições e lacunas

### 3.1 Sobreposições (a mesma regra em vários lugares)

| Regra | Onde aparece | Risco |
|---|---|---|
| Trava de merge (CI verde no SHA, revisão sem BLOQUEANTE/ALTA, "sim" do dono, sem conflito) | `START_HERE.md` §10, `infinity-coordination` §2, `HANDOFF_COORDENACAO.md` §2, modelo de PR, `CURRENT_STATE.md` | Versões divergirem; a skill já declara que o START_HERE vence. |
| **Política de modelos** | `START_HERE.md` §10: Opus no normal, Sonnet em conferência simples, Fable só na revisão final. `infinity-coordination` §6: "Sonnet sempre que der; Opus em dinheiro e acesso" | **Já divergem.** Decisão do dono (pergunta 6). |
| "Segurança e dinheiro antes de prazo" (teste antes, cenários de falha, impacto e rollback, revisão independente) | `CLAUDE.md`, `infinity-secure-change` §1 e §4, modelo de PR, `START_HERE.md` §9 | Baixo; a skill aponta para o `CLAUDE.md`. |
| Status documental (IMPLEMENTADO … RESOLVIDO) | `infinity-reviewer` §7, `infinity-claude-handoff` §5, `handoff-template` §18 | Baixo. |
| Lições V-xx | V-54 em 4 skills (reviewer, coordination, windows-dev, secure-change via V-58); V-55/V-56/V-57 no reviewer, secure-change e security-review | Mudar uma e esquecer as outras. Na engine: um só arquivo de lições, as skills apontam para ele. |
| Regras de arquitetura (navegador não é fonte de verdade, UI sem Prisma, ports/adapters, centavos, UTC) | `CLAUDE.md`, `PROJECT_CONTEXT.md` §5, `project-invariants` §1–§4 | Três fontes para a mesma regra. |
| Graphify | `CLAUDE.md` (seção graphify), `.claude/CLAUDE.md` local, `infinity-windows-dev` §5, skill graphify, hooks do Claude e do Codex | Cinco lugares; o local repete o da raiz. |
| Tabela de skills | `AGENTS.md` §4 e a descrição de cada `SKILL.md` | Baixo; atualizar as duas ao renomear. |
| Fluxo de revisão | `AGENTS.md` §3 diz "Claude implementa → Codex revisa"; `CLAUDE.md` e `START_HERE.md` §10 aceitam "outra sessão ou agente" (na prática, outra sessão do Claude) | Papel do Codex na engine não está claro (pergunta 3). |
| Fronteira UX × acessibilidade | `infinity-ux` §0 e `infinity-visual-accessibility-review` | Já bem separada; sem ação. |

### 3.2 Lacunas: skills mínimas da engine que ainda não existem

| Skill necessária | Existe hoje? | O que há de aproveitável |
|---|---|---|
| Criar módulo novo | Não | `PROJECT_CONTEXT.md` §6 (receitas "adicionar gateway/transportadora/canal"); regra de camadas do `CLAUDE.md`. |
| Escrever manifesto e contratos do módulo | Não | Nada; o conceito de ports/adapters é o ponto de partida. |
| Escrever testes de banco | Não (só pedaços) | Banco `_test` e uma suíte por vez (`infinity-windows-dev` §1); teste que falha primeiro (`infinity-secure-change` §1); corrida determinística citada (`tests/db/r135-kit-reservation.test.ts`). |
| Montar e aprovar uma tela | Parcial | Checklists de `infinity-ux` e `infinity-visual-accessibility-review`; "sim" do dono em `infinity-coordination` §1. Falta o "como montar" com tema/tokens por cliente. |
| Criar cliente novo (nova instalação) | Não | Nada como skill; o modelo "um motor, N instalações" está em `RELATORIO_ARQUITETURA.md`. |
| Promover módulo para a engine | Não | Nada. |
| Também ausentes (sugestão) | — | Skill de migration com rollback (hoje espalhada em `infinity-secure-change` §3 e `project-invariants` §9); skill de deploy de instalação (hoje em `infinity-secure-change` §3.1). |

---

## 4. Perguntas ao dono

1. **Quais viram base?** Aceita a recomendação da tabela (17 generalizar, 3 base direto, 1 só Infinity, 1 aposentar, 2 a decidir)?
2. **Codex e Claude, como convivem?** Hoje as skills ficam em `.agents/skills/` (Codex) e o Claude as lê porque o `CLAUDE.md` cita o caminho; `.claude/` é ignorado pelo Git. Opções: (a) uma fonte só em `.agents/skills/` e o Claude lê por caminho (como hoje); (b) mover para `.claude/skills/` versionado e o Codex lê por caminho; (c) manter as duas cópias (não recomendado: divergem). Recomendação: (a) ou (b), nunca duas cópias.
3. **O Codex continua revisor somente leitura na engine**, ou a revisão independente fica só com outra sessão do Claude?
4. **Graphify:** versionar a skill (cópia de terceiro, 719 linhas) e os hooks, ou só documentar a instalação e manter a seção no `CLAUDE.md`? E o `.codex/` deve entrar no `.gitignore` da engine?
5. **Nomes:** trocar o prefixo `infinity-*` por um nome da engine? As lições da Infinity (R-xx, V-xx) ficam num anexo só da Infinity?
6. **Política de modelos:** vale a do `START_HERE.md` §10 ou a da `infinity-coordination` §6? Hoje estão diferentes.
7. **Coordenação, painel e CI:** uma sessão de coordenação, um painel e um runner por cliente, ou um só para todos os clientes?
8. **Registro de riscos e reservas de número** (`RISK_REGISTER.md`, `RESERVAS.md`): um por cliente, um da engine, ou os dois?
9. **Portas no PC:** com vários clientes no mesmo PC, cada cliente ganha uma faixa de portas própria?
