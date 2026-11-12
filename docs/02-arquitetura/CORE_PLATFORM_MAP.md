# CORE PLATFORM MAP — Etapa 26B (28/09/2026)

> [Índice da documentação](../README.md) › **Arquitetura**

> Mapa para manutenção futura e eventual produto/licenciamento. **Nada foi refatorado.** Multi-tenancy, billing SaaS,
> isolamento por tenant e white-label NÃO serão implementados agora — só se registra o que não deve ser destruído.
> Classes: **CORE REUTILIZÁVEL** · **INFINITY-SPECIFIC** · **EXPERIMENTAL** · **FUTURE**.

## Módulos (`src/modules/*`)
| Módulo | Classe | Observação |
|---|---|---|
| auth, users (staff + RBAC), customers (conta, sessão, senha) | CORE | papéis/permissões em `config/roles.ts`; sessão do cliente em banco |
| catalog, products, categories, brands, pricing, costs | CORE | preço por canal/oferta; histórico por trigger |
| cart, checkout, orders | CORE | valores sempre recalculados no servidor; idempotência |
| payments, refunds (em payments) | CORE | port `PaymentGateway`; ledger de estornos |
| inventory (reservas, movimentos) | CORE | regras no banco (triggers) |
| shipping, tracking (em shipping), returns, after-sales | CORE | ports de provider de frete/logística |
| support, notifications (outbox parcial) | CORE | outbox só no atendimento hoje |
| storage | CORE | port público + privado |
| audit, settings, store-settings, ops (readiness), seo | CORE | `settings` é global (single-tenant) |
| promotions, coupons | CORE | central de promoções 26A |
| search | CORE | trigram + vocabulário; fixture de cenários é específica |
| analytics | CORE | sessão pseudônima, GPC, expurgo |
| quotes (orçamentos + manutenção de painel) | INFINITY-SPECIFIC | fluxo de manutenção de painéis de LED |
| marketplace (Mercado Livre, leitura) | INFINITY-SPECIFIC (Brasil) | importação por arquivo/API |
| address (ViaCEP) | INFINITY-SPECIFIC (Brasil) | atrás de port |
| imports (planilha) | INFINITY-SPECIFIC | formato das planilhas atuais |
| finance | CORE | views financeiras no banco |
| insights, attention | EXPERIMENTAL | leituras automáticas; não crítico para vender |
| ai (Anthropic, opcional) | EXPERIMENTAL | desligado por padrão (`AI_PROVIDER=none`) |

## Integrações (`src/integrations/*`) — todas atrás de ports
CORE-compatível: payments (Mercado Pago), shipping (Melhor Envio, tabela própria, retirada), email (Resend, console, outbox), storage (local, S3/R2). INFINITY-SPECIFIC/BR: address (ViaCEP), marketplace (Mercado Livre). Fixtures de teste: payments/shipping/address/email.

## Acoplamentos Infinity-specific perigosos (registrar, não refatorar)
1. **Single-tenant implícito**: nenhuma tabela tem `tenant_id`; `settings` e sequências de número de pedido são globais. Não criar novas "globais escondidas" (ex.: IDs mágicos, singletons em módulo) para não piorar.
2. **Brasil fixo**: BRL em centavos, CEP, CPF/CNPJ, fuso `America/Sao_Paulo`, textos pt-BR nos serviços (mensagens de erro de domínio). Manter a moeda/fuso centralizados em `config/` quando tocar nesses pontos.
3. **Domínio de painéis de LED**: packs × unidades (`packQty`), seed de catálogo, manutenção de painel, vocabulário de busca — ficar em `config/`/seed/quotes, não em checkout/pedidos.
4. **Rate limit e cache em memória**: assumem uma instância. Exceção (12/11/2026, Mercado Livre E1-a): o balde de taxa do ML fica **no
   banco** (`ml_rate_bucket`), porque o app e o `worker-ml` chamam o ML.
6. **Dois workers** (12/11/2026, Mercado Livre E1-b — `docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md` §5.2): o `worker` da loja
   (`src/jobs/runner.ts`, `pnpm jobs:run`, jobs de dinheiro e estoque) e o `worker-ml` (`src/jobs/ml-runner.ts`, `pnpm jobs:ml`, perfil
   `ml` do compose — desligado por padrão), para que um ML lento não atrase os jobs da loja. Mesma trava por job (`pg_try_advisory_xact_lock`,
   chaves 22_xxx × 37_xxx).
5. **Armazenamento local em volume** para anexos privados (sem port S3 privado exercitado).

## FUTURE (não fazer agora)
Multi-tenancy (tenant_id + RLS), billing SaaS, white-label (tema/copy por tenant), i18n/moeda configurável, motor de recomendação, marketplace novo.
**Nota fiscal no lançamento: emitida à mão** (decisão do dono, 15/10/2026, sem confirmação do Sebrae — `docs/07-lancamento/NF_EMITIDA_A_MAO.md`; trava `FISCAL` com declaração, R-39). A NF-e automática (STAGE 27 — `NEXT_STEPS.md`; módulo fiscal próprio atrás de port/adapter do provedor emissor) é pós-lançamento.

## Regra para preservar a possibilidade
Toda correção da fase de estabilização deve: manter integrações atrás de ports; manter regras de negócio em `modules/*` (não em UI); não acrescentar dependência do domínio LED em CORE; não criar estado global novo.
