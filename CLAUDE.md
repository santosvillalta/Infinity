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

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
