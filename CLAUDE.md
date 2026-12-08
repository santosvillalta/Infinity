# CLAUDE.md — instruções permanentes

- Responda ao usuário sempre em **português do Brasil**. Código, arquivos, comandos e identificadores podem ficar em inglês.
- Leia `PROJECT_CONTEXT.md` antes de qualquer mudança relevante. Ele e o código atual são a fonte de verdade.
- **`PROJECT_CONTEXT.md` e `docs/00-comece-aqui/CURRENT_STATE.md` são FOTOS DE HOJE, curtas — não diários.** PR novo **atualiza (substitui)** o que mudou na foto; o histórico (o que cada PR entregou, SHAs e números de época) vai para o diário em `docs/08-historico/DIARIO_PROJECT_CONTEXT.md` e `docs/08-historico/DIARIO_CURRENT_STATE.md`, nunca como linha nova na foto. Mantenha documentos e graphify atualizados a cada mudança relevante (diretriz permanente do dono).
- Inspecione arquivos existentes antes de criar ou sobrescrever. Antes de retomar: `git status` e a branch atual (não troque de branch em clone compartilhado). Estado atual, fila de PRs e regras de coordenação (IDs de risco, timestamp de migration): `docs/00-comece-aqui/CURRENT_STATE.md` e `docs/00-comece-aqui/START_HERE.md` §10.
- Preserve a arquitetura modular (`src/modules/<dominio>`, `src/integrations/<tipo>/<provedor>`, `config/`).
- Não duplique regras nem fontes de verdade; reutilize o service existente.
- UI não acessa Prisma nem integrações externas diretamente; leitura pública só via `*.public-repo.ts`/services.
- Integrações ficam atrás de ports/adapters.
- **Segurança e dinheiro vêm antes de prazo** (regra do dono do projeto). Toda migration, e toda mudança de código, schema, configuração ou dados que toque checkout, pagamento, estorno, cancelamento, estoque/reserva, pedido, acesso/autenticação ou dados pessoais, exige:
  1. teste que reproduz o problema ou o cenário ANTES da correção (falha antes, passa depois);
  2. cenários de falha: resposta perdida, duplicidade, clique duplo, concorrência, atraso, provedor fora, acesso de outra pessoa;
  3. análise de impacto e plano de rollback escritos no repositório ANTES de implementar;
  4. antes do merge, revisão independente — outra sessão ou agente, nunca o autor — seguindo `.agents/skills/infinity-reviewer/SKILL.md` e, se tocar dinheiro, pedido, estoque/reserva ou webhook, também `.agents/skills/infinity-financial-review/SKILL.md`.
  Na dúvida, o sistema fica do lado seguro (reservar, bloquear, pedir revisão humana): resultado desconhecido de cobrança ou estorno nunca vira "falhou", "não pago" ou "estornado" por suposição, tempo decorrido ou ausência de resposta; dinheiro nunca é liberado (estorno, nova cobrança, saldo) e acesso nunca é concedido sem prova. Exceção já aprovada: a reserva de ESTOQUE de pedido não pago expira (`reservationTtlMinutes`; com cobrança desconhecida, teto `reservationHoldMaxMinutes` — R-37/R-40), porque o pagamento tardio realoca o estoque ou abre exceção visível.
- Skills de processo: antes de escrever e antes de cada push em mudança sensível, siga `.agents/skills/infinity-secure-change/SKILL.md`. No PC do dono (Windows), siga `.agents/skills/infinity-windows-dev/SKILL.md`. A sessão de coordenação segue `.agents/skills/infinity-coordination/SKILL.md`. A revisão de segurança (cabeça de atacante) de mudança que toque acesso, login, sessão, painel e permissões, dados pessoais, uploads, webhooks, segredos ou cabeçalhos segue `.agents/skills/infinity-security-review/SKILL.md`, junto com a revisão do item 4.
- Desktop e mobile têm igual importância; nada essencial pode depender de hover.
- Alterações visuais em pequenos checkpoints revisáveis — pare e peça aprovação visual antes de avançar.
- Nunca altere dados comerciais reais (produto, preço, estoque) só para preencher layout; placeholder fica identificado e fora do banco.
- Não rode seed destrutivo, reset de banco nem atualização de dependências sem necessidade e sem confirmação.

## graphify

This project may have a local knowledge graph at `graphify-out/`.

Rules:
- **Mapa válido da `main`:** `%USERPROFILE%\Downloads\infinity\graphify-main\graphify-out` (atualizado pela coordenação depois de cada merge). A pasta principal do projeto e o seu `graphify-out/` podem estar numa branch antiga. Antes de confiar em qualquer mapa, confira `git rev-parse origin/main` (ou o `HEAD` da pasta mapeada) contra a linha "Built from commit" do `GRAPH_REPORT.md`; se não bater, o mapa está velho — use o de `graphify-main` ou confirme no código. Arquivos `.log` e `.diff` ficam de fora do mapa (`.graphifyignore`).
- For codebase questions, when `graphify-out/graph.json` exists, use `graphify query "<question>"` first. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts.
- Use Graphify to locate relevant files, symbols, communities, imports, calls, and likely dependency paths before broad source browsing.
- Graphify is navigation evidence, not the source of truth. Confirm important behavior in the real source code, tests, migrations, schemas, provider adapters, or official project documentation before drawing conclusions.
- For financial, payment, refund, inventory, authentication, authorization, security, fiscal/NF-e, migration, rollback, concurrency, idempotency, or external-provider behavior, never rely on the graph alone.
- If `graphify-out/wiki/index.md` exists, it may be used for broad navigation.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architectural orientation or when `query`, `path`, and `explain` are insufficient.
- After modifying code, run `graphify update .` when Graphify is available so the local graph stays current.
- Do not commit generated `graphify-out/` artifacts unless explicitly requested.
