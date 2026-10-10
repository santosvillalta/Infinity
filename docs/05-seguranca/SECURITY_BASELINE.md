# Security baseline — ações e telas do painel (Etapa 26A.5)

> [Índice da documentação](../README.md) › **Segurança**

Checklist mínimo para QUALQUER tela/ação nova do painel. Ameaças e lacunas conhecidas: `docs/05-seguranca/THREAT_MODEL_ADMIN.md`.
Reversibilidade e confirmações: `docs/05-seguranca/REVERSIBILITY_POLICY.md`.

## Obrigatório em toda mutation

1. **Permissão no serviço** (`requirePermission(user, …)`) — a tela e o middleware são conveniência, não barreira.
2. **Entrada por allowlist** — Zod `.strict()`; nunca repassar `FormData`/JSON inteiro ao Prisma (mass assignment). Estado, autor, prioridade, preço calculado, fingerprint esperado: sempre do servidor.
3. **Server Action via `runAdminAction`** — nunca devolve stack/segredo; erro vira mensagem humana.
4. **Concorrência** — `FOR UPDATE` para transições de estado; `version` otimista quando duas pessoas podem editar o mesmo registro (promoções, pós-venda, atendimento).
5. **Idempotência** — efeito com dinheiro/estoque/envio precisa de chave gerada no servidor ou estado que impede repetição.
6. **Auditoria** — `audit_logs` com ator, ação, entidade e antes/depois (sem corpo de mensagem, sem PII além do necessário).
7. **Confirmação proporcional** — `OpsAction` com `actionKey` (painel de impacto); irreversível = confirmação dupla; financeira de promoção = prévia com fingerprint + acks.
8. **Nada automático** — sugestões e leituras (visão geral, central de promoções) são somente leitura; aplicar = formulário revisado + confirmação.

## Leitura e exibição

- Filtros por allowlist (Zod) e datas limitadas (a visão geral recusa intervalos inválidos e cai no padrão).
- SQL só via Prisma ou `$queryRaw` com template (parametrizado); nunca `*Unsafe`.
- Texto de usuário renderizado como texto (React escapa); nada de `dangerouslySetInnerHTML` com conteúdo de usuário.
- Sem dado inventado: sem base suficiente → "dados insuficientes".
- Páginas privadas: `force-dynamic` + `Cache-Control: private, no-store` (já global em `/admin`).

## Atualização automática (26A.6)

- `AutoRefresh` só chama `router.refresh()` (GET da própria página, mesma sessão e permissões); nenhum dado é enviado; para com a aba oculta.

## Checkpoint 26A.3–26A.6

| Item | Situação |
|---|---|
| Promoções: RBAC no serviço (`products.write`) | coberto por `stage26a-promotions.test` (financeiro/atendimento recusados) |
| Promoções: mass assignment (`status`, `publishedAt`, `createdById`, `version` do navegador) | recusado pelo schema estrito — testado |
| Promoções: publicar sem prévia / prévia alterada | fingerprint obrigatório e comparado — testado |
| Promoções: edição concorrente | `version` otimista — testado |
| Promoções: texto (nome/descrição) | limpeza de controle/espaços + limites — testado |
| Sugestões e calendário: somente leitura | teste confirma que nada muda no banco |
| Visão geral: filtros | Zod + allowlist de canal/categoria/produto — `stage26a-overview.test` |
| Datas comerciais manuais | CHECK no banco (período ≤ 120 d, nome/notas limitados) + Zod |
