# Guia — Banco de dados (Etapas 3 e 4)

## Subir o banco local
```
docker compose up -d            # Postgres 16 em localhost:5432 (user/senha/db: infinity/infinity/infinity_store)
cp .env.example .env            # ajuste DATABASE_URL se necessário
pnpm install                    # roda `prisma generate` no postinstall
pnpm db:migrate                 # aplica prisma/migrations (migrate deploy)
```
Sem Docker: instale o Postgres 16, crie o banco e as extensões `pgcrypto`, `pg_trgm`, `unaccent` (a migration também as cria).

## Migrations
| Migration | Conteúdo |
|---|---|
| `20260917180000_init` | Tabelas, enums, FKs e índices simples — **gerada** a partir de `schema.prisma` por `scripts/dev/gen-init-sql.py` |
| `20260917180001_domain_rules` | Regras que o Prisma não expressa: índices parciais de `channel_prices` (R2), checks, `search_vector` + trigram, triggers (cache de estoque, reserva ≤ disponível, histórico de preço, SKU imutável), funções `product_cost_at`/`week_start`, views financeiras |

**Verificação de deriva** (máquina com acesso a binaries.prisma.sh): `SHADOW_DATABASE_URL=postgresql://... pnpm db:verify` deve terminar sem diferença. Se acusar diferença, a fonte de verdade é `schema.prisma` + a migration de regras; gere uma nova migration com `pnpm db:migrate:dev --name <mudança>` — nunca edite migrations já aplicadas.

**Ambiente sem os engines do Prisma** (como o sandbox onde as Etapas 3–4 foram executadas): `pnpm db:migrate:psql` aplica os arquivos SQL via `psql` e registra em `_local_migrations`. Para gerar o client sem download de binários: `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 PRISMA_SCHEMA_ENGINE_BINARY=/bin/true PRISMA_QUERY_ENGINE_LIBRARY=/bin/true PRISMA_QUERY_ENGINE_BINARY=/bin/true PRISMA_CLIENT_ENGINE_TYPE=client pnpm db:generate`. O client gerado usa `engineType = "client"` (query compiler WASM + `@prisma/adapter-pg`), portanto **não depende de binário nativo em runtime** em nenhum ambiente.

## Client
`src/lib/db.ts` é o único ponto de acesso; só `src/modules/**/*.repo.ts` importa dele. O client fica em `src/generated/prisma` (ignorado pelo git; regenerado no `postinstall`). Enums persistidos: `import { OrderStatus } from "@/generated/prisma/enums"`.

## Regras aplicadas no banco (e onde estão testadas)
| Regra | Mecanismo | Teste |
|---|---|---|
| 1 preço de produto e 1 por oferta por canal | índices parciais + trigger `offer pertence ao produto` | `tests/db/domain-rules.test.ts` |
| Histórico de preço automático | trigger `channel_prices_history` (autor via `SET LOCAL app.actor_id`, motivo via `app.price_reason`) | idem |
| SKU canônico imutável | trigger | idem |
| Estoque derivado; movimento ≠ 0 | triggers de cache + check | idem |
| Reserva nunca excede o disponível (4 + 3 > 5 falha) | trigger `stock_reservations_within_available` + `FOR UPDATE` no serviço | idem (concorrência real) |
| Frete de marketplace negativo aceito | **ausência** de check | idem |
| Custo NULL → lucro/margem NULL | views `v_sale_lines_profit`, `v_weekly_kpis` | idem |
| Custo vigente por data | `product_cost_at()` | idem |
| Semana começa na segunda | `week_start()` (fuso America/Sao_Paulo) | idem + `src/lib/__tests__/dates.test.ts` |

## Testes de integração
`pnpm test` roda também `tests/db/*` contra `DATABASE_URL` (carregado de `.env.test` ou `.env`). Eles truncam as tabelas — use um banco de desenvolvimento/teste, nunca produção.
