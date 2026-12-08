# 04 — Plano de implementação (22 etapas)

> [Índice da documentação](../README.md) › **Lançamento**

> Cada etapa termina com: validação, testes, correções, documentação e o relatório de 7 itens (feito / arquivos / decisões / testes / problemas / pendências / próxima etapa). Nenhuma etapa começa se depender de decisão arquitetural não validada.

| # | Etapa | Entregas principais | Testes / critério de aceite | Depende de |
|---|---|---|---|---|
| 1 | Bootstrap | `create-next-app` (TS, App Router, Tailwind), ESLint/Prettier, Vitest, Playwright, estrutura de pastas de `02-ARQUITETURA.md`, `PROJECT_CONTEXT.md` atualizado | `pnpm lint && pnpm test` verdes; app sobe em `localhost:3000` | — |
| 2 | Configuração base | `config/env.ts` (Zod), `config/*.ts`, `.env.example` completo, `lib/money.ts`, `lib/dates.ts (weekStart)`, `lib/logger.ts` | Testes: `weekStart` (segunda), `money` (centavos, arredondamento) | 1 |
| 3 | Banco | Postgres via Docker Compose (dev), extensões `pg_trgm`, `unaccent` | conexão ok | 1 |
| 4 | Prisma / schema / migrations | `schema.prisma` completo (doc 03), migration inicial, triggers/views em migration SQL | `prisma migrate` limpo em banco vazio | 3 |
| 5 | Seed | Papéis, admin, categorias, atributos, canais, settings com placeholders, 14 produtos `draft`, ofertas, aliases, listings, custos (5) | Testes de seed idempotente; `v_products_without_cost` = **10 produtos no total (7 simples + 3 bundles)**, derivado do fixture de seed (R1) | 4 |
| 6 | Autenticação / admin | Auth.js, Argon2id, RBAC (`config/roles.ts`), layout do painel, CSRF, rate limit em login, `audit_logs` básico | e2e: login, rota admin bloqueada sem sessão, `financeiro` não vê `costs` | 5 |
| 7 | Produtos / categorias / marcas | CRUD completo no painel (imagens via `FileStorage`, atributos, ofertas, bundles, SEO, aliases), `products.public-repo.ts` | Testes: SKU duplicado rejeitado; ativação bloqueada sem preço/imagem/dimensões; público nunca recebe colunas internas | 6 |
| 8 | Estoque | Movimentos, reservas, caches por trigger, tela de entrada/saída/ajuste/inventário/histórico, alerta de mínimo, estoque de bundle | Testes: `available = on_hand − reserved`; reserva expira; bundle `from_components` | 7 |
| 9 | Preços / promoções / custos | `channel_prices` (site), tiers, promoções, `pricing.service.resolvePrice`, `price_history` automático, `product_costs` versionado, tela de custos (perm. `costs.write`) | Testes: precedência promo > tier > regular; histórico gravado; custo vigente por data | 7 |
| 10 | Catálogo público | Home, categoria, produto (ofertas 100/500/1000 como opções), busca `pg_trgm` + filtros + ordenação, relacionados, WhatsApp flutuante (`[CONFIGURAR_WHATSAPP]`), páginas institucionais com placeholders | Lighthouse mobile ≥ 90 perf/SEO; e2e navegação | 9 |
| 11 | Carrinho | Carrinho persistente (visitante/logado), quantidade/pack, mínimo, validação de estoque, cupom | Testes: recálculo servidor; item inativo removido com aviso | 10 |
| 12 | Checkout | Fluxo Carrinho → Identificação → Endereço → Frete → Método → Pagamento → Revisão → Pedido → Confirmação; recálculo total no servidor; reserva de estoque | Testes: total = f(itens, cupom, frete); manipulação de preço pelo cliente ignorada | 11 |
| 13 | Frete | `ShippingProvider`, `MelhorEnvioProvider` (sandbox, `/shipment/calculate`, OAuth, refresh job), `InternalTableProvider`, `PickupProvider`, cache de cotação, timeout/fallback, tela de métodos e tabela | Testes: API fora → tabela interna; CEP inválido; volumes × pack | 12 |
| 14 | Pagamento | `PaymentGateway`, `MercadoPagoGateway` (Payment Brick, `/v1/payments`, webhook `x-signature`, polling, refund/cancel), `webhook_inbox`, `payment_transactions` | Testes: webhook inválido rejeitado; idempotência; PIX pendente → aprovado → estoque baixado; recusado → reserva liberada | 12 |
| 15 | Pedidos | Máquina de estados (`config/order-status.ts`), painel de pedidos (filtros, status, pagamento, envio, rastreio), "meus pedidos", e-mails transacionais (`EmailSender`/Resend), expedição | Testes: pedido 2 itens = 1 order + 2 items; transições inválidas bloqueadas; cancelamento devolve estoque | 13, 14 |
| 16 | Orçamentos | Página pública de orçamento (lista + formulário), painel (status, itens, preço, desconto, frete, validade, envio por e-mail/WhatsApp), conversão em pedido | e2e: solicitar → responder → converter | 15 |
| 17 | Financeiro / dashboard | Views `v_*`, dashboard (hoje/semana/mês, faturamento, lucro, margem, pedidos, ticket por pedido, top produtos, sem custo, estoque baixo, aguardando pagamento/envio), relatórios por período/canal | **Regressão semana 07/09/2026** via fixture `tests/fixtures/vendas-2026-09.json` (não depende da Etapa 18): 1.613,73 / 770,00 / 265,91 / 140,45 / 437,37 / 27,10 % / 6 pedidos / 8 itens / ticket 268,95; produto sem custo → margem NULL | 15 |
| 18 | Importação | `imports` + `import_rows`; scripts `import-costs`, `import-ml-sales` (agrupa `-A/-B`, aliases, relatório), importador CSV de produtos com mapeamento e prévia; transação total | Testes: `-A/-B` → 1 pedido; SKU não encontrado → linha de erro sem aplicar; frete negativo aceito; duplicado detectado | 9 |
| 19 | SEO | Metadata por produto/categoria, canonical, OG, JSON-LD `Product/Offer/BreadcrumbList`, `sitemap.xml`, `robots.txt`, `analytics.ts` centralizado, consentimento de cookies | Validação no Rich Results Test; `draft/inactive` fora do sitemap | 10 |
| 20 | Integrações | `SalesChannel` + `MercadoLivreAdapter` **somente leitura** (OAuth, `fetchListings`, `fetchOrders`), tela de vínculo anúncio ↔ produto (sem duplicar produtos), importação de anúncios; `push` de preço/estoque fica atrás de confirmação explícita e flag | Testes: anúncio novo sem produto → sugestão por alias/título, nunca criação automática | 18 |
| 21 | Testes | Cobertura das regras críticas do item 47, e2e compra completa (PIX sandbox), orçamento, admin; casos extremos (carrinho vazio, pagamento recusado, frete indisponível, CEP inválido, estoque zerado) | CI verde | 1–20 |
| 22 | Deploy | Docker/Vercel, Postgres gerenciado, R2, domínio `[CONFIGURAR_DOMINIO]`, backups `pg_dump` diário, healthcheck, guias de deploy e de operação (planejados como arquivos próprios; entregues em `PROJECT_CONTEXT.md` §11m e no [`PRODUCTION_ROLLOUT_PLAN.md`](PRODUCTION_ROLLOUT_PLAN.md)) | Checklist de produção; webhook em URL pública; credenciais de produção só em env | 21 |

