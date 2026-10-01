# CLAUDE.md — instruções permanentes

- Responda ao usuário sempre em **português do Brasil**. Código, arquivos, comandos e identificadores podem ficar em inglês.
- Leia `PROJECT_CONTEXT.md` antes de qualquer mudança relevante. Ele e o código atual são a fonte de verdade.
- Inspecione arquivos existentes antes de criar ou sobrescrever. O projeto não usa git: liste o que mudou antes de retomar trabalho.
- Preserve a arquitetura modular (`src/modules/<dominio>`, `src/integrations/<tipo>/<provedor>`, `config/`).
- Não duplique regras nem fontes de verdade; reutilize o service existente.
- UI não acessa Prisma nem integrações externas diretamente; leitura pública só via `*.public-repo.ts`/services.
- Integrações ficam atrás de ports/adapters.
- Mudanças de alto risco (checkout, pagamento, estoque, pedidos, migrations, auth) exigem análise de impacto e plano de rollback antes.
- Desktop e mobile têm igual importância; nada essencial pode depender de hover.
- Alterações visuais em pequenos checkpoints revisáveis — pare e peça aprovação visual antes de avançar.
- Nunca altere dados comerciais reais (produto, preço, estoque) só para preencher layout; placeholder fica identificado e fora do banco.
- Não rode seed destrutivo, reset de banco nem atualização de dependências sem necessidade e sem confirmação.

## graphify

This project may have a local knowledge graph at `graphify-out/`.

Rules:
- For codebase questions, when `graphify-out/graph.json` exists, use `graphify query "<question>"` first. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts.
- Use Graphify to locate relevant files, symbols, communities, imports, calls, and likely dependency paths before broad source browsing.
- Graphify is navigation evidence, not the source of truth. Confirm important behavior in the real source code, tests, migrations, schemas, provider adapters, or official project documentation before drawing conclusions.
- For financial, payment, refund, inventory, authentication, authorization, security, fiscal/NF-e, migration, rollback, concurrency, idempotency, or external-provider behavior, never rely on the graph alone.
- If `graphify-out/wiki/index.md` exists, it may be used for broad navigation.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architectural orientation or when `query`, `path`, and `explain` are insufficient.
- After modifying code, run `graphify update .` when Graphify is available so the local graph stays current.
- Do not commit generated `graphify-out/` artifacts unless explicitly requested.