## Ordem prática de trabalho

Antes da Etapa 1: validação dos contratos do domínio (`docs/01-negocio-e-dados/00-RECONCILIACAO.md`). Etapas 1–5 formam a fundação e são feitas em sequência. 6–9 constroem o painel antes da loja (sem dados não há vitrine). 10–16 é o caminho da venda. 17–18 fecham o financeiro com os dados reais importados. 19–22 endurecem e publicam. A integração ML (20) é a única que pode deslizar para depois do lançamento sem prejudicar o MVP.

## O que muda em relação ao briefing

- Orçamento (16) já é MVP, como pedido.
- Ordem 17 → 18 mantida: o teste de regressão financeiro usa fixture; na Etapa 18 a planilha real é importada e o mesmo resultado é conferido de novo (R4).
- Histórico de preço/custo/estoque nasce nas etapas 8–9 (tabelas + gravação automática); as **telas** de histórico entram junto com cada módulo.

## Guias operacionais produzidos ao longo do caminho (em `docs/`)

> Nota de 10/10/2026: lista do PLANO original (histórico). Dos guias abaixo existem `banco.md`, `admin-produtos.md`,
> `admin-estoque.md` e `admin-precos.md`; os demais nunca foram criados como arquivo — o conteúdo está em
> `DIARIO_PROJECT_CONTEXT.md` (§11*) e nos HANDOFFs.

`instalacao.md` (2), `banco.md` (4), `admin-produtos.md` (7), `admin-estoque.md` (8), `admin-precos.md` (9), `frete.md` (13, inclui "como adicionar uma transportadora"), `pagamentos.md` (14, inclui "como adicionar um gateway"), `pedidos.md` (15), `importacao.md` (18), `integracoes.md` (20), `backup-e-atualizacao.md` (22), `deploy.md` (22).
